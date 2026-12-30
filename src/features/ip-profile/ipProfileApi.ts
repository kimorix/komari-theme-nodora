import { fetchWithTimeout } from "@/utils/abort";
import { assembleProfile, type IpProfile } from "./ipProfileModel";
import { cleanIp, ipFamily, ptrQueryName, segmentOf } from "./ipAddress";
import {
  parseAnnouncedPrefixCount,
  parseDohPtrResult,
  parseIpapi,
  parseIpinfo,
  parseIpwhois,
  parseRipeMaxmind,
  parseRipePrefixOverview,
  parseRipeRirCountry,
} from "./ipProfileSources";
import { isReservedHost, segmentHosts, type SegmentProfile } from "./ipProfileSegment";
import { mapLimit } from "@/utils/mapLimit";

// 只用免 key、支持 https + CORS 的公开接口（2026-11-05 实测 Access-Control-Allow-Origin 均可用）。
// 请求不带 cookie、不带 Referer，避免把面板地址泄露给第三方；单源失败只少几个字段。
const SOURCE_TIMEOUT_MS = 9_000;
// 429 退避上限：免费档 Retry-After 常给 60 秒，单源等满会拖垮整份画像
// （7 源并行，一源慢则整体慢）；等最多 5 秒仍 429 就认栽、该源记失败。
const RETRY_AFTER_MAX_MS = 5_000;
const RETRY_AFTER_DEFAULT_MS = 1_000;

