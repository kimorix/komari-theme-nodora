// IP 画像的纯逻辑：地址校验、反向解析名、各公开数据源的解析、原生/广播与网络类型推断、
// 多源定位合并、本地缓存。网络请求在 services/ipProfile.ts，这里不碰 fetch，方便单测。

import { DAY_MS } from "@/utils/time";

// 地址原语已抽到 ./ipAddress（叶模块）；以下 import / re-export 只为保持
// 既有调用方（@/utils/ipProfile）的导入路径与导出名不变。
import { cleanIp, ipFamily, segmentOf } from "./ipAddress";
import type { IpFamily } from "./ipAddress";
export {
  cleanIp,
  ipFamily,
  isProfileableIp,
  prefixSizeLabel,
  ptrQueryName,
  segmentOf,
} from "./ipAddress";
export type { IpFamily } from "./ipAddress";

// C 段网格已抽到 ./ipProfileSegment（只依赖 ./ipAddress 的叶模块）；以下 import / re-export 只为保持
// 既有调用方（@/utils/ipProfile）的导入路径与导出名不变。
import {
  IP_SEGMENT_CACHE_PREFIX,
  IP_SEGMENT_GRID_CACHE_PREFIX,
  SEGMENT_LETTER_LABELS,
  hashForCacheKey,
  type SegmentCellKind,
  type SegmentCellLetter,
  type SegmentProfile,
} from "./ipProfileSegment";
export {
  countSegmentKinds,
  countSegmentLetters,
  decodeSegmentGrid,
  encodeSegmentGrid,
  isReservedHost,
  SEGMENT_LETTER_LABELS,
  segmentCacheKey,
  segmentCellKind,
  segmentCellLetter,
  segmentGridCacheKey,
  segmentHosts,
  segmentPositionInPrefix,
} from "./ipProfileSegment";
export type { SegmentCellKind, SegmentCellLetter, SegmentProfile, SegmentRiskFlags } from "./ipProfileSegment";

type GeoSourceId = "ipinfo" | "ipwhois" | "ipapi" | "maxmind";
type ProfileSourceId = GeoSourceId | "ripe" | "rir" | "ptr";

export const SOURCE_LABELS: Record<ProfileSourceId | "doh" | "asn", string> = {
  ripe: "RIPEstat",
  rir: "RIR 统计",
  maxmind: "GeoLite",
  ipinfo: "ipinfo",
  ipwhois: "ipwho.is",
  ipapi: "ipapi.co",
  ptr: "Cloudflare DNS",
  doh: "Cloudflare DNS",
  asn: "RIPEstat",
};

/** 地理位置四字段:国家码、国家、地区、城市;单源读数与多源合并结果共用。 */
interface GeoPlace {
  countryCode: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
}

interface GeoReading extends GeoPlace {
  source: GeoSourceId;
}

/** 已宣告前缀三字段:覆盖该地址的前缀、是否已宣告、所属 RIR;RIPE 解析结果与画像共用。 */
interface AnnouncedPrefix {
  /** 覆盖该地址的宣告前缀。 */
  prefix: string | null;
  announced: boolean | null;
  rir: string | null;
}

export interface IpProfile extends AnnouncedPrefix {
  ip: string;
  family: IpFamily;
  fetchedAt: number;
  asn: number | null;
  /** RIPEstat 的 AS 持有者，如 “CLOUDFLARENET - Cloudflare, Inc.”。 */
  asnHolder: string | null;
  /** 运营商/组织名（ipwho.is isp → ipapi org → ipinfo org）。 */
  org: string | null;
  domain: string | null;
  registeredCountry: string | null;
  ptr: string | null;
  anycast: boolean;
  geo: GeoReading[];
  /** 每个数据源是否成功，用于角落小字注明来源与降级。 */
  sources: Array<{ id: ProfileSourceId; ok: boolean }>;
}

// ---------------------------------------------------------------- 数据源解析

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function countryCode(value: unknown): string | null {
  const code = str(value)?.toUpperCase() ?? null;
  return code && /^[A-Z]{2}$/.test(code) && code !== "ZZ" && code !== "EU" ? code : null;
}

