import { withTimeoutSignal } from "@/utils/abort";
import {
  IP_PROFILE_TTL_MS,
  readCached,
  writeCached,
  type SegmentRiskFlags,
} from "./ipProfileModel";

// C 段画像的风险维度：Tor 出口 / 恶意 / 攻击来源 / 举报，全部是免费整表，
// 浏览器直接从 GitHub raw 拉取（免 key、Access-Control-Allow-Origin: *），不用后端。
// 任一表拉取失败时该维度按“未知”处理（不显示字母、不计入计数），其余维度照常工作。
export type RiskKind = "tor" | "malicious" | "attacker" | "reported";

interface RiskListSource {
  url: string;
  /** 界面上的数据来源说明 */
  label: string;
}

export const RISK_LIST_SOURCES: Record<RiskKind, RiskListSource> = {
  tor: {
    url: "https://raw.githubusercontent.com/firehol/blocklist-ipsets/master/tor_exits.ipset",
    label: "Tor 出口列表",
  },
  malicious: {
    url: "https://raw.githubusercontent.com/firehol/blocklist-ipsets/master/firehol_level1.netset",
    label: "FireHOL Level 1 恶意名单",
  },
  attacker: {
    url: "https://raw.githubusercontent.com/firehol/blocklist-ipsets/master/blocklist_de.ipset",
    label: "Blocklist.de 攻击名单",
  },
  reported: {
    url: "https://raw.githubusercontent.com/firehol/blocklist-ipsets/master/abuseipdb_30d.ipset",
    label: "AbuseIPDB 30 天举报名单",
  },
};

/**
 * 一张风险表解析后的样子：单个 IP 存成 32 位整数进 Set，CIDR 段存 [网络地址, 前缀长度, 掩码]
 * （掩码解析时一次性算好，查询时不再现算）；ranges 是 CIDR 转成的 [start, end] 整数区间，
 * 按 start 排序、重叠/相邻合并后供二分查找用——256 格批量查询时不再对每条 CIDR 线性扫描。
 * cidrs 保留原始解析结果（对外可见字段不变），ranges 只作查询加速，语义与逐条比对完全一致。
 * ranges 可选：手写构造可省略，查询时按 cidrs 重建；两个紧凑解码器
 * 仍用 buildRanges 重建它。
 */
export interface RiskListData {
  ips: Set<number>;
  cidrs: Array<{ network: number; prefix: number; mask: number }>;
  ranges?: Array<{ start: number; end: number }>;
}

export interface RiskLists {
  tor: RiskListData | null;
  malicious: RiskListData | null;
  attacker: RiskListData | null;
  reported: RiskListData | null;
}

/**
 * 读表入参：loadRiskLists 返回的完整 RiskLists（字段可为 null）与按维度缓存的
 * memoryLists（Partial，字段可缺失）都接受；两处调用方只按“有表 / 无表”判真假。
 */
type RiskListsInput = Partial<Record<RiskKind, RiskListData | null>>;

const RISK_KINDS: RiskKind[] = ["tor", "malicious", "attacker", "reported"];
const RISK_LIST_TIMEOUT_MS = 9_000;
const RISK_LIST_CACHE_PREFIX = "komaritheme:risk-list:v1:";
/** 紧凑缓存（v2）：解析后的结构以二进制 base64 存，命中时直接解码成 Set/CIDR，不再逐行解析原文。 */
const RISK_LIST_COMPACT_CACHE_PREFIX = "komaritheme:risk-list:v2:";

function cacheKey(kind: RiskKind) {
  return `${RISK_LIST_CACHE_PREFIX}${kind}`;
}

export function riskListCompactCacheKey(kind: RiskKind) {
  return `${RISK_LIST_COMPACT_CACHE_PREFIX}${kind}`;
}

const IS_WS = (code: number) => code <= 32;

/**
 * 单遍扫描解析 IPv4：不 split、不建子串数组、不走正则，13 万行表解析时省得下来。
 * 行首尾空白跳过；格式不对（段数不足/超长/含非法字符/尾部多余内容）返回 null。
 */
