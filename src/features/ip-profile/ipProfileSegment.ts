// C 段画像（/24 全段 PTR 网格）：画像、格子分类、字母、风险、前缀位置与网格缓存编解码。
// 从 utils/ipProfile.ts 纯移动抽出（step4-new-r2-w4），不改任何逻辑；
// 只依赖 ./ipAddress（叶模块），不依赖 ipProfile.ts，故无循环引用。

import { cleanIp, ipFamily, normalizeIpForKey, segmentOf } from "./ipAddress";

interface PtrSample {
  ip: string;
  host: number;
  ptr: string | null;
  ok: boolean;
}

export interface SegmentProfile {
  segment: string;
  fetchedAt: number;
  samples: PtrSample[];
  asnPrefixes: { v4: number; v6: number } | null;
}

// ---------------------------------------------------------------- 去标识化哈希（与 segmentCacheKey 同文件，避免循环引用）

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const SHA256_H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * 同步 SHA-256（十六进制小写）。浏览器没有同步的 SHA-256（crypto.subtle 是异步），
 * 缓存键在渲染/初始化等同步路径里算，await 不进来，所以这里用纯 JS 实现；向量见单测。
 */
export function sha256Hex(input: string): string {
  const data = new TextEncoder().encode(input);
  const paddedLen = (((data.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(data.length / 0x20000000));
  view.setUint32(paddedLen - 4, (data.length << 3) >>> 0);
  const h = [...SHA256_H0];
  const w = new Array<number>(64);
  for (let block = 0; block < paddedLen; block += 64) {
    for (let t = 0; t < 16; t += 1) {
      w[t] = view.getUint32(block + t * 4);
    }
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr32(w[t - 15], 7) ^ rotr32(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr32(w[t - 2], 17) ^ rotr32(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + SHA256_K[t] + w[t]) | 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
    h[5] = (h[5] + f) | 0;
    h[6] = (h[6] + g) | 0;
    h[7] = (h[7] + hh) | 0;
  }
  return h.map((value) => (value >>> 0).toString(16).padStart(8, "0")).join("");
}

/**
 * 缓存键哈希：SHA-256 前 16 位十六进制（64 bit）。localStorage 的键与值里不再出现
 * 节点真实 IP 明文；同一 IP 每次算出同一键，旧明文键读不到就重查一次（可接受）。
 * 注意这只是去标识化，不是密钥：IPv4 只有 2^32 个，64 bit 哈希防不了针对性穷举，
 * 防的是同源脚本随手枚举舰队 IP，不防有准备的攻击者。
 * 哈希前先归一化：IPv6 的大小写/压缩写法拼出同一键；IPv4 与网段串归一化后不变。
 */
export function hashForCacheKey(value: string): string {
  return sha256Hex(normalizeIpForKey(value)).slice(0, 16);
}

export const IP_SEGMENT_CACHE_PREFIX = "komaritheme:ip-segment:v1:";

export function segmentCacheKey(ip: string, asn?: number | null) {
  const base = `${IP_SEGMENT_CACHE_PREFIX}${hashForCacheKey(segmentOf(ip) ?? cleanIp(ip))}`;
  // 前缀段缓存键带上 ASN：同一 /24 重宣告到别的 ASN 后不再命中旧缓存。
  return asn ? `${base}:as${asn}` : base;
}

// ---------------------------------------------------------------- C 段画像（/24 全段 PTR 网格）

/** 网格里每格的分类：自定义 PTR / 通用模板 PTR / 无 PTR / 网络与广播地址 / 查询失败 / 尚未返回。 */
export type SegmentCellKind = "custom" | "generic" | "none" | "reserved" | "unknown" | "pending";

/** a.b.c.0 ~ a.b.c.255 的 256 个地址；非 IPv4 返回空数组。 */
export function segmentHosts(value: string): Array<{ ip: string; host: number }> {
  const address = cleanIp(value);
  if (ipFamily(address) !== 4) {
    return [];
  }
  const base = address.split(".").slice(0, 3).join(".");
  return Array.from({ length: 256 }, (_, host) => ({ ip: `${base}.${host}`, host }));
}

/** .0 网络地址与 .255 广播地址不反查，直接灰显。 */
export function isReservedHost(host: number) {
  return host === 0 || host === 255;
}

const BUSINESS_PTR_PREFIXES = new Set([
  "mail", "mx", "web", "smtp", "ftp", "ns", "dns", "vpn", "api", "cdn", "www", "pop", "imap",
]);
// 机房/运营商批量生成反解时常见的词：命中即视为模板 PTR。按“整段词”匹配（去掉数字后比较），
// 避免把 mail.hostinger.com 这类业务名里的子串误判。
const GENERIC_PTR_WORDS = new Set([
  "static", "dynamic", "dyn", "dhcp", "pool", "host", "hosted", "vps", "vm", "ip", "ips", "client", "clients",
  "customer", "cust", "rev", "reverse", "ptr", "unassigned", "unused", "broadband", "dsl", "adsl", "vdsl", "cable",
  "ftth", "fiber", "dedicated", "colo", "ppp", "pppoe", "dialup", "subscriber", "hsd", "addr", "arpa", "your-server",
  "residential", "cgnat", "in-addr",
]);

/**
 * PTR 分类（带记忆化）：C 段扫描每帧重算 256 格分类，同一 PTR 字符串反复出现
 * （模板 PTR 大量重复），缓存后重复帧只查表不走正则与 split。条目有上限，满了整表清掉重建。
 */
const CLASSIFY_CACHE = new Map<string, "custom" | "generic">();
const CLASSIFY_CACHE_LIMIT = 4096;

export function classifyPtr(ptr: string, ip: string): "custom" | "generic" {
  const key = `${ip}\n${ptr}`;
  const hit = CLASSIFY_CACHE.get(key);
  if (hit) {
    return hit;
  }
  const kind = classifyPtrUncached(ptr, ip);
  if (CLASSIFY_CACHE.size >= CLASSIFY_CACHE_LIMIT) {
    CLASSIFY_CACHE.clear();
  }
  CLASSIFY_CACHE.set(key, kind);
  return kind;
}

function classifyPtrUncached(ptr: string, ip: string): "custom" | "generic" {
  const name = ptr.toLowerCase().replace(/\.$/, "");
  const octets = cleanIp(ip).split(".");
  if (octets.length !== 4) {
    return "custom";
  }
  const host = octets[3];
  const runs: string[] = name.match(/\d+/g) ?? [];
  const hits = octets.filter((octet) => runs.includes(octet));
  if (runs.includes(host) && hits.length >= 2) {
    return "generic";
  }
  const hex = octets.map((octet) => Number(octet).toString(16).padStart(2, "0")).join("");
  if (name.includes(hex)) {
    return "generic";
  }
  const labels = name.split(".");
  const first = labels[0] ?? "";
  const firstDigits: string[] = first.match(/\d+/g) ?? [];
  // 首段是业务服务名 + 主机号（mail37、mx12、web5）时不算模板：字母部分在业务名前缀表里
  // 就跳过这条 generic 规则，留给后面的词匹配/默认 custom；纯模板形如 abc37 仍走这条。
  const firstAlpha = /^[a-z]+/.exec(first)?.[0] ?? "";
  if (
    firstDigits.length === 1 &&
    firstDigits[0] === host &&
    /^[a-z]{0,6}[-_]?\d+$/.test(first) &&
    !BUSINESS_PTR_PREFIXES.has(firstAlpha)
  )
    {
    return "generic";
  }
  if (name.includes("your-server")) {
    return "generic";
  }
  for (const label of labels.slice(0, Math.max(1, labels.length - 2))) {
    for (const word of label.split(/[-_]/)) {
      const bare = word.replace(/\d+/g, "");
      if (bare && GENERIC_PTR_WORDS.has(bare)) {
        return "generic";
      }
    }
  }
  return "custom";
}

/** 一格的最终分类：保留地址优先；undefined 表示还没返回。 */
export function segmentCellKind(
  host: number,
  ip: string,
  result: { ok: boolean; ptr: string | null } | undefined,
): SegmentCellKind {
  if (isReservedHost(host)) {
    return "reserved";
  }
  if (!result) {
    return "pending";
  }
  if (!result.ok) {
    return "unknown";
  }
  if (!result.ptr) {
    return "none";
  }
  return classifyPtr(result.ptr, ip);
}

export function countSegmentKinds(kinds: SegmentCellKind[]): Record<SegmentCellKind, number> {
  const counts: Record<SegmentCellKind, number> = { custom: 0, generic: 0, none: 0, reserved: 0, unknown: 0, pending: 0 };
  for (const kind of kinds) {
    counts[kind] += 1;
  }
  return counts;
}

/** 格子里印的字母：p 有 PTR / T Tor 出口 / B 恶意 / A 攻击来源 / R 举报 / × 保留 / ! 查询失败。
 * “□”不是格子印的字母，是图例里的空白干净格（无 PTR 且无风险，格子里不印东西）。 */
export type SegmentCellLetter = "p" | "T" | "B" | "A" | "R" | "×" | "!" | "□";

export const SEGMENT_LETTER_LABELS: Record<SegmentCellLetter, string> = {
  p: "有 PTR",
  T: "Tor 出口",
  B: "恶意",
  A: "攻击来源",
  R: "举报",
  "×": "网络 / 广播",
  "!": "查询失败",
  "□": "干净（无 PTR）",
};

/** 一个 IP 在四个风险维度上的命中情况：false 也可能是该表还没拉到（按“未知”处理，不显示字母）。 */
export interface SegmentRiskFlags {
  tor: boolean;
  malicious: boolean;
  attacker: boolean;
  reported: boolean;
}

/**
 * 一格显示的字母：风险按 B>A>T>R>p 只取最高优先级；
 * 无 PTR 又无风险返回 null（绿色底空白）；还没返回也是 null（灰色脉冲）。
 */
export function segmentCellLetter(
  kind: SegmentCellKind,
  risks: SegmentRiskFlags | null,
): SegmentCellLetter | null {
  if (kind === "reserved") {
    return "×";
  }
  if (kind === "pending") {
    return null;
  }
  if (kind === "unknown") {
    return "!";
  }
  if (risks?.malicious) {
    return "B";
  }
  if (risks?.attacker) {
    return "A";
  }
  if (risks?.tor) {
    return "T";
  }
  if (risks?.reported) {
    return "R";
  }
  if (kind === "custom" || kind === "generic") {
    return "p";
  }
  return null;
}

export function countSegmentLetters(
  letters: Array<SegmentCellLetter | null>,
  kinds?: SegmentCellKind[],
): Record<SegmentCellLetter, number> {
  const counts: Record<SegmentCellLetter, number> = { p: 0, T: 0, B: 0, A: 0, R: 0, "×": 0, "!": 0, "□": 0 };
  letters.forEach((letter, index) => {
    if (letter) {
      counts[letter] += 1;
    } else if (kinds?.[index] === "none") {
      counts["□"] += 1;
    }
  });
  return counts;
}

function ipv4ToInt(value: string): number {
  return value.split(".").reduce((acc, octet) => acc * 256 + Number(octet), 0);
}

/**
 * 本 /24 在宣告前缀里的位置，用来画前缀条带。前缀不是 IPv4、比 /24 更细或不覆盖该地址时返回 null。
 * index 从 0 开始，total 为前缀包含的 /24 个数。
 */
export function segmentPositionInPrefix(prefix: string | null | undefined, ip: string): { index: number; total: number } | null {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(String(prefix ?? "").trim());
  const address = cleanIp(ip);
  if (!match || ipFamily(address) !== 4 || ipFamily(match[1]) !== 4) {
    return null;
  }
  const length = Number(match[2]);
  if (length > 24 || length < 8) {
    return null;
  }
  const size = 2 ** (32 - length);
  const start = Math.floor(ipv4ToInt(match[1]) / size) * size;
  const target = ipv4ToInt(address);
  if (target < start || target >= start + size) {
    return null;
  }
  return { index: Math.floor((target - start) / 256), total: size / 256 };
}

export const IP_SEGMENT_GRID_CACHE_PREFIX = "komaritheme:ip-segment-grid:v1:";

export function segmentGridCacheKey(ip: string) {
  return `${IP_SEGMENT_GRID_CACHE_PREFIX}${hashForCacheKey(segmentOf(ip) ?? cleanIp(ip))}`;
}

/** 网格缓存：cells 只存成功格的 PTR（字符串 / null 无记录），failed 列出失败主机位。
 * 失败格不冻结成“查询失败”：下次打开只补扫 failed 里的格子，成功格直接显示。 */
interface SegmentGridCache {
  cells: Array<string | null>;
  failed: number[];
}

export function encodeSegmentGrid(results: Array<{ ok: boolean; ptr: string | null } | undefined>): SegmentGridCache {
  const cells: Array<string | null> = [];
  const failed: number[] = [];
  for (let host = 0; host < 256; host += 1) {
    const result = results[host];
    if (isReservedHost(host)) {
      cells.push(null);
      continue;
    }
    if (!result || !result.ok) {
      cells.push(null);
      failed.push(host);
      continue;
    }
    cells.push(result.ptr);
  }
  return { cells, failed };
}

function decodeGridCells(cells: unknown, failed: ReadonlySet<number>): Array<{ ok: boolean; ptr: string | null } | undefined> | null {
  if (!Array.isArray(cells) || cells.length !== 256) {
    return null;
  }
  const out: Array<{ ok: boolean; ptr: string | null } | undefined> = [];
  for (let host = 0; host < 256; host += 1) {
    const item: unknown = cells[host];
    // 元素只允许字符串（PTR）或 null（无记录）：数字、布尔、对象等非法类型说明缓存已损坏，
    // 整个缓存判无效（返回 null 触发重扫），不要静默当成“无 PTR”。
    if (item !== null && typeof item !== "string") {
      return null;
    }
    // 失败格解码成 undefined（未查询），调用方补扫，不冻结成“!”。保留格的 cells 是 null
    // 且不在 failed 里，解成 { ok: true, ptr: null }，segmentCellKind 仍按 host 判保留。
    out.push(failed.has(host) ? undefined : { ok: true, ptr: item });
  }
  return out;
}

export function decodeSegmentGrid(cache: unknown): Array<{ ok: boolean; ptr: string | null } | undefined> | null {
  if (Array.isArray(cache)) {
    // 旧格式数组（v1：PTR 字符串 / null / 0 查询失败）：逐项校验类型，非法元素整个缓存判无效；
    // 0 是失败格，解码成 undefined 待补扫。
    if (cache.length !== 256) {
      return null;
    }
    const failed = new Set<number>();
    const cells: Array<string | null> = [];
    for (let host = 0; host < 256; host += 1) {
      const item: unknown = cache[host];
      if (item === 0) {
        failed.add(host);
        cells.push(null);
        continue;
      }
      if (item !== null && typeof item !== "string") {
        return null;
      }
      cells.push(item);
    }
    return decodeGridCells(cells, failed);
  }
  const record = cache && typeof cache === "object" ? (cache as Record<string, unknown>) : null;
  if (!record || !Array.isArray(record.cells) || !Array.isArray(record.failed)) {
    return null;
  }
  const failed = new Set<number>();
  for (const host of record.failed as unknown[]) {
    if (typeof host !== "number" || !Number.isInteger(host) || host < 0 || host > 255) {
      return null;
    }
    failed.add(host);
  }
  return decodeGridCells(record.cells, failed);
}


/** 重扫前后有变化的格子数（“已更新 · N 格有变化”）：PTR 结论或查询成败不同都算一格变化；
 * 之前没有结果的格子（首次扫到）不算“变化”，否则首扫会报 254 格变化。 */
export function countSegmentChanges(
  before: ReadonlyArray<{ ok: boolean; ptr: string | null } | undefined> | null,
  after: ReadonlyArray<{ ok: boolean; ptr: string | null } | undefined>,
): number {
  if (!before) {
    return 0;
  }
  let changed = 0;
  for (let host = 0; host < 256; host += 1) {
    const prev = before[host];
    const next = after[host];
    if (!prev || !next) {
      continue;
    }
    if (prev.ok !== next.ok || (prev.ptr ?? null) !== (next.ptr ?? null)) {
      changed += 1;
    }
  }
  return changed;
}

/** 扫描进度按“格子”算（共 256 格）：保留格与本轮不用扫的格子一开始就算已知，只有本轮要扫的格子逐个累加。 */
export function segmentScanProgress(targets: number, scanned: number): { done: number; total: number } {
  const total = 256;
  const safeTargets = Math.min(Math.max(targets, 0), total);
  const safeScanned = Math.min(Math.max(scanned, 0), safeTargets);
  return { done: total - safeTargets + safeScanned, total };
}

/** 详情浮层顶部的状态胶囊：任何格子都能点开（含空白干净格、保留格），状态一眼可读。 */
export type SegmentCellStatusTone = "clean" | "ptr" | "risk" | "muted";

export function segmentCellStatus(
  kind: SegmentCellKind,
  letter: SegmentCellLetter | null,
): { label: string; tone: SegmentCellStatusTone } {
  if (kind === "reserved") {
    return { label: "保留地址", tone: "muted" };
  }
  if (kind === "pending") {
    return { label: "反查中", tone: "muted" };
  }
  if (kind === "unknown") {
    return { label: "反查失败", tone: "muted" };
  }
  if (letter && letter !== "p" && letter !== "□") {
    return { label: SEGMENT_LETTER_LABELS[letter], tone: "risk" };
  }
  if (kind === "none") {
    return { label: "干净 · 无 PTR", tone: "clean" };
  }
  return { label: "有 PTR", tone: "ptr" };
}
