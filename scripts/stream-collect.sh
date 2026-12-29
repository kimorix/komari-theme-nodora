#!/usr/bin/env bash
# Nodora 流媒体解锁收集器（SSH 备选方案）：在【一台可信机器】上运行（持有 Komari 管理 API 密钥、能 ssh 到各节点）。
# 首选方案是 scripts/stream-sync.sh + GitHub Actions（走 Komari 远程执行，不需要 SSH），见 docs/stream-check.md；
# 节点 agent 带了 --disable-web-ssh、或不想开放远程执行时再用本脚本。
# 对清单里的每个节点：ssh 过去执行 stream-check.sh → 校验输出 JSON → 读该节点当前的完整信息 →
# 把 public_remark 里旧的 [nodora-stream:v1]…[/nodora-stream] 块换成新的 → POST /api/admin/client/:uuid/edit（只传 public_remark）。
#
# 用法：
#   KOMARI_URL=https://panel.example.com KOMARI_API_KEY_FILE=~/.config/komari/api-key \
#     scripts/stream-collect.sh nodes.txt [--dry-run]
# nodes.txt 每行 “<节点 uuid> <ssh 目标>”，# 开头为注释，例如：
#   00000000-0000-0000-0000-000000000000 root@node1.example.com
# 也可用 KOMARI_API_KEY 直接传密钥（不推荐写进 shell 历史）；密钥文件请设 600 权限。
# 依赖：bash、curl、jq、ssh（节点上只需要 bash + curl）。
set -euo pipefail

usage() {
  echo "用法：KOMARI_URL=… KOMARI_API_KEY_FILE=… $0 <节点清单> [--dry-run]" >&2
  exit 2
}

[ $# -ge 1 ] || usage
LIST="$1"
DRY_RUN=0
[ "${2:-}" = "--dry-run" ] && DRY_RUN=1
[ -r "$LIST" ] || { echo "读不到节点清单：$LIST" >&2; exit 2; }
: "${KOMARI_URL:?需要 KOMARI_URL}"
if [ -z "${KOMARI_API_KEY:-}" ] && [ -n "${KOMARI_API_KEY_FILE:-}" ]; then
  KOMARI_API_KEY=$(tr -d '[:space:]' < "$KOMARI_API_KEY_FILE")
fi
: "${KOMARI_API_KEY:?需要 KOMARI_API_KEY 或 KOMARI_API_KEY_FILE}"

BASE="${KOMARI_URL%/}"
AUTH="Authorization: Bearer $KOMARI_API_KEY"
CHECK_SCRIPT="$(cd "$(dirname "$0")" && pwd)/stream-check.sh"
[ -r "$CHECK_SCRIPT" ] || { echo "找不到 $CHECK_SCRIPT" >&2; exit 2; }

# 一次取全部节点（管理接口，含 public_remark 等完整字段）；兼容 {data:[…]} 与直接数组两种返回。
CLIENTS=$(curl -fsS --max-time 20 "$BASE/api/admin/client/list" -H "$AUTH" | jq -c '.data // .')

failed=0
while read -r uuid target _; do
  case "$uuid" in "" | \#*) continue ;; esac
  echo "== $uuid ($target)"
  if ! result=$(ssh -o BatchMode=yes -o ConnectTimeout=10 "$target" 'bash -s' < "$CHECK_SCRIPT"); then
    echo "   ssh 或检测失败，跳过" >&2
    failed=$((failed + 1))
    continue
  fi
  # 只接受脚本约定的格式，防止节点被篡改后往备注里塞任意内容。
  if ! printf '%s' "$result" | jq -e '
      (.v == 1) and (.t | type == "number")
      and ([(.["4"] // {}), (.["6"] // {})] | all(to_entries | all(.value | test("^[ynox](:[A-Z]{2})?$"))))
    ' > /dev/null 2>&1; then
    echo "   输出格式不对，跳过：$result" >&2
    failed=$((failed + 1))
    continue
  fi
  compact=$(printf '%s' "$result" | jq -c .)
  client=$(printf '%s' "$CLIENTS" | jq -c --arg u "$uuid" 'map(select(.uuid == $u)) | first // empty')
  if [ -z "$client" ]; then
    echo "   面板里没有这个 uuid，跳过" >&2
    failed=$((failed + 1))
    continue
  fi
  # 换掉旧块（可能有多块），保留站长原来的备注，新块追加在末尾。
  # 编辑接口按传入字段做部分更新（Komari 源码：SaveClient → gorm Updates(map)），所以只传 public_remark，
  # 不回传整对象，避免把读到的其他字段（含 token 等）原样写回。
  payload=$(printf '%s' "$client" | jq -c --arg block "[nodora-stream:v1]${compact}[/nodora-stream]" '
    {public_remark: (
      ((.public_remark // "") | gsub("\\s*\\[(?:nodora|[a-z]{2})-stream:v1\\][\\s\\S]*?\\[/(?:nodora|[a-z]{2})-stream\\]"; ""))
      | if . == "" then $block else . + "\n" + $block end
    )}')
  if [ "$DRY_RUN" = 1 ]; then
    echo "   [dry-run] 新备注：$(printf '%s' "$payload" | jq -r .public_remark)"
    continue
  fi
  if curl -fsS --max-time 20 -X POST "$BASE/api/admin/client/$uuid/edit" -H "$AUTH" \
    -H "Content-Type: application/json" -d "$payload" > /dev/null; then
    echo "   已写入"
  else
    echo "   写入失败" >&2
    failed=$((failed + 1))
  fi
done < "$LIST"

[ "$failed" -eq 0 ] || { echo "有 $failed 个节点未更新" >&2; exit 1; }
