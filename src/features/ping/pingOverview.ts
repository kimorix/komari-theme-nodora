// 首页 Ping 总览的纯逻辑：请求模式判定、条目构建、缓存读写、bucket 计算。
// 从 hooks/usePingOverview 抽出，store 轮询与 React hooks 仍留在原文件；这里不碰网络与 React。
import type {
  HomepagePingLine,
  PingOverviewBucket,
  PingOverviewItem,
  PingOverviewTaskLoadState,
  PingRecord,
  PingTaskStats,
} from "@/types/komari";
import { resolvePingSampleCounts } from "./pingMetrics";
import {
  HOMEPAGE_MULTI_PING_TASK_COUNT,
  resolveHomepagePingSelections,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingTaskBindings,
} from "./pingTasks";
import type { NodeViewMode } from "@/features/settings/themeSettings";
import { HOUR_MS, MINUTE_MS, SECOND_MS, normalizeEpochMs } from "@/utils/time";

export const DEFAULT_PING_REFRESH_INTERVAL = MINUTE_MS;
const MIN_PING_REFRESH_INTERVAL = 10_000;
const MAX_PING_REFRESH_INTERVAL = 300_000;
// 首页延迟图表最多显示 24 个 bucket。metric API 返回的是聚合区间而不是瞬时点，
// 绘制时要把较粗的后端区间投影到它覆盖的可视 bucket，同时保持卡片密度一致。
const MAX_VISIBLE_HOMEPAGE_PING_BUCKETS = 24;

export const EMPTY_PING: PingOverviewItem = {
  client: "",
  isAssigned: false,
  loadState: "pending",
  lastValue: null,
  samples: [],
  max: 1,
  loss: null,
};
export const EMPTY_PING_LINES: HomepagePingLine[] = [];
export const EMPTY_PING_BUCKETS: PingOverviewBucket[] = [];
export const EMPTY_TASK_IDS: number[] = [];
export const EMPTY_NODE_MULTI_TASK_IDS: HomepageMultiPingNodeTaskIds = {};

type HomepagePingRequestMode = "single" | "multi";

export function resolveHomepagePingRequestMode(
  viewMode: NodeViewMode,
  multiPingEnabled: boolean,
  multiTaskIds: number[],
  nodeMultiTaskIds: HomepageMultiPingNodeTaskIds = {},
): HomepagePingRequestMode {
  return (viewMode === "large" || viewMode === "compact" || viewMode === "split") &&
    multiPingEnabled &&
    (multiTaskIds.length === HOMEPAGE_MULTI_PING_TASK_COUNT ||
      Object.keys(nodeMultiTaskIds).length > 0)
    ? "multi"
    : "single";
}

export interface PingOverviewMapResult {
  assignmentKey: string;
  intervalMs: number;
  singleItems: Map<string, PingOverviewItem>;
  multiLines: Map<string, HomepagePingLine[]>;
  successfulTaskIds: number[];
  failedTaskIds: number[];
  pendingTaskIds: number[];
  /** 进度提交时仅包含本次被任务状态/数据更新影响的节点。 */
  changedUuids?: string[];
}

export type PingOverviewLoadState = "idle" | "loading" | "ready" | "error";

export interface PingOverviewStatusSnapshot {
  status: PingOverviewLoadState;
  isRefreshing: boolean;
}

export const EMPTY_PING_STATUS: PingOverviewStatusSnapshot = {
  status: "idle",
  isRefreshing: false,
};

export type Listener = () => void;

function toTimestamp(value: string | number) {
  if (typeof value === "number") {
    return normalizeEpochMs(value);
  }
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function normalizeRefreshInterval(seconds: number | null | undefined) {
  if (!Number.isFinite(seconds) || !seconds || seconds <= 0) {
    return DEFAULT_PING_REFRESH_INTERVAL;
  }

  return Math.min(
    MAX_PING_REFRESH_INTERVAL,
    Math.max(MIN_PING_REFRESH_INTERVAL, seconds * SECOND_MS),
  );
}

export function normalizeVisibleUuids(uuids: string[]) {
  return Array.from(new Set(uuids.filter(Boolean))).sort((left, right) =>
    left.localeCompare(right),
  );
}

function equalSamples(
  a: PingOverviewItem["samples"],
  b: PingOverviewItem["samples"],
) {
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (
      a[i]?.time !== b[i]?.time ||
      a[i]?.value !== b[i]?.value ||
      a[i]?.count !== b[i]?.count ||
      a[i]?.loss !== b[i]?.loss
    ) {
      return false;
    }
  }
  return true;
}

