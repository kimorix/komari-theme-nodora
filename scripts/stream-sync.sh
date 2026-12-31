#!/usr/bin/env bash
# Nodora 流媒体解锁同步器：不需要 SSH，借 Komari 自带的「远程执行」让各节点
# 自己跑 stream-check.sh，再把结果写回节点 public_remark 末尾的 [nodora-stream:v1]…[/nodora-stream] 标记块。
# 平时由 .github/workflows/stream-check.yml 每 6 小时在 GitHub Actions 上运行，也可以在任意装了
# bash + curl + jq 的机器上手动运行。
#
# 流程：GET /api/admin/client/list → 过滤 → POST /api/admin/task/exec（命令里内联 base64 后的
# stream-check.sh，节点上不需要仓库）→ 轮询 GET /api/admin/task/:task_id/result 直到全部完成或超时 →
# 校验输出 → GET /api/admin/client/:uuid 取最新备注 → POST /api/admin/client/:uuid/edit 只传 public_remark。
#
# 用法：
#   KOMARI_URL=https://panel.example.com KOMARI_API_KEY=… scripts/stream-sync.sh [--dry-run]
# 环境变量：
#   KOMARI_URL            面板地址（不带结尾斜杠也行）
#   KOMARI_API_KEY        Komari 后台「设置 → API 密钥」；或用 KOMARI_API_KEY_FILE 指向 600 权限的文件
#   STREAM_NODES          可选，只检测这些节点：名称或 uuid，用逗号或换行分隔；默认全部节点
#   STREAM_SYNC_TIMEOUT   等待结果的总时长（秒，默认 180）
#   STREAM_SYNC_POLL      轮询间隔（秒，默认 5）
#   STREAM_CHECK_TIMEOUT  节点上每个 curl 请求的超时（秒，默认 8）
# 退出码：0 全部成功（离线 / Windows 节点只跳过不算错）；1 有节点失败；2 配置或面板接口错误。
# 失败的节点不改备注，旧数据保留。脚本不会打印密钥与面板地址。
set -euo pipefail

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help)
      sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "未知参数：${arg}（只支持 --dry-run）" >&2
      exit 2
      ;;
  esac
done

SYNC_TIMEOUT="${STREAM_SYNC_TIMEOUT:-180}"
POLL="${STREAM_SYNC_POLL:-5}"
CHECK_TIMEOUT="${STREAM_CHECK_TIMEOUT:-8}"
# 节点侧整体限时比轮询总时长短一点：超时被杀的节点能及时交回结果（判失败），而不是一直挂着。
REMOTE_TIMEOUT=$((SYNC_TIMEOUT > 30 ? SYNC_TIMEOUT - 10 : SYNC_TIMEOUT))

# 在 GitHub Actions 里输出注解，本地输出普通文字。
log_error() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::error::$*"; else echo "错误：$*" >&2; fi; }
log_warn() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::warning::$*"; else echo "警告：$*" >&2; fi; }

for bin in curl jq base64; do
  command -v "$bin" > /dev/null 2>&1 || { log_error "缺少依赖：$bin"; exit 2; }
done

if [ -z "${KOMARI_API_KEY:-}" ] && [ -n "${KOMARI_API_KEY_FILE:-}" ]; then
  KOMARI_API_KEY=$(tr -d '[:space:]' < "$KOMARI_API_KEY_FILE")
fi
KOMARI_API_KEY=$(printf '%s' "${KOMARI_API_KEY:-}" | tr -d '[:space:]')
if [ -z "${KOMARI_URL:-}" ] || [ -z "$KOMARI_API_KEY" ]; then
  log_error "需要 KOMARI_URL 与 KOMARI_API_KEY（或 KOMARI_API_KEY_FILE）"
  exit 2
fi
BASE="${KOMARI_URL%/}"

