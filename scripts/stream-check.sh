#!/usr/bin/env bash
# Nodora 流媒体解锁检测：在【节点本机】运行，用 curl 分别走 IPv4 / IPv6 检测各服务，
# 往标准输出打一行紧凑 JSON（格式见 src/features/ip-profile/streamCheck.ts 与 docs/stream-check.md）：
#   {"v":1,"t":<Unix 秒>,"4":{"nf":"n:US","yt":"y:US",...},"6":{...}}
# 状态码：y 解锁 / n 原生解锁 / o 仅自制剧 / x 不可用；某项测不出（超时、页面改版）就不写，主题显示“未检测”。
# 只依赖 bash + curl + grep/sed，不需要 root，不写任何文件，不上传任何东西——
# 结果由 scripts/stream-sync.sh 经 Komari 远程执行收回（首选），或由可信机器经 ssh 收集（scripts/stream-collect.sh），再写回面板。
#
# 说明：各服务的判定都是公开页面的启发式检测，页面改版后可能失准；“原生解锁”指服务给出的地区
# 与本机出口在 Cloudflare 看到的地区一致（不一致而能用记为“解锁”，常见于 DNS 解锁）。
set -u

UA="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
TIMEOUT="${STREAM_CHECK_TIMEOUT:-10}"

# fetch <族> <curl 其余参数...>：失败时输出空串，不让单项失败中断整个检测。
fetch() {
  local fam="$1"
  shift
  curl "-$fam" -sS -L --max-time "$TIMEOUT" -A "$UA" -H "Accept-Language: en-US,en;q=0.9" "$@" 2>/dev/null || true
}

upper() { tr '[:lower:]' '[:upper:]'; }

# 跟随跳转后的最终地址；连不上（状态码 000）时输出空串，避免把“没连上”误判成“能用”。
final_url() {
  local out
  out=$(fetch "$1" -o /dev/null -w '%{http_code} %{url_effective}' "$2")
  case "$out" in
    000* | "") return ;;
  esac
  printf '%s' "${out#* }"
}

# 出口地区（Cloudflare trace 的 loc），用来区分“原生解锁”与“解锁”。
trace_loc() {
  fetch "$1" "https://www.cloudflare.com/cdn-cgi/trace" | sed -n 's/^loc=\([A-Z][A-Z]\)$/\1/p' | head -n1
}

# 解锁且地区等于出口地区 → n，否则 y；地区为空时只写 y。
ok_code() {
  local region="$1" loc="$2"
  if [ -n "$region" ] && [ "$region" = "$loc" ]; then
    printf 'n:%s' "$region"
  elif [ -n "$region" ]; then
    printf 'y:%s' "$region"
  else
    printf 'y'
  fi
}

check_netflix() {
  local fam="$1" loc="$2" licensed original region
  # 70143836：授权剧（绝命毒师），能看 = 完整解锁；81280792：自制剧，只有它能看 = 仅自制剧。
  licensed=$(fetch "$fam" -o /dev/null -w '%{http_code}' "https://www.netflix.com/title/70143836")
  original=$(fetch "$fam" -o /dev/null -w '%{http_code}' "https://www.netflix.com/title/81280792")
  [ "$licensed$original" = "000000" ] && return
  region=$(fetch "$fam" "https://www.netflix.com/title/80018499" |
    grep -o '"requestCountry":{[^}]*"id":"[A-Z][A-Z]"' | grep -o '[A-Z][A-Z]"$' | tr -d '"' | head -n1)
  if [ "$licensed" = "200" ]; then
    ok_code "$region" "$loc"
  elif [ "$original" = "200" ]; then
    printf 'o%s' "${region:+:$region}"
  elif [ "$licensed" = "404" ] || [ "$licensed" = "403" ]; then
    printf 'x'
  fi
}

check_youtube() {
  local fam="$1" loc="$2" page region
  page=$(fetch "$fam" "https://www.youtube.com/premium")
  [ -z "$page" ] && return
  if printf '%s' "$page" | grep -q 'www.google.cn'; then printf 'x'; return; fi
  if printf '%s' "$page" | grep -qi 'Premium is not available in your country'; then printf 'x'; return; fi
  region=$(printf '%s' "$page" | grep -o '"INNERTUBE_CONTEXT_GL":"[A-Z][A-Z]"' | grep -o '[A-Z][A-Z]"$' | tr -d '"' | head -n1)
  ok_code "$region" "$loc"
}

check_disney() {
  local fam="$1" loc="$2" url
  # 简化判定：被重定向到 unavailable 页即不可用；地区需要登录接口，这里不取。
  url=$(final_url "$fam" "https://www.disneyplus.com/")
  [ -z "$url" ] && return
  case "$url" in
    *unavailable* | *preview*) printf 'x' ;;
    *) ok_code "" "$loc" ;;
  esac
}