export function equalPingItem(a: PingOverviewItem | undefined, b: PingOverviewItem | undefined) {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    a.client === b.client &&
    a.isAssigned === b.isAssigned &&
    a.loadState === b.loadState &&
    a.lastValue === b.lastValue &&
    a.metricIntervalMs === b.metricIntervalMs &&
    a.max === b.max &&
    a.loss === b.loss &&
    equalSamples(a.samples, b.samples)
  );
}

export function equalPingLine(a: HomepagePingLine | undefined, b: HomepagePingLine | undefined) {
  return (
    a?.taskId === b?.taskId &&
    a?.taskName === b?.taskName &&
    equalPingItem(a, b)
  );
}

export function buildPingOverviewItems(
  taskId: number,
  records: PingRecord[],
  metricStats: PingTaskStats[] = [],
  metricIntervalSeconds?: number,
) {
  const metricIntervalMs =
    typeof metricIntervalSeconds === "number" &&
    Number.isFinite(metricIntervalSeconds) &&
    metricIntervalSeconds > 0
      ? metricIntervalSeconds * SECOND_MS
      : undefined;
  const selectedRecords = records.filter((record) => record.task_id === taskId);
  const grouped = new Map<string, Array<(typeof selectedRecords)[number]>>();
  const lossStatsByClient = new Map<string, { total: number; lost: number }>();

  for (const record of selectedRecords) {
    if (!record.client) {
      continue;
    }
    const current = grouped.get(record.client);
    if (current) {
      current.push(record);
    }
    else {
      grouped.set(record.client, [record]);
    }

    const stats = lossStatsByClient.get(record.client) ?? { total: 0, lost: 0 };
    const counts = resolvePingSampleCounts(record);
    stats.total += counts.total;
    stats.lost += counts.lost;
    lossStatsByClient.set(record.client, stats);
  }

  const result = new Map<string, PingOverviewItem>();
  const statsByClient = new Map(
    metricStats
      .filter((stat) => stat.taskId === taskId)
      .map((stat) => [stat.client, stat] as const),
  );
  const clients = new Set([...grouped.keys(), ...statsByClient.keys()]);

  for (const client of clients) {
    const clientRecords = grouped.get(client) ?? [];
    const sorted = [...clientRecords].sort(
      (left, right) => toTimestamp(left.time) - toTimestamp(right.time),
    );
    const latestRecord = sorted[sorted.length - 1];
    const samples: PingOverviewItem["samples"] = [];
    let max = 1;

    for (let i = 0; i < sorted.length; i++) {
      const record = sorted[i];
      const value = record.value;
      const time = toTimestamp(record.time);
      if (time > 0) {
        samples.push({
          time,
          value,
          count: "count" in record && typeof record.count === "number" ? record.count : undefined,
          loss: "loss" in record && typeof record.loss === "number" ? record.loss : undefined,
        });
      }
      if (value > max) {
        max = value;
      }
    }

    const lossStats = lossStatsByClient.get(client);
    const serverStats = statsByClient.get(client);
    result.set(client, {
      client,
      isAssigned: true,
      lastValue:
        serverStats?.latest ??
        (latestRecord && latestRecord.value >= 0 ? latestRecord.value : null),
      metricIntervalMs,
      samples,
      max: serverStats?.max ?? max,
      loss:
        serverStats?.loss ??
        (lossStats?.total ? (lossStats.lost / lossStats.total) * 100 : null),
    });
  }

  return result;
}

