import { z } from "zod";
import {
  requestDeadline,
  remainingRequestTimeout,
  warnDegradedOnce,
} from "@/services/http/apiClient";
import {
  MetricApiUnavailableError,
  PingMetricStatsResponseSchema,
  queryMetricPayload,
  queryPingMetricStatsPayload,
  waitForMetricQueryCapability,
} from "@/services/rpc/metricQuery";
import { type PingRecordsResponse, type PingTask, type PingTaskStats } from "@/types/komari";
import { rethrowIfAborted } from "@/utils/abort";
import {
  mergePingMetricSeries,
  pingTasksFromMetricStats,
  reconcilePingMetricStats,
  PING_LATENCY_METRIC,
  PING_LOSS_METRIC,
  type PingMetricSeries,
} from "@/features/ping/pingMetrics";
import {
  createRequestRange,
  AVG_AGGREGATION,
  repairMetricBoundary,
  rawMetricPoints,
  getMetricPayloadRange,
  type MetricPayloadSeries,
} from "./metricSeries";
import { derivePingTasks, loadPublicPingTasks } from "./pingTasksApi";

// Ping 指标查询：延迟与丢包序列、统计、任务名并行获取后合并。

export function normalizePingMetricStats(
  payload: z.output<typeof PingMetricStatsResponseSchema>,
): PingTaskStats[] {
  const out: PingTaskStats[] = [];
  for (const item of payload.stats) {
    const taskId = Number.parseInt(String(item.task_id), 10);
    if (!Number.isFinite(taskId) || taskId <= 0 || !item.entity_id) {
      continue;
    }
    out.push({
      client: item.entity_id,
      taskId,
      name: item.name,
      type: item.type,
      interval: item.interval,
      total: item.total,
      valid: item.valid,
      loss: item.loss,
      min: item.min ?? null,
      max: item.max ?? null,
      avg: item.avg ?? null,
      latest: item.latest ?? null,
      p50: item.p50 ?? null,
      p99: item.p99 ?? null,
      stddev: item.stddev ?? null,
      p99P50Ratio: item.p99_p50_ratio,
    });
  }
  return out;
}

// ping 任务三路取首个非空：显式公开任务 > 统计推导任务 > 记录推导任务。
function resolvePingTasks(
  tasks: PingTask[] | undefined,
  statsTasks: PingTask[],
  records: PingRecordsResponse["records"],
): PingTask[] {
  if (tasks && tasks.length > 0) {
    return tasks;
  }
  if (statsTasks.length > 0) {
    return statsTasks;
  }
  return derivePingTasks(records);
}

interface PingMetricQuery {
  hours: number;
  entityIds?: string[];
  taskId?: number;
  maxPoints: number;
  includeStats?: boolean;
  repairBoundary?: boolean;
  signal?: AbortSignal;
  timeout?: number;
}

const PING_METRIC_KEYS = [PING_LATENCY_METRIC, PING_LOSS_METRIC];

function taskTagFilter(taskId: number | undefined) {
  return taskId != null ? { tags: { task_id: String(taskId) } } : {};
}

/**
 * 延迟丢包序列、统计、任务名三个请求并行，共享一个 AbortController：
 * 任一失败时取消其余两个，不让失败路径多发 1–2 个无用请求；上游取消也联动到三个子请求。
 */