function ipv4ToInt(value: string): number | null {
  return ipv4ToIntRange(value, 0, value.length);
}

/** 在 [start, end) 区间内解析 IPv4，不建子串、不复制，行首尾空白直接跳过下标。 */
function ipv4ToIntRange(text: string, start: number, end: number): number | null {
  let index = start;
  while (index < end && IS_WS(text.charCodeAt(index))) {
    index += 1;
  }
  let result = 0;
  let octet = 0;
  let digits = 0;
  let parts = 0;
  while (index < end) {
    const code = text.charCodeAt(index);
    if (code >= 48 && code <= 57) {
      octet = octet * 10 + (code - 48);
      digits += 1;
      if (digits > 3 || octet > 255) {
        return null;
      }
      index += 1;
      continue;
    }
    if (code === 46) {
      if (digits === 0) {
        return null;
      }
      result = result * 256 + octet;
      parts += 1;
      octet = 0;
      digits = 0;
      index += 1;
      continue;
    }
    break;
  }
  if (parts !== 3 || digits === 0) {
    return null;
  }
  while (index < end && IS_WS(text.charCodeAt(index))) {
    index += 1;
  }
  if (index !== end) {
    return null;
  }
  return result * 256 + octet;
}

/**
 * 在 [start, end) 区间内解析 CIDR 前缀：首尾空白忽略、可选正负号后全是数字才有效，
 * 超范围返回 null。空串返回 null：绝不能按 Number("") === 0 算成 /0，
 * 否则 "1.2.3.0/" 会被解析成全网段 /0、毒化整张风险表；显式 "0" 解析为 0，
 * 但 parseRiskList 丢弃 /0 行（/0 覆盖全网，只能是列表损坏或投毒）。
 */
function parsePrefixRange(text: string, start: number, end: number): number | null {
  let index = start;
  while (index < end && IS_WS(text.charCodeAt(index))) {
    index += 1;
  }
  let tail = end;
  while (tail > index && IS_WS(text.charCodeAt(tail - 1))) {
    tail -= 1;
  }
  if (index === tail) {
    return null;
  }
  let sign = 1;
  const first = text.charCodeAt(index);
  if (first === 43 || first === 45) {
    sign = first === 45 ? -1 : 1;
    index += 1;
  }
  if (index === tail) {
    return null;
  }
  let value = 0;
  while (index < tail) {
    const code = text.charCodeAt(index);
    if (code < 48 || code > 57) {
      return null;
    }
    value = value * 10 + (code - 48);
    if (value > 32) {
      return null;
    }
    index += 1;
  }
  const prefix = sign * value;
  return prefix >= 0 && prefix <= 32 ? prefix : null;
}

/**
 * 解析一张风险表：# 开头是注释、空行跳过；带 / 的是 CIDR（如 1.10.16.0/20），其余是单个 IP。
 * 真正的低分配解析：indexOf 逐行找换行，不 split 建 13 万+元素的字符串数组，
 * 不逐行 trim 复制，行内解析只走下标；格式不对的行直接跳过，不抛错。
 * CIDR 另转成排序合并后的 [start, end] 区间供二分查找。
 */
