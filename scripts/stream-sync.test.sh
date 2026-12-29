#!/usr/bin/env bash
# stream-sync.sh 的端到端测试：起一个本地假 Komari（python http.server，模拟 client/list、client/:uuid、
# task/exec、task/:id/result、client/:uuid/edit 的真实响应格式），把 --dry-run、正式写回、鉴权 / 2FA
# 报错各跑一遍。其中一个“节点”会在本机用 sh -s 真正执行下发的命令（curl 换成桩），验证 base64 内联命令可用。
# 用法：bash scripts/stream-sync.test.sh（依赖 bash、curl、jq、python3）
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SYNC="$ROOT/scripts/stream-sync.sh"
T=$(mktemp -d)
SERVER_PID=
cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2> /dev/null || true
  rm -rf "$T"
}
trap cleanup EXIT

pass=0
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok - $*"; pass=$((pass + 1)); }

# 节点侧 curl 桩：只回 Cloudflare trace（IPv4 出口 JP）和 OpenAI 合规接口，其余一律连不上。
mkdir -p "$T/bin"
cat > "$T/bin/curl" << 'EOF'
#!/bin/sh
fam=""; url=""
for a in "$@"; do
  case "$a" in -4) fam=4 ;; -6) fam=6 ;; http*) url="$a" ;; esac
done
[ "$fam" = 4 ] || exit 7
case "$url" in
  *cdn-cgi/trace) printf 'fl=1\nloc=JP\n' ;;
  *api.openai.com*) printf '{"cookie":"ok"}' ;;
  *) exit 7 ;;
esac
EOF
chmod +x "$T/bin/curl"

cat > "$T/server.py" << 'EOF'
import json, os, re, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KEY = "test-key-0123456789"
STATE = json.load(open(sys.argv[2]))
LOCK = threading.Lock()
TASKS = {}
EDITS = []
STUB_PATH = sys.argv[3]

def finish(task_id, uuid, result, code, delay):
    time.sleep(delay)
    with LOCK:
        for r in TASKS[task_id]:
            if r["client"] == uuid:
                r.update(result=result, exit_code=code, finished_at="2026-11-09T02:00:00Z")

def run_real(task_id, uuid, command):
    env = dict(os.environ, PATH=STUB_PATH + ":" + os.environ["PATH"])
    p = subprocess.run(["sh", "-s"], input=command, capture_output=True, text=True, env=env)
    out = p.stdout + (("\n" + p.stderr) if p.stderr else "")
    finish(task_id, uuid, out, p.returncode, 0)

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def authed(self):
        if self.headers.get("Authorization") != "Bearer " + KEY:
            self.send(401, {"status": "error", "message": "Unauthorized."})
            return False
        return True
    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"null")
    def do_GET(self):
        if self.path == "/__edits":
            return self.send(200, EDITS)
        if self.path == "/__clients":
            return self.send(200, STATE["clients"])
        if not self.authed(): return
        if self.path == "/api/admin/client/list":
            return self.send(200, STATE["clients"])  # WithRaw：裸数组
        m = re.fullmatch(r"/api/admin/task/(\w+)/result", self.path)
        if m:
            with LOCK:
                rows = [dict(r, client_info={"uuid": r["client"]}) for r in TASKS.get(m.group(1), [])]
            if not rows:
                return self.send(404, {"status": "error", "message": "No results found for this task"})
            return self.send(200, {"status": "success", "message": "", "data": rows})
        m = re.fullmatch(r"/api/admin/client/([\w-]+)", self.path)
        if m:
            c = next((c for c in STATE["clients"] if c["uuid"] == m.group(1)), None)
            return self.send(200, c) if c else self.send(500, {"status": "error", "message": "record not found"})
        self.send(404, {"status": "error", "message": "not found"})
    def do_POST(self):
        if not self.authed(): return
        if self.path == "/api/admin/task/exec":
            if STATE.get("require_2fa") and not self.headers.get("X-2FA-Code"):
                return self.send(401, {"status": "error", "message": "2FA code is required"})
            req = self.body()
            behav = STATE["behaviour"]
            online = [u for u in req["clients"] if behav.get(u, "offline") != "offline"]
            offline = [u for u in req["clients"] if u not in online]
            if not online:
                return self.send(400, {"status": "error", "message": "No clients connected"})
            tid = "t%d" % int(time.time() * 1000)
            with LOCK:
                TASKS[tid] = [{"task_id": tid, "client": u, "result": "", "exit_code": None,
                               "finished_at": None, "created_at": "2026-11-09T02:00:00Z"} for u in req["clients"]]
            for u in offline:
                finish(tid, u, "Client offline!", -1, 0)
            for u in online:
                b = behav[u]
                if b == "real":
                    threading.Thread(target=run_real, args=(tid, u, req["command"])).start()
                elif b.startswith("canned:"):
                    threading.Thread(target=finish, args=(tid, u, b[7:], 0, 1.5)).start()
                elif b == "disabled":
                    threading.Thread(target=finish, args=(tid, u, "Remote control is disabled.", -1, 0)).start()
                # "never"：一直不交结果，测超时
            queued = [u for u in online if behav[u] == "never"]
            direct = [u for u in online if u not in queued]
            return self.send(200, {"status": "success", "message": "",
                                   "data": {"task_id": tid, "clients": direct, "queued_clients": queued}})
        m = re.fullmatch(r"/api/admin/client/([\w-]+)/edit", self.path)
        if m:
            upd = self.body()
            EDITS.append({"uuid": m.group(1), "body": upd})
            for c in STATE["clients"]:
                if c["uuid"] == m.group(1):
                    c.update(upd)  # 与 gorm Updates(map) 一样只改传入的字段
            return self.send(200, {"status": "success", "message": ""})
        self.send(404, {"status": "error", "message": "not found"})

ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
EOF

