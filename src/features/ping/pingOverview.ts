// 首页 Ping 总览的共用类型、空值与比较：不碰网络与 React。
// 条目构建见 pingOverviewItems，缓存见 pingOverviewCache，柱图分桶见 pingBuckets。
import type {
  HomepagePingLine,
  PingOverviewBucket,
  PingOverviewItem,
  PingOverviewTaskLoadState,
  PingTaskStats,
} from "@/types/komari";
import {
  HOMEPAGE_MULTI_PING_TASK_COUNT,
  resolveHomepagePingSelections,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingTaskBindings,
} from "./pingTasks";
import type { NodeViewMode } from "@/features/settings/themeSettings";
import { MINUTE_MS, SECOND_MS } from "@/utils/time";

/** 单次刷新的请求超时。 */
export const PING_REQUEST_TIMEOUT_MS = 35_000;
export const DEFAULT_PING_REFRESH_INTERVAL = MINUTE_MS;
const MIN_PING_REFRESH_INTERVAL = 10_000;
const MAX_PING_REFRESH_INTERVAL = 300_000;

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