export function parseRiskList(text: string): RiskListData {
  const ips = new Set<number>();
  const cidrs: Array<{ network: number; prefix: number; mask: number }> = [];
  const length = text.length;
  let pos = 0;
  while (pos < length) {
    let lineEnd = text.indexOf("\n", pos);
    if (lineEnd === -1) {
      lineEnd = length;
    }
    let lineStart = pos;
    while (lineStart < lineEnd && IS_WS(text.charCodeAt(lineStart))) {
      lineStart += 1;
    }
    if (lineStart < lineEnd && text.charCodeAt(lineStart) !== 35) {
      // 行尾空白不参与解析：先收尾，再找 /。
      let lineTail = lineEnd;
      while (lineTail > lineStart && IS_WS(text.charCodeAt(lineTail - 1))) {
        lineTail -= 1;
      }
      const slash = text.indexOf("/", lineStart);
      if (slash === -1 || slash >= lineTail) {
        const ip = ipv4ToIntRange(text, lineStart, lineTail);
        if (ip != null) {
          ips.add(ip);
        }
      } else {
        const network = ipv4ToIntRange(text, lineStart, slash);
        const prefix = parsePrefixRange(text, slash + 1, lineTail);
        // prefix 为 0（/0）按 CIDR 语义覆盖全网，任一表混入一行即让全部 IP 判命中：
        // 这类行只能是列表损坏或投毒，直接丢弃，不进表。
        if (network != null && prefix != null && prefix !== 0) {
          const mask = (0xffffffff << (32 - prefix)) >>> 0;
          cidrs.push({ network: (network & mask) >>> 0, prefix, mask });
        }
      }
    }
    pos = lineEnd + 1;
  }
  return { ips, cidrs, ranges: buildRanges(cidrs) };
}

/** CIDR 转 [start, end] 区间：按 start 排序，重叠或相邻的合并成一条（并集不变，查询结果与逐条比对一致）。
 * /0 条目（prefix === 0 或 mask === 0）覆盖全网，直接丢弃——旧缓存里仍可能有这类条目
 * （紧凑解码器也会调这里），查询层不能只信解析层。 */
function buildRanges(
  cidrs: Array<{ network: number; prefix: number; mask: number }>,
): Array<{ start: number; end: number }> {
  const intervals = cidrs
    .filter(({ prefix, mask }) => prefix !== 0 && mask !== 0)
    .map(({ network, mask }) => ({
    start: network >>> 0,
    end: (network | ~mask) >>> 0,
  }));
  intervals.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    // 相邻也合并（end+1 == 下一条 start 时中间没有空隙，并集不变）；end 最大 2^32-1，+1 不会溢出 JS 安全整数。
    if (last && interval.start <= last.end + 1) {
      if (interval.end > last.end) {
        last.end = interval.end;
      }
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

/** 区间二分查找：取 start <= value 的最后一条区间，看 value 是否落在它的 [start, end] 内。 */
function rangeContains(ranges: Array<{ start: number; end: number }>, value: number): boolean {
  let low = 0;
  let high = ranges.length - 1;
  let candidate = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (ranges[mid].start <= value) {
      candidate = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return candidate >= 0 && value <= ranges[candidate].end;
}

/** 已解析成整数的 IP 是否在某张表里：先查 Set，再对合并区间二分查找（O(log n)，不再线性扫 CIDR）。
 * ranges 缺失时（手写构造）按 cidrs 现场重建。 */
export function riskListContainsValue(data: RiskListData, value: number): boolean {
  if (data.ips.has(value)) {
    return true;
  }
  return rangeContains(data.ranges ?? buildRanges(data.cidrs), value);
}

// ---------------------------------------------------------------- 紧凑缓存

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let index = 0; index < bytes.length; index += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * 紧凑编码：[ip 数量 u32, cidr 数量 u32, ip…u32（升序）, (网络 u32, 前缀 u32)…] 再 base64。
 * 掩码由前缀现算，不存。解码比逐行解析原文便宜得多，缓存命中不再全量重解析。
 */
export function encodeRiskList(data: RiskListData): string {
  const ips = [...data.ips].sort((a, b) => a - b);
  const bytes = new Uint8Array(8 + ips.length * 4 + data.cidrs.length * 8);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, ips.length);
  view.setUint32(4, data.cidrs.length);
  ips.forEach((ip, index) => view.setUint32(8 + index * 4, ip));
  data.cidrs.forEach((cidr, index) => {
    const offset = 8 + ips.length * 4 + index * 8;
    view.setUint32(offset, cidr.network);
    view.setUint32(offset + 4, cidr.prefix);
  });
  return bytesToBase64(bytes);
}

/**
 * 紧凑解码：长度或前缀不合法返回 null（缓存损坏，调用方重新拉取）。
 * 非字符串输入（缓存损坏）直接返回 null，不抛错。
 * ranges 用 buildRanges 从 cidrs 重建，解码出的表可直接进 riskListContainsValue。
 */
export function decodeRiskList(value: unknown): RiskListData | null {
  if (typeof value !== "string") {
    return null;
  }
  const bytes = base64ToBytes(value);
  if (!bytes || bytes.length < 8) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ipCount = view.getUint32(0);
  const cidrCount = view.getUint32(4);
  if (bytes.length !== 8 + ipCount * 4 + cidrCount * 8) {
    return null;
  }
  const ips = new Set<number>();
  for (let index = 0; index < ipCount; index += 1) {
    ips.add(view.getUint32(8 + index * 4));
  }
  const cidrs: RiskListData["cidrs"] = [];
  for (let index = 0; index < cidrCount; index += 1) {
    const offset = 8 + ipCount * 4 + index * 8;
    const network = view.getUint32(offset);
    const prefix = view.getUint32(offset + 4);
    if (prefix > 32) {
      return null;
    }
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    cidrs.push({ network: (network & mask) >>> 0, prefix, mask });
  }
  return { ips, cidrs, ranges: buildRanges(cidrs) };
}

/**
 * 拉一张风险表全文。signal 由外层总超时（含解析）控制，这里不再套一层 fetchWithTimeout；
 * abort 后连 body 读取一起取消。
 */
async function fetchRiskListText(kind: RiskKind, signal?: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch(RISK_LIST_SOURCES[kind].url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { Accept: "text/plain" },
      signal,
    });
    if (!response.ok) {
      return null;
    }
    return await response.text();
  } catch {
    return null;
  }
}