CHECK_SCRIPT="$(cd "$(dirname "$0")" && pwd)/stream-check.sh"
[ -r "$CHECK_SCRIPT" ] || { log_error "找不到 $CHECK_SCRIPT"; exit 2; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
# 认证头写进 600 权限的临时文件交给 curl（-H @文件），密钥不出现在进程参数和日志里。
umask 077
printf 'Authorization: Bearer %s\n' "$KOMARI_API_KEY" > "$WORK/auth"

# api <方法> <路径> [JSON 请求体]：响应体写到 $WORK/body，HTTP 状态码放进 ${HTTP}。网络失败时 HTTP=000。
HTTP=000
api() {
  local method="$1" path="$2" data="${3:-}"
  local args=(-sS --max-time 30 -o "$WORK/body" -w '%{http_code}' -X "$method" -H "@$WORK/auth")
  if [ -n "$data" ]; then
    printf '%s' "$data" > "$WORK/req"
    args+=(-H "Content-Type: application/json" --data-binary "@$WORK/req")
  fi
  : > "$WORK/body"
  HTTP=$(curl "${args[@]}" "$BASE$path" 2> "$WORK/curl-err") || HTTP=000
}

# 抹掉完整 uuid：面板的报错和节点输出里都可能带。
mask_uuid() { sed -E 's/[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}/<uuid>/g'; }

# 面板返回的 message（包裹格式 {status,message,data}）；不是 JSON 时给空串。
api_message() { jq -r '.message // .error // empty' "$WORK/body" 2> /dev/null | mask_uuid || true; }

# 解释鉴权失败：exec 是“敏感操作”，旧版或特殊配置下可能要求 2FA；当前 Komari 对 API Key 免 2FA。
explain_auth_failure() {
  local what="$1" msg
  msg=$(api_message)
  case "$msg" in
    *2FA* | *2fa* | *two*factor* | *Two*Factor*)
      log_error "$what 被拒绝：面板要求二次验证（${msg}）。请用 API 密钥调用（当前 Komari 对 API Key 免 2FA）；若你的版本仍要求，只能升级 Komari 或关闭该账号的 2FA，定时任务无法输入动态码。"
      ;;
    *)
      log_error "$what 被拒绝（HTTP ${HTTP}）：API 密钥不对或未保存。请在 Komari 后台「设置 → API 密钥」生成后点保存，并确认 KOMARI_API_KEY 与之完全一致。"
      ;;
  esac
}

