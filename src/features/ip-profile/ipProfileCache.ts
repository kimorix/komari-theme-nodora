// IP 画像相关的本地缓存：带过期时间的信封读写、键去标识化、第三方查询开关。

import { isRecord } from "@/utils/guards";
import { DAY_MS } from "@/utils/time";
import { cleanIp, segmentOf } from "./ipAddress";
import type { IpProfile } from "./ipProfileModel";
import {
  IP_SEGMENT_CACHE_PREFIX,
  IP_SEGMENT_GRID_CACHE_PREFIX,
  hashForCacheKey,
  type SegmentProfile,
} from "./ipProfileSegment";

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

function isValidEnvelope(value: unknown): value is CacheEnvelope<unknown> {
  return isRecord(value) && typeof value.savedAt === "number";
}

/** 损坏的 JSON 按没有信封处理，由调用方删键。 */
function parseEnvelope(raw: string | null): CacheEnvelope<unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    return isValidEnvelope(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** 按信封内嵌的 ttlMs 判过期，没写时用回落值；保存时间明显在未来也算过期。 */
function isExpiredEnvelope(envelope: CacheEnvelope<unknown>, now: number, fallbackTtlMs: number) {
  const age = now - envelope.savedAt;
  return age > (envelope.ttlMs ?? fallbackTtlMs) || age < -CACHE_CLOCK_SKEW_MS;
}

function removeKey(store: Storage, key: string) {
  try {
    store.removeItem(key);
  } catch {
    // 隐私模式：删不掉也不影响展示
  }
}

/** 读出未过期的信封；过期或损坏的条目顺手删键，否则它会永久残留。 */
function readEnvelope(
  key: string,
  now: number,
  store: Storage | null,
  fallbackTtlMs: number,
): CacheEnvelope<unknown> | null {
  if (!store) {
    return null;
  }
  try {
    const raw = store.getItem(key);
    if (!raw) {
      return null;
    }
    const envelope = parseEnvelope(raw);
    if (envelope && !isExpiredEnvelope(envelope, now, fallbackTtlMs)) {
      return envelope;
    }
  } catch {
    // 存储不可读：当作没有缓存
    return null;
  }
  removeKey(store, key);
  return null;
}

/**
 * 读缓存：TTL 以信封里内嵌的 ttlMs 为准，不写时按默认 24h 算。
 * 失败标记写 5 分钟、部分画像写 1 小时，都由写路径带进信封，读路径不必另传 TTL。
 */
export function readCached<T>(
  key: string,
  now = Date.now(),
  store = storage(),
  ttlMs: number = IP_PROFILE_TTL_MS,
): T | null {
  return (readEnvelope(key, now, store, ttlMs)?.data as T | undefined) ?? null;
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

/** 清掉匹配的键里已过期或损坏的条目，返回删掉的条目数。 */
function removeExpiredEntries(
  store: Storage,
  now: number,
  matches: (key: string) => boolean,
): number {
  let removed = 0;
  for (let index = store.length - 1; index >= 0; index -= 1) {
    const key = store.key(index);
    if (key == null || !matches(key)) {
      continue;
    }
    const envelope = parseEnvelope(store.getItem(key));
    if (!envelope || isExpiredEnvelope(envelope, now, IP_PROFILE_TTL_MS)) {
      store.removeItem(key);
      removed += 1;
    }
  }
  return removed;
}

/** 清掉指定前缀（默认全部 komaritheme: 前缀）下已过期或损坏的缓存条目。 */
export function removeExpiredCacheEntries(
  store: Storage,
  now = Date.now(),
  prefix = "komaritheme:",
) {
  removeExpiredEntries(store, now, (key) => key.startsWith(prefix));
}

/** 缓存条目的写入时间（毫秒）；没有、过期或损坏时返回 null。C 段“上次检测 HH:MM”用。 */
export function readCachedSavedAt(key: string, now = Date.now(), store = storage()): number | null {
  return readEnvelope(key, now, store, IP_PROFILE_TTL_MS)?.savedAt ?? null;
}

/** 各类缓存的键前缀；写入某一类时顺手清掉同类里已过期的。 */
const SWEEP_PREFIXES = [
  IP_SEGMENT_GRID_CACHE_PREFIX,
  IP_PROFILE_FAILURE_CACHE_PREFIX,
  IP_SEGMENT_CACHE_PREFIX,
  RISK_LIST_CACHE_PREFIX,
  IP_PROFILE_CACHE_PREFIX,
];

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
  const prefix =
    SWEEP_PREFIXES.find((candidate) => key.startsWith(candidate)) ?? IP_PROFILE_CACHE_PREFIX;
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

/**
 * 启动时清扫一次：删掉 IP 画像相关前缀里已过期/损坏的条目。
 * 只在应用启动时调一次（main.tsx），不要每次渲染都扫；写缓存时的顺手清扫不动。
 * 返回删掉的条目数（测试与排障用）。
 */
export function pruneExpiredIpProfileCache(now = Date.now(), store = storage()): number {
  if (!store) {
    return 0;
  }
  try {
    return removeExpiredEntries(store, now, (key) =>
      SWEEP_PREFIXES.some((prefix) => key.startsWith(prefix)),
    );
  } catch {
    // 清扫失败不影响启动
    return 0;
  }
}