function removeCached(key: string) {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

async function loadOneRiskList(kind: RiskKind, signal?: AbortSignal): Promise<RiskListData | null> {
  // 紧凑缓存命中直接解码成结构，不再逐行解析原文；损坏则删掉重新拉。
  // localStorage 24 小时缓存：解析失败或过期就重新拉；写不进（配额满）也不影响展示。
  // 紧凑格式只留 v2（二进制 base64，键 komaritheme:risk-list:v2:）：
  // v1 的 JSON 紧凑串（{"v":1,...}）与 v2 裸 base64 互不兼容，v1 串若按裸文本逐行解析
  // 会得到空表并以空表写回 v2、四维风险字母全部消失（缓存投毒）。v1 键只读裸文本，
  // 读到 JSON 紧凑串时不解析、直接重新拉取；写回一律走 v2。
  const compact = readCached<string>(riskListCompactCacheKey(kind));
  if (typeof compact === "string") {
    const decoded = decodeRiskList(compact);
    if (decoded) {
      return decoded;
    }
    removeCached(riskListCompactCacheKey(kind));
  }
  // 旧版 v1 原文缓存：解析一次后升级成紧凑格式再写回。
  // v1 键里若是早期版本写入的 JSON 紧凑串（{"v":1,...}）不是裸文本，逐行解析只会得到空表
  // 并写回 v2 投毒：直接跳过、重新拉取。
  const cached = readCached<string>(cacheKey(kind));
  if (typeof cached === "string" && !cached.startsWith('{"v":1')) {
    try {
      const data = parseRiskList(cached);
      try {
        writeCached(riskListCompactCacheKey(kind), encodeRiskList(data));
      } catch {
        // 写缓存失败不影响使用
      }
      return data;
    } catch {
      // 缓存损坏：往下重新拉
    }
  }
  // 9 秒总超时覆盖整个加载过程（fetch + body 传输 + 解析）：超时后 abort，
  // 进行中的 response.text() 会随之拒绝，不会只包响应头、让慢体传输无限拖下去。
  // 中途 abort（卸载/换段）不写缓存、不写内存，调用方重试时重新拉。
  try {
    return await withTimeoutSignal(async (totalSignal) => {
      const text = await fetchRiskListText(kind, totalSignal);
      if (text == null) {
        return null;
      }
      if (totalSignal.aborted) {
        return null;
      }
      const data = parseRiskList(text);
      if (totalSignal.aborted) {
        return null;
      }
      try {
        writeCached(riskListCompactCacheKey(kind), encodeRiskList(data));
      } catch {
        // 写缓存失败不影响使用
      }
      return data;
    }, RISK_LIST_TIMEOUT_MS, signal);
  } catch {
    return null;
  }
}

// 内存里也留一份：同一页内多次打开画像不再重复读缓存、拉网络。
// 按维度分别记：成功的维度进内存缓存 24 小时，失败的维度不进，
// 下次打开只重拉失败的维度，不用等 24 小时或刷新页面。
let memoryLists: Partial<Record<RiskKind, RiskListData>> = {};
let memoryFetchedAt: Partial<Record<RiskKind, number>> = {};
const inflight = new Map<RiskKind, Promise<RiskListData | null>>();

type RiskListProgress = (kind: RiskKind, data: RiskListData | null) => void;

/**
 * 四张表各自独立加载、每完成一张就调一次 onProgress（逐维度渐进呈现，不等最慢的表）。
 * 同一页内成功的维度 24 小时只拉一次，失败的维度不进内存缓存，下次调用只重拉失败的维度。
 * 卸载/换段 abort 后，在途的下载与解析取消，不写入共享内存缓存与 localStorage。
 */
export async function loadRiskLists(signal?: AbortSignal, onProgress?: RiskListProgress): Promise<RiskLists> {
  const now = Date.now();
  const settled = await Promise.all(
    RISK_KINDS.map(async (kind) => {
      const cached = memoryLists[kind];
      if (cached && now - (memoryFetchedAt[kind] ?? 0) < IP_PROFILE_TTL_MS) {
        onProgress?.(kind, cached);
        return [kind, cached] as const;
      }
      let task = inflight.get(kind);
      if (!task) {
        task = loadOneRiskList(kind, signal).then((data) => {
          if (data != null && !signal?.aborted) {
            memoryLists[kind] = data;
            memoryFetchedAt[kind] = Date.now();
          }
          return data;
        });
        inflight.set(kind, task);
        const cleanup = () => {
          if (inflight.get(kind) === task) {
            inflight.delete(kind);
          }
        };
        void task.then(cleanup, cleanup);
      }
      const data = await task;
      if (!signal?.aborted) {
        onProgress?.(kind, data);
      }
      return [kind, data] as const;
    }),
  );
  const lists: RiskLists = { tor: null, malicious: null, attacker: null, reported: null };
  for (const [kind, data] of settled) {
    lists[kind] = data;
  }
  return lists;
}

/** 四个维度各拉到没有：true 表示该维度的表已就绪，false 表示未知（不显示字母、不计入计数）。 */
export function riskListsAvailable(lists: RiskLists | null): Record<RiskKind, boolean> {
  return {
    tor: lists?.tor != null,
    malicious: lists?.malicious != null,
    attacker: lists?.attacker != null,
    reported: lists?.reported != null,
  };
}

/**
 * 批量查一段：一次返回每个 IP 四个维度的命中情况；lists 不传时读内存缓存。
 * 每个 IP 只解析一次整数（ipv4ToInt），四张表共用该值，不再每表重复解析 4 次。
 */
export function lookupSegmentRisks(ips: readonly string[], lists: RiskListsInput | null = memoryLists): SegmentRiskFlags[] {
  return ips.map((ip) => {
    const value = ipv4ToInt(ip);
    if (value == null) {
      return { tor: false, malicious: false, attacker: false, reported: false };
    }
    return {
      tor: lists?.tor ? riskListContainsValue(lists.tor, value) : false,
      malicious: lists?.malicious ? riskListContainsValue(lists.malicious, value) : false,
      attacker: lists?.attacker ? riskListContainsValue(lists.attacker, value) : false,
      reported: lists?.reported ? riskListContainsValue(lists.reported, value) : false,
    };
  });
}

/** 仅供测试：清掉内存缓存与进行中的请求，让下一次 loadRiskLists 重新拉取。 */
export function resetRiskListsCache() {
  memoryLists = {};
  memoryFetchedAt = {};
  inflight.clear();
}