# 节点显示名：GitHub Actions 日志在公开仓库里人人可看，只写面板节点列表里的序号，不写名称和 uuid；
# 本地运行写名称，隐藏节点写 uuid 前 8 位。
node_label() {
  jq -r --arg u "$1" --arg ci "${GITHUB_ACTIONS:-}" '(map(.uuid) | index($u)) as $i | map(select(.uuid == $u)) | first
    | if $ci != "" then (if $i == null then "未知节点" else "第 \($i + 1) 个节点" end)
      elif . == null then $u[0:8]
      elif (.hidden // false) then "隐藏节点 " + (.uuid[0:8])
      else ((.name // "") | if . == "" then $u[0:8] else . end) end' "$WORK/clients"
}

# 只接受脚本约定的格式，防止节点被篡改后往公开备注里塞任意内容。
VALID_FILTER='(.v == 1) and (.t | type == "number")
  and ([(.["4"] // {}), (.["6"] // {})] | all(type == "object" and (to_entries | all(.value | type == "string" and test("^[ynox](:[A-Z]{2})?$")))))
  and ((keys - ["v", "t", "4", "6"]) | length == 0)'

# 换掉旧块（可能有多块，含历史两字母前缀），保留站长原来的备注，新块追加在末尾。与 src/features/ip-profile/streamCheck.ts 的剥离规则一致。
REMARK_FILTER='((. // "") | gsub("\\s*\\[(?:nodora|[a-z]{2})-stream:v1\\][\\s\\S]*?\\[/(?:nodora|[a-z]{2})-stream\\]"; ""))
  | if . == "" then $block else . + "\n" + $block end'

# 节点上执行的命令：自包含（节点不一定有仓库），脚本以 base64 内联，避免从网上拉脚本的供应链风险。
# agent 用 `sh -s` 从标准输入读命令，所以命令长度不受参数长度限制；agent 本身没有执行超时，这里用
# timeout 兜底（没有 timeout 命令的系统就不限时）。没有 bash 时退回 sh（stream-check.sh 兼容 dash）。
build_command() {
  local b64
  b64=$(base64 < "$CHECK_SCRIPT" | tr -d '\n')
  printf '%s' "LP_B64='$b64'; "
  printf '%s' 'command -v base64 >/dev/null 2>&1 || { echo "nodora-stream: base64 not found"; exit 127; }; '
  printf '%s' 'command -v curl >/dev/null 2>&1 || { echo "nodora-stream: curl not found"; exit 127; }; '
  printf '%s' 'LP_SH=sh; command -v bash >/dev/null 2>&1 && LP_SH=bash; '
  printf '%s' 'LP_TO=; command -v timeout >/dev/null 2>&1 && LP_TO="timeout '"$REMOTE_TIMEOUT"'"; '
  printf '%s' 'STREAM_CHECK_TIMEOUT='"$CHECK_TIMEOUT"' $LP_TO $LP_SH -c "$(printf %s "$LP_B64" | base64 -d)" nodora-stream'
}

# 节点输出里可能混着 stderr（agent 把 stderr 追加在 stdout 后面），取最后一行以 {"v":1 开头的 JSON。
extract_json() {
  printf '%s\n' "$1" | tr -d '\r' | grep -E '^[[:space:]]*\{"v":1[,}]' | tail -n 1 | sed 's/^[[:space:]]*//'
}

# 失败时给一小段输出方便排查：只取末尾 3 行、最多 300 字，并抹掉像 uuid、IP 的字符串（公开日志）。
snippet() {
  printf '%s\n' "$1" | tail -n 3 | tr '\n' ' ' | mask_uuid | cut -c1-300 |
    sed -E 's/[0-9]{1,3}(\.[0-9]{1,3}){3}/x.x.x.x/g; s/([0-9a-fA-F]{1,4}:){3,}[0-9a-fA-F:]*/x:x::x/g'
}

# ---------- 1. 节点列表 ----------
api GET /api/admin/client/list
case "$HTTP" in
  200) ;;
  401 | 403) explain_auth_failure "读取节点列表"; exit 2 ;;
  000) log_error "连不上面板：$(sed -E 's#https?://[^ ]+#<KOMARI_URL>#g' "$WORK/curl-err" | head -n1)"; exit 2 ;;
  *) log_error "读取节点列表失败（HTTP ${HTTP}）：$(api_message)"; exit 2 ;;
esac
# 新版 list 直接返回数组；兼容个别版本包一层 {data:[…]}。
if ! jq -e 'if type == "array" then . else .data end | type == "array"' "$WORK/body" > /dev/null 2>&1; then
  log_error "节点列表不是预期的 JSON 数组（KOMARI_URL 是否指向面板根地址？）"
  exit 2
fi
jq -c 'if type == "array" then . else .data end' "$WORK/body" > "$WORK/clients"

# ---------- 2. 过滤 ----------
WANT=$(jq -Rsc 'split("[,\n]"; null) | map(gsub("^\\s+|\\s+$"; "")) | map(select(. != ""))' <<< "${STREAM_NODES:-}")
jq -r --slurpfile clients "$WORK/clients" \
  '.[] | select(. as $t | $clients[0] | any(.uuid == $t or .name == $t) | not)' <<< "$WANT" |
  while IFS= read -r token; do log_warn "STREAM_NODES 里的「$([ -n "${GITHUB_ACTIONS:-}" ] && echo "***" || echo "$token")」在面板中找不到，已忽略"; done
jq -c --argjson want "$WANT" '
  map(select(($want | length) == 0 or (.uuid as $u | .name as $n | $want | index($u) != null or index($n) != null)))' \
  "$WORK/clients" > "$WORK/selected"
# 数组逐行读入、空数组用 ${X[@]+…} 展开：macOS 自带的 bash 3.2 没有 mapfile，空数组也会触发 set -u。
# Windows 节点的远程执行走 PowerShell，跑不了这个 sh 脚本，直接跳过。
WINDOWS=()
while IFS= read -r line; do WINDOWS+=("$line"); done < <(jq -r '.[] | select((.os // "") | test("windows"; "i")) | .uuid' "$WORK/selected")
TARGETS=()
while IFS= read -r line; do TARGETS+=("$line"); done < <(jq -r '.[] | select((.os // "") | test("windows"; "i") | not) | .uuid' "$WORK/selected")
for u in ${WINDOWS[@]+"${WINDOWS[@]}"}; do echo "跳过 $(node_label "$u")：Windows 节点不支持"; done
if [ "${#TARGETS[@]}" -eq 0 ]; then
  log_warn "没有可检测的节点"
  exit 0
fi
echo "检测 ${#TARGETS[@]} 个节点${STREAM_NODES:+（按 STREAM_NODES 过滤）}$([ "$DRY_RUN" = 1 ] && echo '，试运行不写面板')"

# ---------- 3. 下发远程执行 ----------
COMMAND=$(build_command)
api POST /api/admin/task/exec "$(jq -nc --arg c "$COMMAND" '{command: $c, clients: $ARGS.positional}' --args "${TARGETS[@]}")"
case "$HTTP" in
  200) ;;
  401 | 403) explain_auth_failure "远程执行"; exit 2 ;;
  400)
    msg=$(api_message)
    if [ "$msg" = "No clients connected" ]; then
      log_warn "所选节点都不在线，本次不更新（旧数据保留）"
      exit 0
    fi
    log_error "远程执行请求被拒绝：$msg"
    exit 2
    ;;
  *) log_error "远程执行失败（HTTP ${HTTP}）：$(api_message)"; exit 2 ;;
