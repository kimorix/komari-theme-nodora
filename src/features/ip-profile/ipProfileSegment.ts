// C 段画像（/24 全段 PTR 网格）的分类与统计：格子种类、字母、风险、前缀位置、扫描进度与播报文案。

import { sha256Hex } from "@/utils/sha256";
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

/** 网格里每格的分类：自定义 PTR / 通用模板 PTR / 无 PTR / 网络与广播地址 / 查询失败 / 尚未返回。 */
export type SegmentCellKind = "custom" | "generic" | "none" | "reserved" | "unknown" | "pending";

/** 一次反查的结论：ok 为 false 是查询失败，ptr 为 null 是确实没有记录。 */
export interface PtrResult {
  ok: boolean;
  ptr: string | null;
}

/** 整段 256 格的反查结果；undefined 表示还没查到。 */
export type SegmentGridResults = ReadonlyArray<PtrResult | undefined>;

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

/** 反解里带着自己的 IP（逐段或整段十六进制）：批量生成的模板。 */
function embedsAddress(name: string, octets: string[]) {
  const runs: string[] = name.match(/\d+/g) ?? [];
  const hits = octets.filter((octet) => runs.includes(octet));
  const hex = octets.map((octet) => Number(octet).toString(16).padStart(2, "0")).join("");
  return (runs.includes(octets[3]) && hits.length >= 2) || name.includes(hex);
}

/**
 * 首段形如 abc37、编号正好是本机主机号：模板。
 * 字母部分是业务服务名（mail37、mx12、web5）时不算，留给后面的词匹配。
 */
function isNumberedTemplate(firstLabel: string, host: string) {
  const match = /^([a-z]{0,6})[-_]?(\d+)$/.exec(firstLabel);
  return match != null && match[2] === host && !BUSINESS_PTR_PREFIXES.has(match[1]);
}

/** 除注册域名外的各段里，有没有机房批量反解的常见词。 */
function hasGenericWord(labels: string[]) {
  return labels
    .slice(0, Math.max(1, labels.length - 2))
    .flatMap((label) => label.split(/[-_]/))
    .some((word) => GENERIC_PTR_WORDS.has(word.replace(/\d+/g, "")));
}

function classifyPtrUncached(ptr: string, ip: string): "custom" | "generic" {
  const name = ptr.toLowerCase().replace(/\.$/, "");
  const octets = cleanIp(ip).split(".");
  if (octets.length !== 4) {
    return "custom";
  }
  const labels = name.split(".");
  const isTemplate =
    embedsAddress(name, octets) ||
    isNumberedTemplate(labels[0], octets[3]) ||
    name.includes("your-server") ||
    hasGenericWord(labels);
  return isTemplate ? "generic" : "custom";
}

/** 一格的最终分类：保留地址优先；undefined 表示还没返回。 */
export function segmentCellKind(
  host: number,
  ip: string,
  result: PtrResult | undefined,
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

/** 风险字母，按优先级从高到低。 */
const RISK_LETTERS: ReadonlyArray<readonly [keyof SegmentRiskFlags, SegmentCellLetter]> = [
  ["malicious", "B"],
  ["attacker", "A"],
  ["tor", "T"],
  ["reported", "R"],
];

/**
 * 一格显示的字母：风险按 B>A>T>R>p 只取最高优先级；
 * 无 PTR 又无风险返回 null（绿色底空白）；还没返回也是 null（灰色脉冲）。
 */
export function segmentCellLetter(
  kind: SegmentCellKind,
  risks: SegmentRiskFlags | null,
): SegmentCellLetter | null {
  if (kind === "pending") {
    return null;
  }
  if (kind === "reserved" || kind === "unknown") {
    return kind === "reserved" ? "×" : "!";
  }
  const risk = RISK_LETTERS.find(([key]) => risks?.[key]);
  if (risk) {
    return risk[1];
  }
  return kind === "none" ? null : "p";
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

/** 重扫前后有变化的格子数（“已更新 · N 格有变化”）：PTR 结论或查询成败不同都算一格变化；
 * 之前没有结果的格子（首次扫到）不算“变化”，否则首扫会报 254 格变化。 */
export function countSegmentChanges(
  before: SegmentGridResults | null,
  after: SegmentGridResults,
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

export function buildSegmentDoneAnnouncement(unknownCount: number): string {
  return `扫描完成，254 个地址已反查${unknownCount > 0 ? `，其中 ${unknownCount} 个查询失败` : ""}`;
}

/** 还没有结论的格子，播报时只说状态。 */
const PENDING_KIND_TEXT: Partial<Record<SegmentCellKind, string>> = {
  reserved: "保留地址",
  pending: "反查中",
  unknown: "查询失败",
};

export function buildSegmentActiveAnnouncement(
  address: string,
  letter: SegmentCellLetter | null,
  kind: SegmentCellKind,
  isSelf: boolean,
): string {
  const status = PENDING_KIND_TEXT[kind] ?? (letter ? SEGMENT_LETTER_LABELS[letter] : "干净");
  return `${address}，${status}${isSelf ? "，本机" : ""}`;
}