check_prime() {
  local fam="$1" loc="$2" page region
  page=$(fetch "$fam" "https://www.primevideo.com")
  [ -z "$page" ] && return
  region=$(printf '%s' "$page" | grep -o '"currentTerritory":"[A-Z][A-Z]"' | grep -o '[A-Z][A-Z]"$' | tr -d '"' | head -n1)
  if [ -n "$region" ]; then ok_code "$region" "$loc"; else printf 'x'; fi
}

check_hbomax() {
  local fam="$1" loc="$2" url
  url=$(final_url "$fam" "https://www.hbomax.com/")
  [ -z "$url" ] && return
  case "$url" in
    *geo-availability* | *unavailable*) printf 'x' ;;
    *) ok_code "" "$loc" ;;
  esac
}

check_tiktok() {
  local fam="$1" loc="$2" page region
  page=$(fetch "$fam" "https://www.tiktok.com/explore")
  [ -z "$page" ] && return
  region=$(printf '%s' "$page" | grep -o '"region":"[A-Z][A-Z]"' | grep -o '[A-Z][A-Z]"$' | tr -d '"' | head -n1)
  if [ -n "$region" ]; then ok_code "$region" "$loc"; else printf 'x'; fi
}

check_chatgpt() {
  local fam="$1" loc="$2" body
  body=$(fetch "$fam" "https://api.openai.com/compliance/cookie_requirements")
  [ -z "$body" ] && return
  if printf '%s' "$body" | grep -q 'unsupported_country'; then printf 'x'; else ok_code "$loc" "$loc"; fi
}

check_claude() {
  local fam="$1" loc="$2" url
  url=$(final_url "$fam" "https://claude.ai/")
  [ -z "$url" ] && return
  case "$url" in
    *unavailable*) printf 'x' ;;
    *) ok_code "$loc" "$loc" ;;
  esac
}

check_gemini() {
  local fam="$1" loc="$2" page region
  page=$(fetch "$fam" "https://gemini.google.com")
  [ -z "$page" ] && return
  # 页面按出口 IP 写入三位地区码，形如 ,2,1,200,"USA"。功能开关 45631641 在不支持的
  # 地区也是 true（2026-11 实测香港节点误判），所以先按地区码查不支持名单，
  # 拿不到地区码时才退回看开关（新旧两种写法都认）。
  region=$(printf '%s' "$page" | grep -oE ',2,1,200,"[A-Z]{3}"' | head -n 1 | grep -oE '[A-Z]{3}')
  if [ -n "$region" ]; then
    case "$region" in
      CHN | HKG | MAC | RUS | BLR | IRN | PRK | CUB | SYR) printf 'x' ;;
      *) ok_code "" "$loc" ;;
    esac
    return
  fi
  if printf '%s' "$page" | grep -qE '45631641,null,true|45631641\\?":true'; then ok_code "" "$loc"; else printf 'x'; fi
}

check_spotify() {
  local fam="$1" loc="$2" url region
  url=$(final_url "$fam" "https://www.spotify.com/premium/")
  [ -z "$url" ] && return
  case "$url" in
    *select-your-country* | *unavailable*) printf 'x'; return ;;
  esac
  region=$(printf '%s' "$url" | sed -n 's#^https://www\.spotify\.com/\([a-z][a-z]\)\(-[a-z][a-z]*\)\{0,1\}/premium.*#\1#p' | upper)
  ok_code "$region" "$loc"
}

# 一个地址族的全部结果：{"nf":"n:US",...}；该族不通时输出空串。
check_family() {
  local fam="$1" loc out="" key value
  loc=$(trace_loc "$fam")
  [ -z "$loc" ] && return
  for key in nf yt dp pv hb tt gpt cl gm sp; do
    case "$key" in
      nf) value=$(check_netflix "$fam" "$loc") ;;
      yt) value=$(check_youtube "$fam" "$loc") ;;
      dp) value=$(check_disney "$fam" "$loc") ;;
      pv) value=$(check_prime "$fam" "$loc") ;;
      hb) value=$(check_hbomax "$fam" "$loc") ;;
      tt) value=$(check_tiktok "$fam" "$loc") ;;
      gpt) value=$(check_chatgpt "$fam" "$loc") ;;
      cl) value=$(check_claude "$fam" "$loc") ;;
      gm) value=$(check_gemini "$fam" "$loc") ;;
      sp) value=$(check_spotify "$fam" "$loc") ;;
    esac
    [ -n "$value" ] && out="$out${out:+,}\"$key\":\"$value\""
  done
  printf '{%s}' "$out"
}

main() {
  local json v4 v6
  json="\"v\":1,\"t\":$(date +%s)"
  v4=$(check_family 4)
  v6=$(check_family 6)
  [ -n "$v4" ] && json="$json,\"4\":$v4"
  [ -n "$v6" ] && json="$json,\"6\":$v6"
  printf '{%s}\n' "$json"
}

main "$@"