esac
TASK_ID=$(jq -r '.data.task_id // .task_id // empty' "$WORK/body")
[ -n "$TASK_ID" ] || { log_error "远程执行没有返回 task_id"; exit 2; }
# 在线（WebSocket 直连）+ 排队（agent 在线但走轮询通道）的节点会真正执行；其余面板直接记 “Client offline!”。
DISPATCHED=()
while IFS= read -r line; do DISPATCHED+=("$line"); done < <(jq -r '(.data // .) | ((.clients // []) + (.queued_clients // [])) | .[]' "$WORK/body")
OFFLINE=()
for u in "${TARGETS[@]}"; do
  printf '%s\n' ${DISPATCHED[@]+"${DISPATCHED[@]}"} | grep -qxF "$u" || OFFLINE+=("$u")
done
for u in ${OFFLINE[@]+"${OFFLINE[@]}"}; do echo "跳过 $(node_label "$u")：离线（旧数据保留）"; done
if [ "${#DISPATCHED[@]}" -eq 0 ]; then
  log_warn "没有节点接到任务，本次不更新"
  exit 0
fi

# ---------- 4. 轮询结果 ----------
DISPATCHED_JSON=$(printf '%s\n' ${DISPATCHED[@]+"${DISPATCHED[@]}"} | jq -R . | jq -sc .)
deadline=$(($(date +%s) + SYNC_TIMEOUT))
echo '[]' > "$WORK/results"
while :; do
  api GET "/api/admin/task/$TASK_ID/result"
  if [ "$HTTP" = 200 ]; then
    jq -c 'if type == "array" then . else (.data // []) end' "$WORK/body" > "$WORK/results" 2> /dev/null || echo '[]' > "$WORK/results"
    done_count=$(jq --argjson want "$DISPATCHED_JSON" \
      '[.[] | select((.client as $c | $want | index($c)) != null and .finished_at != null)] | length' "$WORK/results")
    [ "$done_count" -ge "${#DISPATCHED[@]}" ] && break
  elif [ "$HTTP" = 401 ] || [ "$HTTP" = 403 ]; then
    explain_auth_failure "读取任务结果"
    exit 2
  fi
  # 404 = 结果行还没建好；其他错误（网络抖动）也只是继续等，直到超时。
  [ "$(date +%s)" -lt "$deadline" ] || break
  sleep "$POLL"