export function buildAssignmentKey(selectedTaskIdsByClient: Map<string, number[]>) {
  return Array.from(selectedTaskIdsByClient.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([uuid, taskIds]) => `${uuid}:${taskIds.join(",")}`)
    .join("|");
}

export function resolvePingAssignmentKey(
  clientUuids: string[],
  bindings: HomepagePingTaskBindings,
  multiTaskIds: number[],
  nodeMultiTaskIds: HomepageMultiPingNodeTaskIds = {},
) {
  const normalizedUuids = normalizeVisibleUuids(clientUuids);
  const {
    singleTaskIdsByClient,
    multiTaskIdsByClient,
    requestedTaskIdsByClient,
  } = resolveHomepagePingSelections(
    normalizedUuids,
    bindings,
    multiTaskIds,
    nodeMultiTaskIds,
  );
  const selectedTaskIds = new Set(
    Array.from(requestedTaskIdsByClient.values()).flat(),
  );
  if (selectedTaskIds.size === 0) {
    return "";
  }
  return [
    `single:${buildAssignmentKey(singleTaskIdsByClient)}`,
    `multi:${buildAssignmentKey(multiTaskIdsByClient)}`,
  ].join("|");
}


export const PING_REQUEST_TIMEOUT_MS = 35_000;
const PING_CACHE_STORAGE_KEY = "komaritheme:homepage-ping:v1";
const PING_CACHE_TTL_MS = 5 * MINUTE_MS;

interface PingOverviewCachePayload {
  version: 1;
  savedAt: number;
  assignmentKey: string;
  intervalMs: number;
  singleItems: Array<[string, PingOverviewItem]>;
  multiLines: Array<[string, HomepagePingLine[]]>;
}

interface PersistablePingOverviewData {
  singleItems: Array<[string, PingOverviewItem]>;
  multiLines: Array<[string, HomepagePingLine[]]>;
}

export interface PreviousPingOverview {
  assignmentKey: string;
  singleItems: ReadonlyMap<string, PingOverviewItem>;
  multiLines: ReadonlyMap<string, HomepagePingLine[]>;
}

export function assignedEmptyPing(
  client: string,
  loadState: PingOverviewTaskLoadState = "pending",
): PingOverviewItem {
  // 复用 EMPTY_PING 的空值字段(lastValue/max/loss);samples 每次给新数组,
  // 避免多节点共用同一数组引用。
  return { ...EMPTY_PING, client, isAssigned: true, loadState, samples: [] };
}

export function assignedEmptyLine(
  client: string,
  taskId: number,
  taskName = `任务 #${taskId}`,
  loadState: PingOverviewTaskLoadState = "pending",
): HomepagePingLine {
  return {
    taskId,
    taskName,
    ...assignedEmptyPing(client, loadState),
  };
}

export function mergePingOverviewStats(
  taskId: number,
  entityIds: string[],
  localStats: PingTaskStats[] | undefined,
  batchedStats: PingTaskStats[],
) {
  const allowedClients = new Set(entityIds);
  const merged = new Map<string, PingTaskStats>();
  // 批量接口包含更完整的分位数与标准差，应覆盖 records 本地推导出的同节点统计，
  // 故本地在前、批量在后，后写入的同节点覆盖先写入的。
  for (const stat of [...(localStats ?? []), ...batchedStats]) {
    if (stat.taskId === taskId && allowedClients.has(stat.client)) {
      merged.set(stat.client, stat);
    }
  }
  return [...merged.values()];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseCachedPingItem(value: unknown): PingOverviewItem | null {
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.client !== "string" || value.client.length === 0) {
    return null;
  }
  if (typeof value.isAssigned !== "boolean") {
    return null;
  }
  if (!Array.isArray(value.samples)) {
    return null;
  }
  const samples = value.samples.map((sample) => {
    if (!isRecord(sample)) {
      return null;
    }
    if (
      typeof sample.time !== "number" ||
      !Number.isFinite(sample.time) ||
      typeof sample.value !== "number" ||
      !Number.isFinite(sample.value)
    ) {
      return null;
    }
    return {
      time: sample.time,
      value: sample.value,
      ...(typeof sample.count === "number" && Number.isFinite(sample.count)
        ? { count: sample.count }
        : {}),
      ...(typeof sample.loss === "number" && Number.isFinite(sample.loss)
        ? { loss: sample.loss }
        : {}),
    };
  });
  if (samples.some((sample) => sample == null)) {
    return null;
  }

  const lastValue =
    value.lastValue == null
      ? null
      : typeof value.lastValue === "number" && Number.isFinite(value.lastValue)
        ? value.lastValue
        : undefined;
  const loss =
    value.loss == null
      ? null
      : typeof value.loss === "number" && Number.isFinite(value.loss)
        ? value.loss
        : undefined;
  if (lastValue === undefined || loss === undefined) {
    return null;
  }

  return {
    client: value.client,
    isAssigned: value.isAssigned,
    loadState: "ready",
    lastValue,
    ...(typeof value.metricIntervalMs === "number" &&
    Number.isFinite(value.metricIntervalMs) &&
    value.metricIntervalMs > 0
      ? { metricIntervalMs: value.metricIntervalMs }
      : {}),
    samples: samples as PingOverviewItem["samples"],
    max:
      typeof value.max === "number" && Number.isFinite(value.max) && value.max >= 0
        ? value.max
        : 1,
    loss,
  };
}