U_REAL=11111111-0000-0000-0000-000000000001
U_NOISY=11111111-0000-0000-0000-000000000002
U_BAD=11111111-0000-0000-0000-000000000003
U_OFF=11111111-0000-0000-0000-000000000004
U_WIN=11111111-0000-0000-0000-000000000005
U_HID=11111111-0000-0000-0000-000000000006
U_DIS=11111111-0000-0000-0000-000000000007
U_SLOW=11111111-0000-0000-0000-000000000008

write_state() {
  local require_2fa="${1:-false}"
  jq -n --argjson r "$require_2fa" \
    --arg a "$U_REAL" --arg b "$U_NOISY" --arg c "$U_BAD" --arg d "$U_OFF" \
    --arg e "$U_WIN" --arg f "$U_HID" --arg g "$U_DIS" --arg h "$U_SLOW" '{
    require_2fa: $r,
    clients: [
      {uuid: $a, name: "real-node", os: "Debian GNU/Linux 12", token: "tok-a", price: 9.9,
       public_remark: "", remark: "私有备注"},
      {uuid: $b, name: "noisy node", os: "Ubuntu 24.04", token: "tok-b",
       public_remark: "站长写的备注\n第二行\n[nodora-stream:v1]{\"v\":1,\"t\":1}[/nodora-stream]\n[nodora-stream:v1]{\"v\":1,\"t\":2}[/nodora-stream]"},
      {uuid: $c, name: "bad-node", os: "Alpine Linux", token: "tok-c",
       public_remark: "保留我[nodora-stream:v1]{\"v\":1,\"t\":3}[/nodora-stream]"},
      {uuid: $d, name: "offline-node", os: "Debian", token: "tok-d", public_remark: "离线备注"},
      {uuid: $e, name: "win-node", os: "Windows Server 2022", token: "tok-e", public_remark: "win"},
      {uuid: $f, name: "secret-name", hidden: true, os: "Debian", token: "tok-f", public_remark: "隐藏"},
      {uuid: $g, name: "disabled-node", os: "Debian", token: "tok-g", public_remark: "dis"},
      {uuid: $h, name: "slow-node", os: "Debian", token: "tok-h", public_remark: "slow"}
    ],
    behaviour: {
      ($a): "real",
      ($b): "canned:curl: (6) Could not resolve host\n{\"v\":1,\"t\":1794200000,\"4\":{\"nf\":\"n:US\",\"yt\":\"y:US\"},\"6\":{\"nf\":\"o:US\"}}\nbash: warning from 203.0.113.9",
      ($c): "canned:{\"v\":1,\"t\":1794200000,\"4\":{\"nf\":\"<script>\"}}",
      ($d): "offline",
      ($f): "canned:{\"v\":1,\"t\":1794200001,\"4\":{\"gpt\":\"x\"}}",
      ($g): "disabled",
      ($h): "never"
    }}' > "$T/state.json"
}

PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
start_server() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2> /dev/null && wait "$SERVER_PID" 2> /dev/null || true
  python3 "$T/server.py" "$PORT" "$T/state.json" "$T/bin" &
  SERVER_PID=$!
  for _ in $(seq 50); do curl -s "http://127.0.0.1:$PORT/__edits" > /dev/null 2>&1 && return; sleep 0.1; done
  fail "假服务器没起来"
}

run_sync() {
  set +e
  GITHUB_ACTIONS="${CI_LOG:-}" KOMARI_URL="http://127.0.0.1:$PORT/" KOMARI_API_KEY="${KEY:-test-key-0123456789}" \
    STREAM_SYNC_TIMEOUT="${TIMEOUT:-8}" STREAM_SYNC_POLL=1 STREAM_NODES="${NODES:-}" \
    bash "$SYNC" "$@" > "$T/out" 2>&1
  RC=$?
  set -e
}

# ---------- 1. 试运行：不写面板 ----------
write_state
start_server
run_sync --dry-run
cat "$T/out"
[ "$RC" = 1 ] || fail "dry-run 退出码应为 1（有失败节点），实际 $RC"
[ "$(curl -s "http://127.0.0.1:$PORT/__edits")" = "[]" ] || fail "dry-run 不应写面板"
grep -q '\[dry-run\] real-node 新备注' "$T/out" || fail "real-node 应有试运行输出"
grep -q '"gpt":"n:JP"' "$T/out" || fail "real-node 应在本机真正执行内联脚本并得到 gpt n:JP"
grep -q '隐藏节点 11111111' "$T/out" || fail "隐藏节点应只显示 uuid 前缀"
! grep -q 'secret-name' "$T/out" || fail "日志不应出现隐藏节点名称"
! grep -q 'test-key' "$T/out" || fail "日志不应出现密钥"
! grep -q '127.0.0.1' "$T/out" || fail "日志不应出现面板地址"
! grep -q '203.0.113.9' "$T/out" || fail "失败片段里的 IP 应被抹掉"
grep -q 'win-node：Windows' "$T/out" || fail "Windows 节点应跳过"
grep -q 'offline-node：离线' "$T/out" || fail "离线节点应跳过"
grep -q 'disable-web-ssh' "$T/out" || fail "被禁用远程执行的节点应提示 --disable-web-ssh"
grep -q 'slow-node：8s 内没有交回结果' "$T/out" || fail "超时节点应报失败"
grep -q 'bad-node：输出里没有合格的检测结果' "$T/out" || fail "格式不对的输出应拒收"
grep -q '完成：成功 3，失败 3，跳过 2' "$T/out" || fail "汇总不对"
CI_LOG=true NODES="real-node,noisy node,bad-node,offline-node,win-node,no-such-node" run_sync --dry-run
! grep -qE 'real-node|noisy node|bad-node|offline-node|win-node|no-such-node|"gpt"' "$T/out" || fail "Actions 日志不应出现节点名或备注"
grep -q '节点 [0-9a-f]\{8\}' "$T/out" || fail "Actions 日志应写 uuid 前缀"
ok "dry-run：不写面板、真实执行内联命令、过滤与各类失败提示正确、日志无密钥 / 地址 / 隐藏名称"

# ---------- 2. 正式写回 ----------
run_sync
cat "$T/out"
[ "$RC" = 1 ] || fail "写回退出码应为 1，实际 $RC"
EDITS=$(curl -s "http://127.0.0.1:$PORT/__edits")
CLIENTS=$(curl -s "http://127.0.0.1:$PORT/__clients")
[ "$(jq 'length' <<< "$EDITS")" = 3 ] || fail "应只写 3 个节点：$EDITS"
jq -e 'all(.body | keys == ["public_remark"])' <<< "$EDITS" > /dev/null || fail "edit 请求体只能含 public_remark：$EDITS"
jq -e --arg b "$U_BAD" --arg d "$U_OFF" --arg g "$U_DIS" --arg h "$U_SLOW" \
  'map(.uuid) | (index($b), index($d), index($g), index($h)) == null' <<< "$EDITS" > /dev/null ||
  fail "失败 / 离线节点不应被写"
noisy=$(jq -r --arg u "$U_NOISY" '.[] | select(.uuid == $u) | .public_remark' <<< "$CLIENTS")
expected_noisy=$'站长写的备注\n第二行\n[nodora-stream:v1]{"v":1,"t":1794200000,"4":{"nf":"n:US","yt":"y:US"},"6":{"nf":"o:US"}}[/nodora-stream]'
[ "$noisy" = "$expected_noisy" ] || fail "noisy 备注应保留原文、旧块全部换成一个新块：$noisy"
real=$(jq -r --arg u "$U_REAL" '.[] | select(.uuid == $u) | .public_remark' <<< "$CLIENTS")
[[ "$real" =~ ^\[nodora-stream:v1\]\{\"v\":1,\"t\":[0-9]+,\"4\":\{\"gpt\":\"n:JP\"\}\}\[/nodora-stream\]$ ]] ||
  fail "空备注应只有新块：$real"
hid=$(jq -r --arg u "$U_HID" '.[] | select(.uuid == $u) | .public_remark' <<< "$CLIENTS")
[ "$hid" = $'隐藏\n[nodora-stream:v1]{"v":1,"t":1794200001,"4":{"gpt":"x"}}[/nodora-stream]' ] || fail "隐藏节点备注不对：$hid"
jq -e --arg u "$U_REAL" '.[] | select(.uuid == $u) | .token == "tok-a" and .remark == "私有备注" and .price == 9.9 and .name == "real-node"' \
  <<< "$CLIENTS" > /dev/null || fail "其他字段不应被改动"
bad=$(jq -r --arg u "$U_BAD" '.[] | select(.uuid == $u) | .public_remark' <<< "$CLIENTS")
[ "$bad" = '保留我[nodora-stream:v1]{"v":1,"t":3}[/nodora-stream]' ] || fail "失败节点旧数据应保留：$bad"
ok "写回：只传 public_remark、只换标记块、保留原备注与其他字段、失败节点旧数据不动"

# ---------- 3. 白名单：名称 + uuid ----------
write_state
start_server
NODES="noisy node, $U_HID,不存在的节点" run_sync
cat "$T/out"
[ "$RC" = 0 ] || fail "白名单内都成功时退出码应为 0，实际 $RC"
[ "$(curl -s "http://127.0.0.1:$PORT/__edits" | jq -c 'map(.uuid) | sort')" = "$(jq -nc --arg a "$U_NOISY" --arg b "$U_HID" '[$a,$b] | sort')" ] ||
  fail "白名单应只写 noisy 与隐藏节点"
grep -q '不存在的节点」在面板中找不到' "$T/out" || fail "找不到的白名单项应警告"
ok "STREAM_NODES 白名单（名称含空格、uuid、无效项）"

# ---------- 4. 全部离线：跳过并成功退出 ----------
NODES="$U_OFF" run_sync
[ "$RC" = 0 ] && grep -q '都不在线' "$T/out" || fail "全部离线应以 0 退出并提示：$(cat "$T/out")"
ok "全部离线时跳过、退出码 0"

# ---------- 5. 密钥错误 / 2FA ----------
KEY=wrong-key-000000 run_sync
[ "$RC" = 2 ] && grep -q 'API 密钥不对或未保存' "$T/out" || fail "错误密钥应退出 2 并提示：$(cat "$T/out")"
! grep -q 'wrong-key' "$T/out" || fail "错误密钥也不能打印"
write_state true
start_server
run_sync
[ "$RC" = 2 ] && grep -q '面板要求二次验证' "$T/out" || fail "2FA 应退出 2 并提示：$(cat "$T/out")"
ok "密钥错误与 2FA 拦截给出清楚提示，退出码 2"

# ---------- 6. 配置缺失 ----------
set +e
KOMARI_URL='' KOMARI_API_KEY='' bash "$SYNC" > "$T/out" 2>&1
RC=$?
set -e
[ "$RC" = 2 ] || fail "缺配置应退出 2"
ok "缺少 KOMARI_URL / KOMARI_API_KEY 时退出 2"

echo "全部通过（$pass 组）"
