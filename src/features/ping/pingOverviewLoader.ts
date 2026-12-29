import { getPingOverview, getPingOverviewStats } from "@/services/api";
import type { PingTaskStats } from "@/types/komari";
import { withTimeoutSignal } from "@/utils/abort";
import { mapLimit } from "@/utils/mapLimit";
import {
  buildAssignmentKey,
  DEFAULT_PING_REFRESH_INTERVAL,
  normalizeVisibleUuids,
  PING_REQUEST_TIMEOUT_MS,
  type PingOverviewMapResult,
  type PreviousPingOverview,
} from "./pingOverview";
import { PingOverviewAccumulator, type PingOverviewSelection } from "./pingOverviewAccumulator";
import {
  resolveHomepagePingSelections,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingTaskBindings,
} from "./pingTasks";

/** 首页 ping 概览单次刷新的并发请求上限。 */
const PING_OVERVIEW_CONCURRENCY = 8;

export interface PingOverviewRequest {
  hours: number;
  clientUuids: string[];
  bindings: HomepagePingTaskBindings;
  multiTaskIds: number[];
  nodeMultiTaskIds?: HomepageMultiPingNodeTaskIds;
  signal?: AbortSignal;
  /** 上一轮结果；绑定没变时先沿用，刷新期间不闪空。 */
  previous?: PreviousPingOverview;
  loadOverview?: typeof getPingOverview;
  loadStats?: typeof getPingOverviewStats;
  onProgress?: (result: PingOverviewMapResult) => void;
}

function createEmptyResult(): PingOverviewMapResult {
  return {
    assignmentKey: "",
    intervalMs: DEFAULT_PING_REFRESH_INTERVAL,
    singleItems: new Map(),
    multiLines: new Map(),
    successfulTaskIds: [],
    failedTaskIds: [],
    pendingTaskIds: [],
  };
}

/**
 * 拉取首页全部延迟数据。任务逐个到达、逐个经 onProgress 提交；
 * 单个任务失败只影响它自己，最终结果里会列出成功与失败的任务。
 */
export async function buildPingOverviewMap({
  hours,
  clientUuids,
  bindings,
  multiTaskIds,
  nodeMultiTaskIds = {},
  signal,
  previous,
  loadOverview = getPingOverview,
  loadStats,
  onProgress,
}: PingOverviewRequest): Promise<PingOverviewMapResult> {
  const uuids = normalizeVisibleUuids(clientUuids);
  const { singleTaskIdsByClient, multiTaskIdsByClient, requestedTaskIdsByClient } =
    resolveHomepagePingSelections(uuids, bindings, multiTaskIds, nodeMultiTaskIds);
  const taskIds = [...new Set([...requestedTaskIdsByClient.values()].flat())].sort(
    (left, right) => left - right,
  );
  if (taskIds.length === 0) {
    return createEmptyResult();
  }

  const selection: PingOverviewSelection = {
    assignmentKey: [
      `single:${buildAssignmentKey(singleTaskIdsByClient)}`,
      `multi:${buildAssignmentKey(multiTaskIdsByClient)}`,
    ].join("|"),
    taskIds,
    singleTaskIdsByClient,
    multiTaskIdsByClient,
  };
  const accumulator = new PingOverviewAccumulator(selection, previous);
  const emitProgress = () => {
    const changed = accumulator.takeChangedUuids();
    try {
      onProgress?.(accumulator.toResult(changed));
    } catch {
      // 进度订阅者不应改变 overview 请求的最终结果。
    }
  };

  const batchStatsLoader =
    loadStats ?? (loadOverview === getPingOverview ? getPingOverviewStats : null);
  const loadBatchedStats = async () => {
    if (!batchStatsLoader) {
      return;
    }
    let stats: PingTaskStats[];
    try {
      stats = await withTimeoutSignal(
        (requestSignal) =>
          batchStatsLoader(hours, taskIds, { signal: requestSignal, entityIds: uuids }),
        PING_REQUEST_TIMEOUT_MS,
        signal,
      );
    } catch {
      // 批量统计只是补充，取不到就用逐任务记录推导的统计。
      return;
    }
    accumulator.applyBatchedStats(stats);
    emitProgress();
  };

  const loadTask = async (taskId: number) => {
    const entityIds = uuids.filter((uuid) =>
      requestedTaskIdsByClient.get(uuid)?.includes(taskId),
    );
    try {
      // 排队期间已取消的任务不再发请求，按失败处理，与请求途中被取消的结果一致。
      signal?.throwIfAborted();
      const overview = await withTimeoutSignal(
        (requestSignal) =>
          loadOverview(hours, taskId, {
            signal: requestSignal,
            entityIds,
            includeStats: batchStatsLoader == null,
          }),
        PING_REQUEST_TIMEOUT_MS,
        signal,
      );
      accumulator.applyLoaded({ taskId, entityIds, overview });
    } catch {
      accumulator.applyFailure(taskId);
    }
    emitProgress();
  };

  // 先提交占位，首帧和后续轮询都保留固定的柱状区域。
  emitProgress();
  // 不把 signal 交给 mapLimit：取消后排队的任务仍逐个标记失败，结果才完整。
  await Promise.all([
    loadBatchedStats(),
    mapLimit(taskIds, PING_OVERVIEW_CONCURRENCY, loadTask),
  ]);
  return accumulator.toResult();
}