async function fetchPingMetricPayloads(
  { hours, entityIds, taskId, maxPoints, includeStats = false, signal }: PingMetricQuery,
  deadline: ReturnType<typeof requestDeadline>,
) {
  const commonParams = {
    hours,
    ...(entityIds?.length ? { entity_ids: entityIds } : {}),
    ...(taskId != null ? { task_id: taskId } : {}),
    max_points: maxPoints,
  };
  const linked = new AbortController();
  if (signal?.aborted) {
    linked.abort(signal.reason);
  }
  const onUpstreamAbort = () => linked.abort(signal?.reason);
  signal?.addEventListener("abort", onUpstreamAbort, { once: true });
  const requestOptions = {
    signal: linked.signal,
    timeout: remainingRequestTimeout(deadline),
  };
  try {
    const [metricPayload, statsPayload, publicTasks] = await Promise.all([
      queryMetricPayload(
        {
          ...commonParams,
          metric_keys: PING_METRIC_KEYS,
          ...taskTagFilter(taskId),
          aggregation: AVG_AGGREGATION,
          fill_empty: false,
        },
        requestOptions.signal,
        requestOptions.timeout,
      ),
      includeStats ? queryPingMetricStatsPayload(commonParams, requestOptions) : null,
      loadPublicPingTasks(requestOptions).catch((error: unknown) => {
        // 取消不是接口失败：不报降级，也不拿空任务列表继续往下算。
        rethrowIfAborted(linked.signal, error);
        warnDegradedOnce("public-ping-tasks", "公开 Ping 任务列表获取失败,任务名将按 records 推导");
        return null;
      }),
    ]);
    return { metricPayload, statsPayload, publicTasks };
  } catch (error) {
    linked.abort();
    throw error;
  } finally {
    signal?.removeEventListener("abort", onUpstreamAbort);
  }
}

function toPingSeries(item: MetricPayloadSeries): PingMetricSeries {
  return {
    metricKey: item.metric_key,
    client: item.entity_id,
    tags: item.tags ?? item.tag ?? {},
    intervalSeconds: item.interval_seconds,
    points: item.points,
  };
}

/** 只留本次查询涉及的公开任务，并换上统计接口给出的丢包率。 */
function selectPublicTasks(
  publicTasks: PingTask[] | null,
  taskId: number | undefined,
  records: PingRecordsResponse["records"],
  stats: PingTaskStats[],
): PingTask[] | undefined {
  const observedTaskIds = new Set([
    ...records.map((record) => record.task_id),
    ...stats.map((stat) => stat.taskId),
  ]);
  const lossByTask = new Map(stats.map((stat) => [stat.taskId, stat.loss] as const));
  return publicTasks
    ?.filter((task) => (taskId != null ? task.id === taskId : observedTaskIds.has(task.id)))
    .map((task) => ({ ...task, loss: lossByTask.get(task.id) ?? task.loss }));
}

export async function getPingMetricData(
  query: PingMetricQuery,
): Promise<PingRecordsResponse & { taskAssignmentsKnown: boolean }> {
  const { hours, entityIds, taskId, repairBoundary = false, signal } = query;
  const deadline = requestDeadline(query.timeout);
  const metricQueryAvailable = await waitForMetricQueryCapability({
    signal,
    timeout: remainingRequestTimeout(deadline),
  });
  if (!metricQueryAvailable) {
    throw new MetricApiUnavailableError();
  }

  const requestRange = createRequestRange(hours);
  const { metricPayload, statsPayload, publicTasks } = await fetchPingMetricPayloads(
    query,
    deadline,
  );
  let series = metricPayload.series.map(toPingSeries);
  if (repairBoundary && entityIds?.length) {
    series = await repairMetricBoundary(
      series,
      metricPayload,
      requestRange,
      { entity_ids: entityIds, metric_keys: PING_METRIC_KEYS, ...taskTagFilter(taskId) },
      (item, intervalSeconds) => ({
        ...toPingSeries(item),
        intervalSeconds,
        points: rawMetricPoints(item),
      }),
      {},
      signal,
      remainingRequestTimeout(deadline),
    );
  }
  const records = mergePingMetricSeries(series);
  const stats = reconcilePingMetricStats(
    statsPayload ? normalizePingMetricStats(statsPayload) : [],
    records,
  );
  const intervalSeconds = Math.max(0, ...metricPayload.series.map((item) => item.interval_seconds));
  return {
    count: records.length,
    records,
    ...getMetricPayloadRange(metricPayload, requestRange),
    intervalSeconds: intervalSeconds > 0 ? intervalSeconds : undefined,
    taskAssignmentsKnown: publicTasks !== null,
    tasks: resolvePingTasks(
      selectPublicTasks(publicTasks, taskId, records, stats),
      pingTasksFromMetricStats(stats),
      records,
    ),
    stats,
  };
}