done

# ---------- 5. 解析并写回 ----------
ok=0
failed=0
late_offline=0
for u in ${DISPATCHED[@]+"${DISPATCHED[@]}"}; do
  label=$(node_label "$u")
  row=$(jq -c --arg u "$u" 'map(select(.client == $u)) | first // empty' "$WORK/results")
  if [ -z "$row" ] || [ "$(jq -r '.finished_at // empty' <<< "$row")" = "" ]; then
    log_error "${label}：${SYNC_TIMEOUT}s 内没有交回结果（节点忙或检测超时），旧数据保留"
    failed=$((failed + 1))
    continue
  fi
  output=$(jq -r '.result // ""' <<< "$row")
  code=$(jq -r '.exit_code // "null"' <<< "$row")
  case "$output" in
    "Client offline!"*)
      echo "跳过 ${label}：执行时离线（旧数据保留）"
      late_offline=$((late_offline + 1))
      continue
      ;;
    "Remote control is disabled."*)
      log_error "${label}：agent 带了 --disable-web-ssh，远程执行被禁用。去掉该参数重启 agent 后才能检测"
      failed=$((failed + 1))
      continue
      ;;
  esac
  json=$(extract_json "$output")
  if [ -z "$json" ] || ! jq -e "$VALID_FILTER" <<< "$json" > /dev/null 2>&1; then
    log_error "${label}：输出里没有合格的检测结果（exit ${code}）：$(snippet "$output")"
    failed=$((failed + 1))
    continue
  fi
  compact=$(jq -c . <<< "$json")
  # 写回前重新读一次这台节点，尽量不覆盖检测期间站长刚改过的备注；读不到再用列表里的值。
  api GET "/api/admin/client/$u"
  if [ "$HTTP" = 200 ] && jq -e '(if has("data") and (.data | type == "object") then .data else . end) | .uuid' "$WORK/body" > /dev/null 2>&1; then
    old=$(jq -r 'if has("data") and (.data | type == "object") then .data else . end | .public_remark // ""' "$WORK/body")
  else
    old=$(jq -r --arg u "$u" 'map(select(.uuid == $u)) | first | .public_remark // ""' "$WORK/clients")
  fi
  new=$(jq -rn --arg old "$old" --arg block "[nodora-stream:v1]${compact}[/nodora-stream]" "\$old | $REMARK_FILTER")
  if [ "$DRY_RUN" = 1 ]; then
    echo "[dry-run] $label 新备注："
    # 备注可能写着商家等信息，同样不进 Actions 日志。
    if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "    （内容不写入日志）"; else printf '%s\n' "$new" | sed 's/^/    /'; fi
    ok=$((ok + 1))
    continue
  fi
  # 编辑接口按传入字段做部分更新（gorm Updates(map)），只传 public_remark，不回传整对象。
  api POST "/api/admin/client/$u/edit" "$(jq -nc --arg r "$new" '{public_remark: $r}')"
  if [ "$HTTP" = 200 ]; then
    echo "已写入 $label"
    ok=$((ok + 1))
  else
    log_error "${label}：写回失败（HTTP ${HTTP}）：$(api_message)"
    failed=$((failed + 1))
  fi
done

skipped=$((${#OFFLINE[@]} + ${#WINDOWS[@]} + late_offline))
echo "完成：成功 ${ok}，失败 ${failed}，跳过 $skipped"
[ "$failed" -eq 0 ] || exit 1