export function readPingOverviewCache(
  assignmentKey: string,
): Omit<PingOverviewCachePayload, "version" | "savedAt" | "assignmentKey"> | null {
  if (!assignmentKey || typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(PING_CACHE_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) {
      return null;
    }
    if (
      parsed.version !== 1 ||
      parsed.assignmentKey !== assignmentKey ||
      typeof parsed.savedAt !== "number" ||
      !Number.isFinite(parsed.savedAt) ||
      Date.now() - parsed.savedAt > PING_CACHE_TTL_MS ||
      !Array.isArray(parsed.singleItems) ||
      !Array.isArray(parsed.multiLines)
    ) {
      return null;
    }

    const singleItems: Array<[string, PingOverviewItem]> = [];
    for (const entry of parsed.singleItems) {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string") {
        return null;
      }
      const item = parseCachedPingItem(entry[1]);
      if (!item || item.client !== entry[0]) {
        return null;
      }
      singleItems.push([entry[0], item]);
    }

    const multiLines: Array<[string, HomepagePingLine[]]> = [];
    for (const entry of parsed.multiLines) {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string") {
        return null;
      }
      if (!Array.isArray(entry[1])) {
        return null;
      }
      const lines: HomepagePingLine[] = [];
      for (const line of entry[1]) {
        if (
          !isRecord(line) ||
          typeof line.taskId !== "number" ||
          !Number.isSafeInteger(line.taskId) ||
          line.taskId <= 0
        ) {
          return null;
        }
        if (typeof line.taskName !== "string") {
          return null;
        }
        const item = parseCachedPingItem(line);
        if (!item || item.client !== entry[0]) {
          return null;
        }
        lines.push({ taskId: line.taskId, taskName: line.taskName, ...item });
      }
      multiLines.push([entry[0], lines]);
    }

    return {
      intervalMs:
        typeof parsed.intervalMs === "number" &&
        Number.isFinite(parsed.intervalMs) &&
        parsed.intervalMs > 0
          ? parsed.intervalMs
          : DEFAULT_PING_REFRESH_INTERVAL,
      singleItems,
      multiLines,
    };
  } catch {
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
  if (!result.assignmentKey || typeof window === "undefined") {
    return;
  }
  try {
    const persistable = selectPersistablePingOverview(result);
    if (!persistable) {
      return;
    }
    const payload: PingOverviewCachePayload = {
      version: 1,
      savedAt: Date.now(),
      assignmentKey: result.assignmentKey,
      intervalMs: result.intervalMs,
      ...persistable,
    };
    window.sessionStorage.setItem(PING_CACHE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // 隐私模式或存储配额不足时继续使用内存数据。
  }
}

export function buildPingBuckets(
  ping: Pick<PingOverviewItem, "samples" | "metricIntervalMs">,
  count?: number,
  now = Date.now(),
): PingOverviewBucket[] {
  const totalWindowMs = HOUR_MS;
  const requestedCount = count ?? MAX_VISIBLE_HOMEPAGE_PING_BUCKETS;
  const boundedRequestedCount =
    Number.isFinite(requestedCount) && requestedCount > 0
      ? Math.min(240, Math.max(1, Math.round(requestedCount)))
      : MAX_VISIBLE_HOMEPAGE_PING_BUCKETS;
  const metricIntervalMs =
    typeof ping.metricIntervalMs === "number" &&
    Number.isFinite(ping.metricIntervalMs) &&
    ping.metricIntervalMs > 0
      ? ping.metricIntervalMs
      : 0;
  const resolvedCount = boundedRequestedCount;
  const bucketMs = totalWindowMs / resolvedCount;
  const windowStart = now - totalWindowMs;
  const totals = new Array<number>(resolvedCount).fill(0);
  const losts = new Array<number>(resolvedCount).fill(0);
  const positiveSums = new Array<number>(resolvedCount).fill(0);
  const positiveCounts = new Array<number>(resolvedCount).fill(0);

  const addSampleToBucket = (
    bucketIndex: number,
    sample: PingOverviewItem["samples"][number],
  ) => {
    const { total: sampleCount, lost: sampleLost, valid: sampleValid } =
      resolvePingSampleCounts(sample);

    totals[bucketIndex] += sampleCount;
    losts[bucketIndex] += sampleLost;
    // 聚合点的 value 已由 metric 适配层恢复为“成功样本均值”，这里按 valid count
    // 加权；旧接口/模拟数据没有 count，仍等价于单样本累加。
    if (sample.value >= 0 && sampleValid > 0) {
      positiveSums[bucketIndex] += sample.value * sampleValid;
      positiveCounts[bucketIndex] += sampleValid;
    }
  };

  for (const sample of ping.samples ?? []) {
    if (metricIntervalMs > bucketMs) {
      const sampleEnd = sample.time + metricIntervalMs;
      if (sampleEnd <= windowStart || sample.time > now) {
        continue;
      }

      // 后端时间戳是聚合桶起点。以每个可视 bucket 的中点判断它属于哪个
      // 聚合区间，相当于对粗粒度数据做 sample-and-hold：不会制造规律性空洞，
      // 也不会因为减少 DOM 数量而让不同节点的柱宽不一致。
      for (let index = 0; index < resolvedCount; index += 1) {
        const midpoint = windowStart + (index + 0.5) * bucketMs;
        if (midpoint >= sample.time && midpoint < sampleEnd) {
          addSampleToBucket(index, sample);
        }
      }
      continue;
    }

    let sampleTime = sample.time;
    if (metricIntervalMs > 0) {
      const sampleEnd = sample.time + metricIntervalMs;
      if (sampleEnd <= windowStart || sample.time > now) {
        continue;
      }
      const overlapStart = Math.max(sample.time, windowStart);
      const overlapEnd = Math.min(sampleEnd, now);
      if (overlapEnd < overlapStart) {
        continue;
      }
      sampleTime = overlapStart + (overlapEnd - overlapStart) / 2;
    } else if (sample.time < windowStart || sample.time > now) {
      continue;
    }

    let bucketIndex = Math.floor((sampleTime - windowStart) / bucketMs);
    if (bucketIndex < 0) {
      continue;
    }
    if (bucketIndex >= resolvedCount) {
      bucketIndex = resolvedCount - 1;
    }
    addSampleToBucket(bucketIndex, sample);
  }

  return Array.from({ length: resolvedCount }, (_, index) => {
    const startAt = windowStart + index * bucketMs;
    const endAt = startAt + bucketMs;
    const total = totals[index];
    const lost = Math.round(losts[index]);
    const positiveCount = positiveCounts[index];

    return {
      index,
      value: positiveCount > 0 ? positiveSums[index] / positiveCount : null,
      loss: total > 0 ? (lost / total) * 100 : null,
      total,
      lost,
      startAt,
      endAt,
    };
  });
}