function asnNumber(value: unknown): number | null {
  const match = /(\d{1,10})/.exec(String(value ?? ""));
  if (!match) {
    return null;
  }
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** “AS13335 Cloudflare, Inc.” → “Cloudflare, Inc.” */
function stripAsPrefix(value: string | null): string | null {
  if (!value) {
    return null;
  }
  return value.replace(/^AS\d+\s+/i, "").trim() || null;
}

const RIR_RE = /\b(APNIC|ARIN|RIPE(?:\s*NCC)?|LACNIC|AFRINIC)\b/i;

export function parseRir(text: string | null | undefined): string | null {
  const match = RIR_RE.exec(String(text ?? ""));
  if (!match) {
    return null;
  }
  const rir = match[1].toUpperCase().replace(/\s+/g, " ");
  return rir.startsWith("RIPE") ? "RIPE NCC" : rir;
}

interface RipePrefixOverview extends AnnouncedPrefix {
  asn: number | null;
  holder: string | null;
}

/** RIPEstat 信封：payload.data 必须是对象才取用；三处 RIPE 解析共用。 */
function ripeData(payload: unknown): Record<string, unknown> | null {
  return asRecord(asRecord(payload)?.data);
}

export function parseRipePrefixOverview(payload: unknown): RipePrefixOverview | null {
  const data = ripeData(payload);
  if (!data) {
    return null;
  }
  const asns = Array.isArray(data.asns) ? data.asns.map(asRecord).filter(Boolean) : [];
  const first = asns[0] ?? null;
  const block = asRecord(data.block);
  return {
    asn: first ? asnNumber(first.asn) : null,
    holder: first ? str(first.holder) : null,
    prefix: str(data.resource),
    announced: typeof data.announced === "boolean" ? data.announced : null,
    rir: parseRir(str(block?.desc)) ?? parseRir(str(block?.name)),
  };
}

/** RIPEstat located_resources 条目;rir 国家与 maxmind 定位共用同一取法。 */
function ripeLocatedResources(payload: unknown): unknown[] {
  const data = ripeData(payload);
  return Array.isArray(data?.located_resources) ? data.located_resources : [];
}

export function parseRipeRirCountry(payload: unknown): string | null {
  for (const entry of ripeLocatedResources(payload)) {
    const code = countryCode(asRecord(entry)?.location);
    if (code) {
      return code;
    }
  }
  return null;
}

export function parseRipeMaxmind(payload: unknown): GeoReading | null {
  for (const entry of ripeLocatedResources(payload)) {
    const locations = asRecord(entry)?.locations;
    if (!Array.isArray(locations)) {
      continue;
    }
    // 取覆盖比例最大的那条
    const best = locations
      .map(asRecord)
      .filter((item): item is Record<string, unknown> => Boolean(item))
      .sort((a, b) => Number(b.covered_percentage ?? 0) - Number(a.covered_percentage ?? 0))[0];
    if (!best) {
      continue;
    }
    const code = countryCode(best.country);
    if (!code) {
      return { source: "maxmind", countryCode: null, country: null, region: null, city: null };
    }
    return { source: "maxmind", countryCode: code, country: null, region: null, city: str(best.city) };
  }
  return null;
}

/** 各数据源解析结果共有的地理 + 组织 + ASN 三字段。 */
interface ParsedIpGeo {
  geo: GeoReading;
  org: string | null;
  asn: number | null;
}

interface IpinfoParsed extends ParsedIpGeo {
  hostname: string | null;
  anycast: boolean;
}

export function parseIpinfo(payload: unknown): IpinfoParsed | null {
  const data = asRecord(payload);
  if (!data || data.bogon === true || data.error) {
    return null;
  }
  const org = str(data.org);
  return {
    geo: {
      source: "ipinfo",
      countryCode: countryCode(data.country),
      country: null,
      region: str(data.region),
      city: str(data.city),
    },
    org: stripAsPrefix(org),
    asn: org && /^AS\d+/i.test(org) ? asnNumber(org) : null,
    hostname: str(data.hostname),
    anycast: data.anycast === true,
  };
}

interface IpwhoisParsed extends ParsedIpGeo {
  isp: string | null;
  domain: string | null;
}

export function parseIpwhois(payload: unknown): IpwhoisParsed | null {
  const data = asRecord(payload);
  if (!data || data.success === false) {
    return null;
  }
  const connection = asRecord(data.connection);
  return {
    geo: {
      source: "ipwhois",
      countryCode: countryCode(data.country_code),
      country: str(data.country),
      region: str(data.region),
      city: str(data.city),
    },
    isp: str(connection?.isp),
    org: str(connection?.org),
    asn: asnNumber(connection?.asn),
    domain: str(connection?.domain),
  };
}

interface IpapiParsed extends ParsedIpGeo {
  network: string | null;
}

export function parseIpapi(payload: unknown): IpapiParsed | null {
  const data = asRecord(payload);
  if (!data || data.error === true || data.reserved === true) {
    return null;
  }
  return {
    geo: {
      source: "ipapi",
      countryCode: countryCode(data.country_code ?? data.country),
      country: str(data.country_name),
      region: str(data.region),
      city: str(data.city),
    },
    org: str(data.org),
    asn: asnNumber(data.asn),
    network: str(data.network),
  };
}

/**
 * DNS-over-HTTPS JSON 的 PTR 答案，带查询成败：
 * - Status 0（NOERROR）：有 PTR 取第一条 type 12，无答案即确实无记录（ok:true, ptr:null）；
 * - Status 3（NXDOMAIN）：确实无记录（ok:true, ptr:null）；
 * - Status 2（SERVFAIL）/ 5（REFUSED）/ 其他非 0 状态或畸形响应：查询失败（ok:false），
 *   调用方必须按失败格（!）显示，绝不能当成“无 PTR”的干净格，更不能以无记录形式缓存。
 */
interface DohPtrResult {
  ok: boolean;
  ptr: string | null;
}

export function parseDohPtrResult(payload: unknown): DohPtrResult {
  const data = asRecord(payload);
  if (!data) {
    return { ok: false, ptr: null };
  }
  const status = data.Status;
  if (status === 0) {
    if (!Array.isArray(data.Answer)) {
      return { ok: true, ptr: null };
    }
    for (const answer of data.Answer) {
      const record = asRecord(answer);
      if (record?.type === 12) {
        const value = str(record.data);
        if (value) {
          return { ok: true, ptr: value.replace(/\.$/, "") };
        }
      }
    }
    return { ok: true, ptr: null };
  }
  if (status === 3) {
    return { ok: true, ptr: null };
  }
  return { ok: false, ptr: null };
}

export function parseAnnouncedPrefixCount(payload: unknown): { v4: number; v6: number } | null {
  const data = ripeData(payload);
  if (!data || !Array.isArray(data.prefixes)) {
    return null;
  }
  let v4 = 0;
  let v6 = 0;
  for (const entry of data.prefixes) {
    const prefix = str(asRecord(entry)?.prefix);
    if (!prefix) {
      continue;
    }
    if (prefix.includes(":")) {
      v6 += 1;
    }
    else {
      v4 += 1;
    }
  }
  return { v4, v6 };
}

// ---------------------------------------------------------------- 推断

type IpOriginType = "native" | "broadcast" | "anycast" | "unknown";

interface IpOrigin {
  type: IpOriginType;
  label: string;
  registered: string | null;
  located: string | null;
  detail: string;
}

/** 多数源的定位国家；票数相同时取先出现的（来源按可信度排序传入）。 */
function majorityCountry(geo: GeoReading[]): string | null {
  const votes = new Map<string, number>();
  for (const reading of geo) {
    if (!reading.countryCode) {
      continue;
    }
    votes.set(reading.countryCode, (votes.get(reading.countryCode) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestVotes = 0;
  for (const [code, count] of votes) {
    if (count > bestVotes) {
      best = code;
      bestVotes = count;
    }
  }
  return best;
}

/** 原生 = 注册国家与地理定位国家一致；广播 = 不一致（常见于跨国宣告的段）。 */
export function classifyOrigin(profile: Pick<IpProfile, "registeredCountry" | "geo" | "anycast">): IpOrigin {
  const registered = profile.registeredCountry;
  const located = majorityCountry(profile.geo);
  if (profile.anycast) {
    return { type: "anycast", label: "任播 IP", registered, located, detail: "该地址经任播网络在多地同时宣告" };
  }
  if (!registered || !located) {
    return { type: "unknown", label: "类型未知", registered, located, detail: "缺少注册国家或定位国家，无法判断" };
  }
  if (registered === located) {
    return { type: "native", label: "原生 IP", registered, located, detail: `注册国家与定位国家均为 ${registered}` };
  }
  return {
    type: "broadcast",
    label: "广播 IP",
    registered,
    located,
    detail: `注册在 ${registered}，定位在 ${located}`,
  };
}

type NetworkKind = "datacenter" | "isp" | "mobile" | "education" | "unknown";

interface NetworkGuess {
  kind: NetworkKind;
  label: string;
  /** 命中的关键词，供悬停说明“为什么这么推断”。 */
  reason: string | null;
}

const KIND_RULES: Array<{ kind: Exclude<NetworkKind, "unknown">; words: RegExp }> = [
  { kind: "education", words: /\b(universit(y|ies|at)|college|academ(y|ic)|education|school|cernet|research and education)\b/i },
  { kind: "mobile", words: /\b(mobile|mobil|wireless|cellular|lte|5g|gsm|t-mobile|vodafone|movil|celular)\b/i },
  {
    kind: "datacenter",
    words:
      /\b(host(ing|ed|er)?|cloud|data ?cent(er|re)|datacenter|server(s)?|vps|colo(cation)?|idc|cdn|compute|dedicated|amazon|aws|google|microsoft|azure|oracle|digitalocean|linode|akamai|vultr|choopa|constant|ovh|hetzner|contabo|alibaba|aliyun|tencent|huawei cloud|leaseweb|m247|cloudflare|fastly|it7|dmit|racknerd|colocrossing|psychz|quadranet|zenlayer|gcore|g-core|scaleway|netcup|bandwagon|kiwivm|buyvm|frantech|hostinger|ionos|upcloud|kamatera|lightsail|ec2)\b/i,
  },
  {
    kind: "isp",
    words:
      /\b(broadband|cable|fib(er|re)|dsl|adsl|ftth|telecom|telekom|telecommunications?|communications|comcast|verizon|at&t|charter|spectrum|cox|centurylink|china (telecom|unicom|mobile)|chinanet|unicom|kddi|softbank|ntt|bt|orange|telefonica|telstra|optus|rogers|bell|shaw|chunghwa|hinet|kt corp|sk broadband|pccw|hkbn|singtel|starhub|viettel|jio|airtel|residential|home)\b/i,
  },
];

const PTR_HINTS: Array<{ kind: Exclude<NetworkKind, "unknown">; words: RegExp }> = [
  { kind: "isp", words: /(dynamic|dyn|dhcp|pool|dsl|cable|ppp|broadband|fios|ftth|residential|home|cust(omer)?)[.-]/i },
  { kind: "datacenter", words: /(static|vps|server|srv|host|cloud|dedi|colo|compute|ec2|vm)[.-]/i },
];

const NETWORK_KIND_LABELS: Record<NetworkKind, string> = {
  datacenter: "数据中心",
  isp: "家宽 / ISP",
  mobile: "移动网络",
  education: "教育网",
  unknown: "未知网络",
};

/** 只凭名称关键词推断，界面上一律标“推断”。PTR 命名只在组织名无结论时参考。 */
export function inferNetworkKind(input: {
  asnHolder?: string | null;
  org?: string | null;
  domain?: string | null;
  ptr?: string | null;
}): NetworkGuess {
  const names = [input.asnHolder, input.org, input.domain].filter(Boolean).join(" | ");
  for (const rule of KIND_RULES) {
    const match = rule.words.exec(names);
    if (match) {
      return { kind: rule.kind, label: NETWORK_KIND_LABELS[rule.kind], reason: match[0] };
    }
  }
  const ptr = input.ptr ?? "";
  for (const rule of PTR_HINTS) {
    const match = rule.words.exec(ptr);
    if (match) {
      return { kind: rule.kind, label: NETWORK_KIND_LABELS[rule.kind], reason: `PTR ${match[1]}` };
    }
  }
  return { kind: "unknown", label: NETWORK_KIND_LABELS.unknown, reason: null };
}

interface MergedGeo extends GeoPlace {
  sources: GeoSourceId[];
}

function placeKey(value: string | null) {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}

/**
 * 按“国家 + 城市”合并各源的定位：城市缺失的读数并入同国的那组，
 * 这样 GeoLite 只给国家时不会单独多出一行。
 */
export function mergeGeo(geo: GeoReading[]): MergedGeo[] {
  const groups: MergedGeo[] = [];
  const newGroup = (reading: GeoReading, city: string | null): MergedGeo => ({
    countryCode: reading.countryCode,
    country: reading.country,
    region: reading.region,
    city,
    sources: [reading.source],
  });
  const known = geo.filter((reading) => reading.countryCode);
  const withCity = known.filter((reading) => reading.city);
  const withoutCity = known.filter((reading) => !reading.city);
  for (const reading of withCity) {
    const group = groups.find(
      (item) => item.countryCode === reading.countryCode && placeKey(item.city) === placeKey(reading.city),
    );
    if (group) {
      group.sources.push(reading.source);
      group.region ??= reading.region;
      group.country ??= reading.country;
    } else {
      groups.push(newGroup(reading, reading.city));
    }
  }
  for (const reading of withoutCity) {
    const group = groups.find((item) => item.countryCode === reading.countryCode);
    if (group) {
      group.sources.push(reading.source);
    }
    else {
      groups.push(newGroup(reading, null));
    }
  }
  return groups.sort((a, b) => b.sources.length - a.sources.length);
}

/** 汇总各源结果成一份画像；任何一个源缺席都只是少几个字段。 */
export function assembleProfile(input: {
  ip: string;
  fetchedAt: number;
  ripe: RipePrefixOverview | null;
  rirCountry: string | null;
  maxmind: GeoReading | null;
  ipinfo: IpinfoParsed | null;
  ipwhois: IpwhoisParsed | null;
  ipapi: IpapiParsed | null;
  ptr: string | null;
  ok: Partial<Record<ProfileSourceId, boolean>>;
}): IpProfile {
  const ip = cleanIp(input.ip);
  const family = ipFamily(ip) ?? 4;
  const geo = [input.ipinfo?.geo, input.ipwhois?.geo, input.ipapi?.geo, input.maxmind].filter(
    (reading): reading is GeoReading => Boolean(reading),
  );
  const order: ProfileSourceId[] = ["ripe", "rir", "ipinfo", "ipwhois", "ipapi", "maxmind", "ptr"];
  return {
    ip,
    family,
    fetchedAt: input.fetchedAt,
    asn: input.ripe?.asn ?? input.ipwhois?.asn ?? input.ipapi?.asn ?? input.ipinfo?.asn ?? null,
    asnHolder: input.ripe?.holder ?? null,
    org: input.ipwhois?.isp ?? input.ipapi?.org ?? input.ipinfo?.org ?? input.ipwhois?.org ?? null,
    domain: input.ipwhois?.domain ?? null,
    prefix: input.ripe?.prefix ?? input.ipapi?.network ?? null,
    announced: input.ripe?.announced ?? null,
    rir: input.ripe?.rir ?? null,
    registeredCountry: input.rirCountry,
    ptr: input.ptr ?? input.ipinfo?.hostname ?? null,
    anycast: input.ipinfo?.anycast === true,
    geo,
    sources: order.map((id) => ({ id, ok: input.ok[id] === true })),
  };
}

// ---------------------------------------------------------------- 缓存

export const IP_PROFILE_CACHE_PREFIX = "komaritheme:ip-profile:v1:";
/** 风险表缓存键前缀的公共部分：v1 与 v2（komaritheme:risk-list:v1:/v2:）共用，写入清扫时一并认。 */
const RISK_LIST_CACHE_PREFIX = "komaritheme:risk-list:";
export const IP_PROFILE_TTL_MS = DAY_MS;
/**
 * 画像部分成功时的短缓存：缺失的源 1 小时后重查，不把残缺画像冻结 24 小时。
 * 全部关键源都 ok 时才写 24 小时缓存（见 isCompleteIpProfile）。
 */
export const IP_PROFILE_PARTIAL_TTL_MS = 60 * 60_000;

/** 全部关键源都成功才算完整画像；任一源缺失即部分成功，只配短缓存。 */
export function isCompleteIpProfile(profile: Pick<IpProfile, "sources">): boolean {
  return profile.sources.length > 0 && profile.sources.every((source) => source.ok);
}
/** 全源失败标记的 TTL：5 分钟内不再重发多源请求（见 readFailureCached）。 */
export const IP_PROFILE_FAILURE_TTL_MS = 5 * 60_000;
const IP_PROFILE_FAILURE_CACHE_PREFIX = "komaritheme:ip-profile-failed:v1:";

interface CacheEnvelope<T> {
  savedAt: number;
  /** 本条目的 TTL（毫秒）；写入时内嵌进信封则按它判过期，不写时按默认 24h 算。 */
  ttlMs?: number;
  data: T;
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

// 浏览器时钟超前容差：保存时间戳在未来 5 分钟以内都算正常（NTP 校时、
// 夏令时切换都可能让 now 比 savedAt 小一点点）；只有超前超过 5 分钟才判过期。
const CACHE_CLOCK_SKEW_MS = 5 * 60_000;

/**
 * 读缓存：TTL 以信封里内嵌的 ttlMs 为准，不写时按默认 24h 算。
 * 读路径不另传 TTL，只认信封内嵌：失败标记写 5 分钟、部分画像
 * 写 1 小时都由写路径带进信封，读路径不再另传 TTL。
 */
export function readCached<T>(
  key: string,
  now = Date.now(),
  store = storage(),
  ttlMs: number = IP_PROFILE_TTL_MS,
): T | null {
  if (!store) {
    return null;
  }
  try {
    const raw = store.getItem(key);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    const ttl = parsed?.ttlMs ?? ttlMs;
    if (
      !parsed ||
      typeof parsed.savedAt !== "number" ||
      now - parsed.savedAt > ttl ||
      now < parsed.savedAt - CACHE_CLOCK_SKEW_MS
    ) {
      store.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    // JSON 损坏的条目直接删键：否则它永久残留，每次读都走这条失败分支，
    // 只能等写路径的清理循环顺带清掉。
    try {
      store.removeItem(key);
    } catch {
      // 配额满或隐私模式：删不掉也不影响展示
    }
    return null;
  }
}

/**
 * 全源失败标记的读路径：与 readCached 同一套信封/时钟容差。失败标记由写路径以
 * writeCached(key, data, now, store, 5 分钟) 写进信封，读时按信封的 5 分钟判过期；
 * 这里传 5 分钟只作旧条目（信封里没写 ttlMs）的回落默认值。
 */
export function readFailureCached<T>(key: string, now = Date.now(), store = storage()): T | null {
  return readCached<T>(key, now, store, IP_PROFILE_FAILURE_TTL_MS);
}

function isQuotaExceededError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const { name, code } = error as { name?: unknown; code?: unknown };
  return name === "QuotaExceededError" || code === 22;
}

/** 清掉指定前缀（默认全部 komaritheme: 前缀）下已过期或损坏的缓存条目。 */
export function removeExpiredCacheEntries(
  store: Storage,
  now = Date.now(),
  prefix = "komaritheme:",
) {
  for (let index = store.length - 1; index >= 0; index -= 1) {
    const existing = store.key(index);
    if (!existing || !existing.startsWith(prefix)) {
      continue;
    }
    try {
      const parsed = JSON.parse(store.getItem(existing) ?? "null") as CacheEnvelope<unknown> | null;
      // 配额重试清理按条目信封的 ttlMs 判过期：5 分钟失败标记、1 小时部分画像到期即清，
      // 不能拿 24h 去判（否则短 TTL 条目过期后仍占配额）。
      const ttl = parsed?.ttlMs ?? IP_PROFILE_TTL_MS;
      if (!parsed || typeof parsed.savedAt !== "number" || now - parsed.savedAt > ttl) {
        store.removeItem(existing);
      }
    } catch {
      store.removeItem(existing);
    }
  }
}

/** 缓存条目的写入时间（毫秒）；没有、过期或损坏时返回 null。C 段“上次检测 HH:MM”用。 */
export function readCachedSavedAt(key: string, now = Date.now(), store = storage()): number | null {
  if (readCached<unknown>(key, now, store) == null || !store) {
    return null;
  }
  try {
    const parsed = JSON.parse(store.getItem(key) ?? "null") as { savedAt?: unknown } | null;
    return typeof parsed?.savedAt === "number" ? parsed.savedAt : null;
  } catch {
    return null;
  }
}

/** 写入时顺手清掉同前缀里已过期的条目，避免 localStorage 越积越多。
 * ttlMs 写进信封：失败标记传 5 分钟、部分画像传 1 小时，
 * 不传按默认 24h；不写 ttlMs 时读侧会按 24h 默认判过期，短 TTL 即失效。 */
export function writeCached<T>(
  key: string,
  data: T,
  now = Date.now(),
  store = storage(),
  ttlMs: number = IP_PROFILE_TTL_MS,
) {
  if (!store) {
    return;
  }
  const envelope = JSON.stringify({ savedAt: now, ttlMs, data } satisfies CacheEnvelope<T>);
  const prefix = key.startsWith(IP_SEGMENT_GRID_CACHE_PREFIX)
    ? IP_SEGMENT_GRID_CACHE_PREFIX
    : key.startsWith(IP_PROFILE_FAILURE_CACHE_PREFIX)
      ? IP_PROFILE_FAILURE_CACHE_PREFIX
    : key.startsWith(IP_SEGMENT_CACHE_PREFIX)
      ? IP_SEGMENT_CACHE_PREFIX
    : key.startsWith(RISK_LIST_CACHE_PREFIX)
      ? RISK_LIST_CACHE_PREFIX
      : IP_PROFILE_CACHE_PREFIX;
  try {
    removeExpiredCacheEntries(store, now, prefix);
    store.setItem(key, envelope);
  } catch (error) {
    if (!isQuotaExceededError(error)) {
      // 隐私模式等非配额错误：不缓存也不影响展示
      return;
    }
    // 配额满不再静默吞掉：先清掉所有 komaritheme: 前缀下的过期条目再试一次；
    // 仍写不进则记一条可观测日志并降级——跳过持久化、只用内存，下次打开重新拉取。
    removeExpiredCacheEntries(store, now);
    try {
      store.setItem(key, envelope);
    } catch {
      console.warn(`[komaritheme] localStorage 配额已满，跳过持久化：${key}`);
    }
  }
}

export function profileCacheKey(ip: string) {
  return `${IP_PROFILE_CACHE_PREFIX}${hashForCacheKey(ip)}`;
}

export function profileFailureCacheKey(ip: string) {
  return `${IP_PROFILE_FAILURE_CACHE_PREFIX}${hashForCacheKey(ip)}`;
}

/** 清掉该 /24 的全部前缀段缓存（各 ASN 后缀的键一起清，供画像刷新用）。 */
export function removeSegmentCache(ip: string, store = storage()) {
  if (!store) {
    return;
  }
  const prefix = `${IP_SEGMENT_CACHE_PREFIX}${hashForCacheKey(segmentOf(ip) ?? cleanIp(ip))}`;
  for (let index = store.length - 1; index >= 0; index -= 1) {
    const existing = store.key(index);
    if (existing?.startsWith(prefix)) {
      store.removeItem(existing);
    }
  }
}

/** 写入 localStorage 前把画像里的原始 IP 换成哈希；读出后用 restoreProfileFromCache 换回。 */
export function sanitizeProfileForCache(profile: IpProfile): IpProfile {
  return { ...profile, ip: hashForCacheKey(profile.ip) };
}

/** 读缓存后把 ip 字段换回本次要查的真实 IP（调用方手里有它，只在内存里用，不写回存储）。 */
export function restoreProfileFromCache(cached: IpProfile, ip: string): IpProfile {
  return { ...cached, ip: cleanIp(ip) };
}

/** 段摘要里的 segment 是 “a.b.c.0/24” 网段，同样只存哈希；展示用的段标签由画像 IP 现算，不读这个字段。 */
export function sanitizeSegmentForCache(segment: SegmentProfile): SegmentProfile {
  return { ...segment, segment: hashForCacheKey(segment.segment) };
}

// ---------------------------------------------------------------- 第三方查询开关
// 设置开关与画像查询读同一 localStorage 键，开关改动即生效。
export const IP_PROFILE_THIRD_PARTY_KEY = "komaritheme:ip-profile:third-party";

/** 是否允许把节点 IP 发给第三方画像源（默认开；关掉后只读本机缓存、不发任何第三方请求）。 */
export function readIpProfileThirdPartyEnabled(store = storage()): boolean {
  if (!store) {
    return true;
  }
  try {
    const raw = store.getItem(IP_PROFILE_THIRD_PARTY_KEY);
    if (raw == null) {
      return true;
    }
    return raw !== "0" && raw !== "false";
  } catch {
    return true;
  }
}

export function writeIpProfileThirdPartyEnabled(enabled: boolean, store = storage()): void {
  if (!store) {
    return;
  }
  try {
    store.setItem(IP_PROFILE_THIRD_PARTY_KEY, enabled ? "1" : "0");
  } catch {
    // 隐私模式：记不住，下次打开恢复默认开
  }
}

// ---------------------------------------------------------------- C 段画像（/24 全段 PTR 网格）

export function buildSegmentDoneAnnouncement(unknownCount: number): string {
  return `扫描完成，254 个地址已反查${unknownCount > 0 ? `，其中 ${unknownCount} 个查询失败` : ""}`;
}

export function buildSegmentActiveAnnouncement(
  address: string,
  letter: SegmentCellLetter | null,
  kind: SegmentCellKind,
  isSelf: boolean,
): string {
  let status: string;
  if (kind === "reserved") {
    status = "保留地址";
  }
  else if (kind === "pending") {
    status = "反查中";
  }
  else if (kind === "unknown") {
    status = "查询失败";
  }
  else if (letter) {
    status = SEGMENT_LETTER_LABELS[letter];
  }
  else {
    status = "干净";
  }
  return `${address}，${status}${isSelf ? "，本机" : ""}`;
}

/** 扫完写缓存的失败格上限：失败格 ≥32 说明整段大面积不可达，
 * 写缓存会把大面积失败态冻结 24h，下次打开直接读到、不补扫。 */
export const SEGMENT_GRID_CACHE_MAX_FAILED = 32;

/** 本轮扫描结果是否值得写缓存：只数 1–254 可用主机位，未返回（undefined）也算失败。 */
export function shouldCacheSegmentGrid(
  results: ReadonlyArray<{ ok: boolean; ptr: string | null } | undefined>,
): boolean {
  let failed = 0;
  for (let host = 1; host < 255; host += 1) {
    const result = results[host];
    if (!result || !result.ok) {
      failed += 1;
    }
  }
  return failed < SEGMENT_GRID_CACHE_MAX_FAILED;
}

const IP_PROFILE_CACHE_PREFIXES = [
  IP_PROFILE_CACHE_PREFIX,
  IP_SEGMENT_CACHE_PREFIX,
  IP_SEGMENT_GRID_CACHE_PREFIX,
  RISK_LIST_CACHE_PREFIX,
] as const;

/**
 * 启动时清扫一次：删掉 IP 画像相关三前缀里已过期/损坏的条目。
 * 只在应用启动时调一次（main.tsx），不要每次渲染都扫；写缓存时的顺手清扫不动。
 * 返回删掉的条目数（测试与排障用）。
 */
export function pruneExpiredIpProfileCache(now = Date.now(), store = storage()): number {
  if (!store) {
    return 0;
  }
  let removed = 0;
  try {
    for (let index = store.length - 1; index >= 0; index -= 1) {
      const key = store.key(index);
      if (!key || !IP_PROFILE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        continue;
      }
      try {
        const parsed = JSON.parse(store.getItem(key) ?? "null") as CacheEnvelope<unknown> | null;
        if (
          !parsed ||
          typeof parsed.savedAt !== "number" ||
          now - parsed.savedAt > IP_PROFILE_TTL_MS ||
          now < parsed.savedAt - 60_000
        ) {
          store.removeItem(key);
          removed += 1;
        }
      } catch {
        store.removeItem(key);
        removed += 1;
      }
    }
  } catch {
    // 清扫失败不影响启动
  }
  return removed;
}