/** Retry-After 响应头（秒数或 HTTP 日期）换算成等待毫秒数，无头/非法时默认 1 秒。 */
function retryAfterMs(response: Response): number {
  const raw = response.headers.get("retry-after");
  if (raw != null) {
    const seconds = Number(raw.trim());
    if (Number.isFinite(seconds)) {
      return Math.min(RETRY_AFTER_MAX_MS, Math.max(0, seconds * 1000));
    }
    const dateMs = Date.parse(raw.trim());
    if (Number.isFinite(dateMs)) {
      return Math.min(RETRY_AFTER_MAX_MS, Math.max(0, dateMs - Date.now()));
    }
  }
  return RETRY_AFTER_DEFAULT_MS;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const RIPE = "https://stat.ripe.net/data";
const RIPE_APP = "sourceapp=komari-theme-nodora";

async function getJson(
  url: string,
  signal?: AbortSignal,
  accept = "application/json",
  cache: RequestCache = "default",
): Promise<unknown> {
  const fetchOnce = () =>
    fetchWithTimeout(
      url,
      {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { Accept: accept },
        cache,
      },
      SOURCE_TIMEOUT_MS,
      async (response) => ({
        response,
        payload: response.ok ? ((await response.json()) as unknown) : null,
      }),
      signal,
    );
  let result = await fetchOnce();
  if (result.response.status === 429) {
    // 免费档限流：按 Retry-After 退避后最多重试一次；反复打开撞限流时
    // 至少不以全速连撞两次。重试后仍 429 即判该源失败，不再等。
    await sleep(retryAfterMs(result.response), signal);
    result = await fetchOnce();
  }
  if (!result.response.ok) {
    throw new Error(`${result.response.status}`);
  }
  return result.payload;
}

async function settle<T>(task: Promise<unknown>, parse: (payload: unknown) => T | null): Promise<T | null> {
  try {
    return parse(await task);
  } catch {
    return null;
  }
}

/**
 * fresh=true（用户点“重新检测”）时绕过浏览器 HTTP 缓存：DoH 的 JSON 应答带 Cache-Control
 * max-age=TTL（PTR 常见 3600s），默认缓存模式下一小时内重扫拿到的全是浏览器本地的旧应答，
 * 界面当然“没变化”——这是早先“重新检测像没用”的根因之一。
 */
export async function lookupPtr(
  ip: string,
  signal?: AbortSignal,
  fresh = false,
): Promise<{ ok: boolean; ptr: string | null }> {
  const name = ptrQueryName(ip);
  if (!name) {
    return { ok: false, ptr: null };
  }
  try {
    const payload = await getJson(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=PTR`,
      signal,
      "application/dns-json",
      fresh ? "no-cache" : "default",
    );
    // 只有 NOERROR / NXDOMAIN 算“查到了结论”；SERVFAIL / REFUSED 等非 0 状态是查询失败，
    // parseDohPtrResult 返回 ok:false，格子显示失败态（!），缓存里编成 0 而不是干净格的 null。
    return parseDohPtrResult(payload);
  } catch {
    return { ok: false, ptr: null };
  }
}

export async function fetchIpProfile(rawIp: string, signal?: AbortSignal): Promise<IpProfile> {
  const ip = cleanIp(rawIp);
  if (!ipFamily(ip)) {
    throw new Error("无效的 IP 地址");
  }
  const encoded = encodeURIComponent(ip);
  const [ripe, rirCountry, maxmind, ipinfo, ipwhois, ipapi, ptr] = await Promise.all([
    settle(getJson(`${RIPE}/prefix-overview/data.json?resource=${encoded}&${RIPE_APP}`, signal), parseRipePrefixOverview),
    settle(getJson(`${RIPE}/rir-stats-country/data.json?resource=${encoded}&${RIPE_APP}`, signal), (payload) => ({
      code: parseRipeRirCountry(payload),
    })),
    settle(getJson(`${RIPE}/maxmind-geo-lite/data.json?resource=${encoded}&${RIPE_APP}`, signal), parseRipeMaxmind),
    settle(getJson(`https://ipinfo.io/${encoded}/json`, signal), parseIpinfo),
    settle(getJson(`https://ipwho.is/${encoded}`, signal), parseIpwhois),
    settle(getJson(`https://ipapi.co/${encoded}/json/`, signal), parseIpapi),
    lookupPtr(ip, signal),
  ]);
  if (signal?.aborted) {
    throw new DOMException("aborted", "AbortError");
  }
  return assembleProfile({
    ip,
    fetchedAt: Date.now(),
    ripe,
    rirCountry: rirCountry?.code ?? null,
    maxmind,
    ipinfo,
    ipwhois,
    ipapi,
    ptr: ptr.ptr,
    ok: {
      ripe: ripe != null,
      rir: rirCountry != null,
      maxmind: maxmind != null,
      ipinfo: ipinfo != null,
      ipwhois: ipwhois != null,
      ipapi: ipapi != null,
      ptr: ptr.ok,
    },
  });
}

/** 前缀段摘要：该 ASN 宣告的 IPv4/IPv6 前缀数量（整段 PTR 网格见 scanSegmentGrid）。 */
export async function fetchSegmentProfile(
  rawIp: string,
  asn: number | null,
  signal?: AbortSignal,
): Promise<SegmentProfile> {
  const ip = cleanIp(rawIp);
  const asnPrefixes = asn
    ? await settle(
        getJson(`${RIPE}/announced-prefixes/data.json?resource=AS${asn}&min_peers_seeing=10&${RIPE_APP}`, signal),
        parseAnnouncedPrefixCount,
      )
    : null;
  if (signal?.aborted) {
    throw new DOMException("aborted", "AbortError");
  }
  return {
    segment: segmentOf(ip) ?? ip,
    fetchedAt: Date.now(),
    samples: [],
    asnPrefixes,
  };
}

// 整段反查的并发上限：Cloudflare DoH 对单个浏览器很宽松，但 8 路足够快（约 2~4 秒）又不至于像扫段。
const SEGMENT_GRID_CONCURRENCY = 8;
// 整段扫描的总预算：254 个 DoH 请求并发 8、单源超时 9s，最坏约 285 秒才跑完；
// 60 秒一到即停、提交已扫部分展示，不再无限跑。超时不算失败，只是不再等剩下的格子。
const SEGMENT_GRID_TOTAL_TIMEOUT_MS = 60_000;

/** 整段扫描的选项：onlyHosts 只扫这些主机位（缓存补扫失败格用），totalTimeoutMs 总超时。 */
interface ScanSegmentGridOptions {
  /** 只扫这些主机位（缓存补扫失败格用）；不传则全段 254 个可用地址。 */
  onlyHosts?: readonly number[];
  totalTimeoutMs?: number;
  /** 用户主动重扫：绕过浏览器 HTTP 缓存（见 lookupPtr）。 */
  fresh?: boolean;
  /** 本轮要扫的格子数，扫描开始前回调一次，界面据此画 x/256 进度。 */
  onStart?: (targets: number) => void;
}

/**
 * C 段画像：对 /24 内 254 个可用地址逐个 DoH 反查 PTR（.0/.255 跳过），每返回一格就回调一次，
 * 界面据此逐格着色。从本机地址附近往外查，最先亮起的是用户最关心的那一片。
 * 总超时后返回 { timedOut: true }：调用方展示已扫部分，但不要把没扫完的写入缓存
 * （没扫完不是“查完且失败不多”，下次打开应重扫而不是直接读半份缓存）。
 * onlyHosts（只补扫指定主机位）与总超时合在同一个 options 里。
 */
export async function scanSegmentGrid(
  rawIp: string,
  onResult: (host: number, result: { ok: boolean; ptr: string | null }) => void,
  signal?: AbortSignal,
  options?: ScanSegmentGridOptions,
): Promise<{ timedOut: boolean }> {
  const ip = cleanIp(rawIp);
  const self = Number(ip.split(".")[3] ?? 0);
  const { onlyHosts } = options ?? {};
  const targets = segmentHosts(ip)
    .filter(({ host }) => !isReservedHost(host) && (!onlyHosts || onlyHosts.includes(host)))
    .sort((a, b) => Math.abs(a.host - self) - Math.abs(b.host - self) || a.host - b.host);
  options?.onStart?.(targets.length);
  const controller = new AbortController();
  if (signal?.aborted) {
    controller.abort();
  }
  const onUpstreamAbort = () => controller.abort();
  signal?.addEventListener("abort", onUpstreamAbort, { once: true });
  const timeoutMs = options?.totalTimeoutMs ?? SEGMENT_GRID_TOTAL_TIMEOUT_MS;
  let timedOut = false;
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;
  try {
    // mapLimit 传合并后的 controller signal：总超时 abort 后 worker 直接退出，
    // 不再逐个取剩余项空转（上游 signal 与总超时控制器合成一个）。
    await mapLimit(
      targets,
      SEGMENT_GRID_CONCURRENCY,
      async ({ ip: target, host }) => {
        if (controller.signal.aborted) {
          return;
        }
        const result = await lookupPtr(target, controller.signal, options?.fresh === true);
        if (!controller.signal.aborted) {
          onResult(host, result);
        }
      },
      controller.signal,
    );
    return { timedOut };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    signal?.removeEventListener("abort", onUpstreamAbort);
  }
}
