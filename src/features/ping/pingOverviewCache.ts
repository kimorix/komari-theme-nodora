import type { HomepagePingLine, PingOverviewItem } from "@/types/komari";
import { isFiniteNumber, isPositiveNumber } from "@/utils/numbers";
import { MINUTE_MS } from "@/utils/time";
import { DEFAULT_PING_REFRESH_INTERVAL, type PingOverviewMapResult } from "./pingOverview";

const PING_CACHE_STORAGE_KEY = "komaritheme:homepage-ping:v1";
const PING_CACHE_TTL_MS = 5 * MINUTE_MS;

interface PersistablePingOverviewData {
  singleItems: Array<[string, PingOverviewItem]>;
  multiLines: Array<[string, HomepagePingLine[]]>;
}

interface CachedPingOverview extends PersistablePingOverviewData {
  intervalMs: number;
}

interface PingOverviewCachePayload extends CachedPingOverview {
  version: 1;
  savedAt: number;
  assignmentKey: string;
}

/** 缓存内容对不上格式：整份作废，不拼凑半份数据。 */
class InvalidPingCacheError extends Error {}

function assertValid(condition: unknown, field: string): asserts condition {
  if (!condition) {
    throw new InvalidPingCacheError(field);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseNullableNumber(value: unknown, field: string): number | null {
  if (value == null) {
    return null;
  }
  assertValid(isFiniteNumber(value), field);
  return value;
}

function parseSample(value: unknown): PingOverviewItem["samples"][number] {
  assertValid(isRecord(value) && isFiniteNumber(value.time) && isFiniteNumber(value.value), "sample");
  return {
    time: value.time,
    value: value.value,
    ...(isFiniteNumber(value.count) ? { count: value.count } : {}),
    ...(isFiniteNumber(value.loss) ? { loss: value.loss } : {}),
  };
}

function parseItem(value: unknown, client: string): PingOverviewItem {
  assertValid(isRecord(value) && client !== "" && value.client === client, "client");
  assertValid(typeof value.isAssigned === "boolean", "isAssigned");
  assertValid(Array.isArray(value.samples), "samples");
  return {
    client,
    isAssigned: value.isAssigned,
    loadState: "ready",
    lastValue: parseNullableNumber(value.lastValue, "lastValue"),
    ...(isPositiveNumber(value.metricIntervalMs)
      ? { metricIntervalMs: value.metricIntervalMs }
      : {}),
    samples: value.samples.map(parseSample),
    max: isFiniteNumber(value.max) && value.max >= 0 ? value.max : 1,
    loss: parseNullableNumber(value.loss, "loss"),
  };
}

function parseLine(value: unknown, client: string): HomepagePingLine {
  assertValid(isRecord(value), "line");
  const { taskId, taskName } = value;
  assertValid(isPositiveNumber(taskId) && Number.isSafeInteger(taskId), "taskId");
  assertValid(typeof taskName === "string", "taskName");
  return { taskId, taskName, ...parseItem(value, client) };
}

function parseEntries<T>(
  entries: unknown,
  parseValue: (value: unknown, client: string) => T,
): Array<[string, T]> {
  assertValid(Array.isArray(entries), "entries");
  return entries.map((entry: unknown) => {
    assertValid(Array.isArray(entry) && entry.length === 2, "entry");
    const [client, value] = entry as [unknown, unknown];
    assertValid(typeof client === "string", "entry");
    return [client, parseValue(value, client)];
  });
}

function parseLines(value: unknown, client: string): HomepagePingLine[] {
  assertValid(Array.isArray(value), "lines");
  return value.map((line) => parseLine(line, client));
}

function parsePayload(payload: unknown, assignmentKey: string): CachedPingOverview | null {
  assertValid(isRecord(payload), "payload");
  const fresh =
    payload.version === 1 &&
    payload.assignmentKey === assignmentKey &&
    isFiniteNumber(payload.savedAt) &&
    Date.now() - payload.savedAt <= PING_CACHE_TTL_MS;
  if (!fresh) {
    return null;
  }
  return {
    intervalMs: isPositiveNumber(payload.intervalMs)
      ? payload.intervalMs
      : DEFAULT_PING_REFRESH_INTERVAL,
    singleItems: parseEntries(payload.singleItems, parseItem),
    multiLines: parseEntries(payload.multiLines, parseLines),
  };
}

/** 读取同一套任务绑定的上次结果；过期、换了绑定或格式不对都返回 null。 */
export function readPingOverviewCache(assignmentKey: string): CachedPingOverview | null {
  if (!assignmentKey || typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(PING_CACHE_STORAGE_KEY);
    return raw ? parsePayload(JSON.parse(raw), assignmentKey) : null;
  } catch {
    // 存储被禁用或内容损坏：当作没有缓存，走正常请求。
    return null;
  }
}

export function selectPersistablePingOverview(
  result: PingOverviewMapResult,
): PersistablePingOverviewData | null {
  // 全部失败时保留旧缓存，避免把空占位写成“成功”并刷新旧数据的寿命。
  if (!result.assignmentKey || result.successfulTaskIds.length === 0) {
    return null;
  }

  // 失败任务可能仍在内存里显示上一轮数据，但不能把它们带回缓存；否则下一次刷新
  // 会把失败的旧值当成新鲜数据。每个成功任务的数据独立写入同一个 assignment 缓存。
  const singleItems = Array.from(result.singleItems.entries()).filter(
    ([, item]) => item.loadState === "ready",
  );
  const multiLines = Array.from(result.multiLines.entries())
    .map(([uuid, lines]) => [
      uuid,
      lines.filter((line) => line.loadState === "ready"),
    ] as [string, HomepagePingLine[]])
    .filter(([, lines]) => lines.length > 0);

  return { singleItems, multiLines };
}

export function persistPingOverviewCache(result: PingOverviewMapResult) {
  const persistable = selectPersistablePingOverview(result);
  if (!persistable || typeof window === "undefined") {
    return;
  }
  const payload: PingOverviewCachePayload = {
    version: 1,
    savedAt: Date.now(),
    assignmentKey: result.assignmentKey,
    intervalMs: result.intervalMs,
    ...persistable,
  };
  try {
    window.sessionStorage.setItem(PING_CACHE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // 隐私模式或存储配额不足时继续使用内存数据。
  }
}
