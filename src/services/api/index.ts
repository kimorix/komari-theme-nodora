import { z } from "zod";
import {
  apiGet,
  rpcCall,
  parseArrayLenient,
  requestDeadline,
  remainingRequestTimeout,
  warnDegradedOnce,
  DEFAULT_API_TIMEOUT_MS,
  type ApiCallOptions,
} from "@/services/http/apiClient";
import {
  loadMetricQueryCapability,
  MetricApiUnavailableError,
  MetricQueryResponseSchema,
  MetricSeriesSchema,
  PingMetricStatsResponseSchema,
  queryMetricPayload,
  queryPingMetricStatsPayload,
  waitForMetricQueryCapability,
} from "@/services/rpc/metricQuery";
import {
  MeSchema,
  NodeInfoSchema,
  PublicConfigSchema,
  AdminClientSchema,
  LoadRecordSchema,
  PingRecordSchema,
  PingTaskSchema,
  type Me,
  type NodeInfo,
  type PublicConfig,
  type AdminClient,
  type LoadRecordsResponse,
  type PingRecordsResponse,
  type PingTask,
  type PingTaskStats,
} from "@/types/komari";
import { abortRejectionReason, rethrowIfAborted, waitForSharedRequest } from "@/utils/abort";
import { inferHistoryIntervalSeconds } from "@/features/charts/historyRange";
import { HOUR_MS } from "@/utils/time";
import {
  LOAD_LAST_AGGREGATION,
  LOAD_METRIC_KEYS,
  mergeLoadMetricSeries,
  type LoadMetricSeries,
} from "@/features/charts/loadMetrics";
import {
  mergePingMetricSeries,
  pingTasksFromMetricStats,
  reconcilePingMetricStats,
  PING_LATENCY_METRIC,
  PING_LOSS_METRIC,
  type PingMetricSeries,
} from "@/features/ping/pingMetrics";
import {
  fillMetricBoundaryGaps,
  getMetricBoundaryRepairRange,
  hasMetricBoundaryGap,
  type MetricBoundaryAggregation,
  type MetricBoundarySeries,
} from "@/features/charts/metricBoundaryRepair";
import {
  NET_TOTAL_DOWN_METRIC,
  NET_TOTAL_UP_METRIC,
  RATE_DOWN_METRIC,
  RATE_UP_METRIC,
  TODAY_TRAFFIC_AGGREGATION,
  TODAY_TRAFFIC_METRIC_KEYS,
  TRAFFIC_DOWN_METRIC,
  TRAFFIC_UP_METRIC,
  type TrafficMetricSeries,
} from "@/features/traffic/model/trafficStats";

// 对外仍从本文件统一导出，调用方不必关心内部拆分。
export { ApiRequestError, warnDegradedOnce } from "@/services/http/apiClient";
export { MetricApiUnavailableError } from "@/services/rpc/metricQuery";
export { getAdminEntryPath, saveThemeSettings } from "./adminApi";

const RpcRecordsSchema = z
  .object({
    count: z.number().default(0),
    records: z.unknown().optional(),
    tasks: z.unknown().optional(),
  })
  .loose();

const LOAD_RECORDS_PER_HOUR = 12;
const PING_RECORDS_PER_HOUR = 240;
const MAX_RPC_RECORDS = 20_000;
const OVERVIEW_PING_MAX_COUNT = 4_000;
const OVERVIEW_METRIC_MAX_POINTS = 24;
// Ping 概览两级查询共用同一预算：metric 主路与 RPC 回落都不得超过它，
// 慢后端挂住概览查询时最长 15 秒即失败走下一级/报错，而不是各挂 30 秒。
const PING_OVERVIEW_TIMEOUT_MS = 15_000;
const DETAIL_METRIC_MAX_POINTS = 500;
// RPC 方法名：getRecords 三处调用共用（getNodesLatestStatus/getNodes 各 1 次，不提）。
const RPC_METHOD_GET_RECORDS = "common:getRecords";
// 指标聚合方式：load/ping 两处查询共用均值聚合。
const AVG_AGGREGATION = "avg" as const;

interface RpcRecordsPayload {
  count?: number;
  records?: unknown;
  tasks?: unknown;
}

// RPC 返回的 count 不可信（缺失/非数/<=0 时用实际条数兜底）：load 与 ping 两路归一化共用。
function resolveRpcRecordCount(payload: RpcRecordsPayload, records: readonly unknown[]): number {
  const count = payload.count;
  return typeof count === "number" && Number.isFinite(count) && count > 0 ? count : records.length;
}

// ping 记录兜底信封共用的 records/tasks 字段：getPingRecords 与 getPingOverview 的旧接口回退共用。
const PingRecordsTasksShape = {
  records: z.array(PingRecordSchema).default([]),
  tasks: z.array(PingTaskSchema).default([]),
};

interface PingOverviewResponse {
  records: PingRecordsResponse["records"];
  tasks: PingTask[];
  /** tasks 是否来自包含 clients 的公开任务列表；兼容 records 接口不提供该信息。 */
  taskAssignmentsKnown?: boolean;
  rangeStartMs?: number;
  rangeEndMs?: number;
  intervalSeconds?: number;
  stats?: PingTaskStats[];
}

interface RequestRange {
  rangeStartMs: number;
  rangeEndMs: number;
}

// skipMetricQuery 只有 getLoadRecords 实现(跳过 metric 探测直读 records),
// 不放进通用选项,避免"写了但不生效"的签名。
interface LoadRecordsOptions extends ApiCallOptions {
  skipMetricQuery?: boolean;
}

function normalizeRpcLatestStatus(
  payload: unknown,
): Record<string, unknown> {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const maybeRecords = (payload as Record<string, unknown>).records;
    const wrapped = z.record(z.string(), z.unknown()).safeParse(maybeRecords);
    if (wrapped.success) {
      return wrapped.data;
    }
  }

  const direct = z.record(z.string(), z.unknown()).safeParse(payload);
  if (direct.success) {
    return direct.data;
  }

  return {};
}

function getRecordsMaxCount(hours: number, recordsPerHour: number) {
  const safeHours = Number.isFinite(hours) && hours > 0 ? hours : 1;
  return Math.min(
    MAX_RPC_RECORDS,
    Math.max(recordsPerHour, Math.ceil(safeHours * recordsPerHour)),
  );
}

function createRequestRange(hours: number, now = Date.now()): RequestRange {
  const safeHours = Number.isFinite(hours) && hours > 0 ? hours : 1;
  return {
    rangeStartMs: now - safeHours * HOUR_MS,
    rangeEndMs: now,
  };
}

function getMetricPayloadRange(
  payload: z.output<typeof MetricQueryResponseSchema>,
  fallback: RequestRange,
): RequestRange {
  const start = Date.parse(payload.start ?? "");
  const end = Date.parse(payload.end ?? "");
  return {
    rangeStartMs: Number.isFinite(start) ? start : fallback.rangeStartMs,
    rangeEndMs: Number.isFinite(end) ? end : fallback.rangeEndMs,
  };
}

function extractRpcRecords(payload: RpcRecordsPayload, key?: string): unknown[] {
  if (Array.isArray(payload.records)) {
    return payload.records;
  }
  if (!payload.records || typeof payload.records !== "object") {
    return [];
  }

  const recordsByKey = payload.records as Record<string, unknown>;
  if (key && Array.isArray(recordsByKey[key])) {
    return recordsByKey[key];
  }

  return Object.values(recordsByKey).flatMap((value) =>
    Array.isArray(value) ? value : [],
  );
}

function normalizeRpcLoadRecords(
  uuid: string,
  payload: RpcRecordsPayload,
  range?: RequestRange,
): LoadRecordsResponse {
  const records = parseArrayLenient(LoadRecordSchema, extractRpcRecords(payload, uuid));
  return {
    count: resolveRpcRecordCount(payload, records),
    records,
    intervalSeconds: inferHistoryIntervalSeconds(records),
    ...range,
  };
}

function derivePingTasks(records: PingRecordsResponse["records"]): PingTask[] {
  return Array.from(new Set(records.map((record) => record.task_id)))
    .sort((a, b) => a - b)
    .map((id) => ({
      id,
      interval: 60,
      name: `任务 #${id}`,
      loss: 0,
      clients: [],
      type: "icmp",
      target: "",
      weight: id,
    }));
}

function normalizeRpcPingRecords(
  uuid: string,
  payload: RpcRecordsPayload,
  range?: RequestRange,
): PingRecordsResponse {
  const records = parseArrayLenient(PingRecordSchema, extractRpcRecords(payload, uuid));
  const parsedTasks = z.array(PingTaskSchema).safeParse(payload.tasks);
  const tasks = parsedTasks.success ? parsedTasks.data : derivePingTasks(records);
  return {
    count: resolveRpcRecordCount(payload, records),
    records,
    tasks,
    ...range,
  };
}

function normalizeRpcPingOverview(
  payload: RpcRecordsPayload,
  range?: RequestRange,
): PingOverviewResponse {
  const records = parseArrayLenient(PingRecordSchema, extractRpcRecords(payload));
  const parsedTasks = z.array(PingTaskSchema).safeParse(payload.tasks);
  return {
    records,
    tasks: parsedTasks.success ? parsedTasks.data : derivePingTasks(records),
    ...range,
  };
}

let publicPingTasksCache: PingTask[] | null = null;
let publicPingTasksCachedAt = 0;
let publicPingTasksRequest: Promise<PingTask[]> | null = null;

const PUBLIC_PING_TASKS_CACHE_TTL_MS = 60_000;

function requestPublicPingTasks(): Promise<PingTask[]> {
  // 共享请求只用自己的超时，不绑定任何调用方的 signal：先来的一取消，后来的会跟着丢任务名。
  publicPingTasksRequest ??= rpcCall(
    "public:getPublicPingTasks",
    {},
    z.array(PingTaskSchema),
    { timeout: DEFAULT_API_TIMEOUT_MS },
  )
    .then((tasks) => {
      const parsed = tasks as PingTask[];
      // 空数组也缓存 60 秒：之前空结果置 cachedAt=0，每次 Ping 查询都重新 RPC。
      publicPingTasksCache = parsed;
      publicPingTasksCachedAt = Date.now();
      return parsed;
    })
    .finally(() => {
      publicPingTasksRequest = null;
    });
  return publicPingTasksRequest;
}

function loadPublicPingTasks(options?: ApiCallOptions) {
  if (publicPingTasksCache && Date.now() - publicPingTasksCachedAt < PUBLIC_PING_TASKS_CACHE_TTL_MS) {
    return Promise.resolve(publicPingTasksCache);
  }
  return waitForSharedRequest(requestPublicPingTasks(), options?.signal, options?.timeout);
}

export function prewarmPingOverviewDependencies() {
  void loadMetricQueryCapability().catch(() => undefined);
  void loadPublicPingTasks().catch(() => undefined);
}

function normalizePingMetricStats(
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

type MetricPayloadSeries = z.output<typeof MetricSeriesSchema>;

function resolveRawPointCount(point: MetricPayloadSeries["points"][number]): number {
  if (point.count > 0) {
    return point.count;
  }
  if (point.value == null) {
    return 0;
  }
  return 1;
}

function rawMetricPoints(item: MetricPayloadSeries) {
  return item.points.map((point) => ({
    ...point,
    // 支持混合查询的后端可在边界小窗口同时返回 raw 与 rollup；
    // rollup 的 count 是真实样本数，不能强制改成 1。旧后端 raw 点未返回 count 时才回退为 1。
    count: resolveRawPointCount(point),
  }));
}

async function repairMetricBoundary<T extends MetricBoundarySeries>(
  aggregateSeries: T[],
  metricPayload: z.output<typeof MetricQueryResponseSchema>,
  requestRange: RequestRange,
  rawParams: Record<string, unknown>,
  mapRawSeries: (item: MetricPayloadSeries, intervalSeconds: number) => T,
  aggregationByMetric: Partial<Record<string, MetricBoundaryAggregation>> = {},
  signal?: AbortSignal,
  timeout?: number,
) {
  const payloadRange = getMetricPayloadRange(metricPayload, requestRange);
  const repairRange = getMetricBoundaryRepairRange(
    payloadRange.rangeStartMs,
    payloadRange.rangeEndMs,
  );
  if (!repairRange || !hasMetricBoundaryGap(aggregateSeries, repairRange)) {
    return aggregateSeries;
  }

  const deadline = requestDeadline(timeout);
  try {
    const rawPayload = await queryMetricPayload(
      {
        ...rawParams,
        start: new Date(repairRange.startMs).toISOString(),
        end: new Date(repairRange.endMs).toISOString(),
        downsample: false,
        fill_empty: false,
      },
      signal,
      remainingRequestTimeout(deadline),
    );
    const fallbackInterval = Math.max(
      0,
      ...aggregateSeries.map((item) => item.intervalSeconds ?? 0),
    );
    const rawSeries = rawPayload.series.map((item) =>
      mapRawSeries(item, fallbackInterval),
    );
    return fillMetricBoundaryGaps(
      aggregateSeries,
      rawSeries,
      aggregationByMetric,
    ).series;
  } catch (error) {
    rethrowIfAborted(signal, error);
    warnDegradedOnce("boundary-repair", "边界补点查询失败,保留聚合序列(尾部可能缺最新桶)");
    return aggregateSeries;
  }
}

async function getLoadMetricData(
  uuid: string,
  hours: number,
  signal?: AbortSignal,
  timeout?: number,
): Promise<LoadRecordsResponse> {
  const requestRange = createRequestRange(hours);
  const metricPayload = await queryMetricPayload(
    {
      hours,
      entity_ids: [uuid],
      metric_keys: LOAD_METRIC_KEYS,
      max_points: DETAIL_METRIC_MAX_POINTS,
      aggregation: AVG_AGGREGATION,
      aggregation_by_metric: LOAD_LAST_AGGREGATION,
      fill_empty: false,
    },
    signal,
    timeout,
  );
  const series: LoadMetricSeries[] = metricPayload.series.map((item) => ({
    metricKey: item.metric_key,
    client: item.entity_id,
    intervalSeconds: item.interval_seconds,
    points: item.points,
  }));
  const records = mergeLoadMetricSeries(series);
  const intervalSeconds = Math.max(
    0,
    ...metricPayload.series.map((item) => item.interval_seconds),
  );
  return {
    count: records.length,
    records,
    ...getMetricPayloadRange(metricPayload, requestRange),
    intervalSeconds: intervalSeconds > 0 ? intervalSeconds : undefined,
  };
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

async function getPingMetricData({
  hours,
  entityIds,
  taskId,
  maxPoints,
  includeStats = false,
  repairBoundary = false,
  signal,
  timeout,
}: {
  hours: number;
  entityIds?: string[];
  taskId?: number;
  maxPoints: number;
  includeStats?: boolean;
  repairBoundary?: boolean;
  signal?: AbortSignal;
  timeout?: number;
}): Promise<PingRecordsResponse & { taskAssignmentsKnown: boolean }> {
  const deadline = requestDeadline(timeout);
  const metricQueryAvailable = await waitForMetricQueryCapability({
    signal,
    timeout: remainingRequestTimeout(deadline),
  });
  if (!metricQueryAvailable) {
    throw new MetricApiUnavailableError();
  }

  const requestRange = createRequestRange(hours);
  const commonParams = {
    hours,
    ...(entityIds?.length ? { entity_ids: entityIds } : {}),
    ...(taskId != null ? { task_id: taskId } : {}),
    max_points: maxPoints,
  };

  // 三个并行请求共享一个 AbortController：任一失败时取消其余两个，
  // 不让失败路径多发 1–2 个无用请求；上游取消也联动到三个子请求。
  const linked = new AbortController();
  if (signal?.aborted) {
    linked.abort(signal.reason);
  }
  const onUpstreamAbort = () => linked.abort(signal?.reason);
  signal?.addEventListener("abort", onUpstreamAbort, { once: true });
  let metricPayload: z.output<typeof MetricQueryResponseSchema>;
  let statsPayload: z.output<typeof PingMetricStatsResponseSchema> | null;
  let publicTasks: PingTask[] | null;
  try {
    const statsRequest = includeStats
      ? queryPingMetricStatsPayload(commonParams, {
          signal: linked.signal,
          timeout: remainingRequestTimeout(deadline),
        })
      : Promise.resolve(null);
    [metricPayload, statsPayload, publicTasks] = await Promise.all([
      queryMetricPayload(
        {
          ...commonParams,
          metric_keys: [PING_LATENCY_METRIC, PING_LOSS_METRIC],
          ...(taskId != null ? { tags: { task_id: String(taskId) } } : {}),
          aggregation: AVG_AGGREGATION,
          fill_empty: false,
        },
        linked.signal,
        remainingRequestTimeout(deadline),
      ),
      statsRequest,
      loadPublicPingTasks({
        signal: linked.signal,
        timeout: remainingRequestTimeout(deadline),
      }).catch((error: unknown) => {
        // 取消不是接口失败：不报降级，也不拿空任务列表继续往下算。
        rethrowIfAborted(linked.signal, error);
        warnDegradedOnce("public-ping-tasks", "公开 Ping 任务列表获取失败,任务名将按 records 推导");
        return null;
      }),
    ]);
  } catch (error) {
    linked.abort();
    throw error;
  } finally {
    signal?.removeEventListener("abort", onUpstreamAbort);
  }
  let series: PingMetricSeries[] = metricPayload.series.map((item) => ({
    metricKey: item.metric_key,
    client: item.entity_id,
    tags: item.tags ?? item.tag ?? {},
    intervalSeconds: item.interval_seconds,
    points: item.points,
  }));
  if (repairBoundary && entityIds?.length) {
    series = await repairMetricBoundary(
      series,
      metricPayload,
      requestRange,
      {
        entity_ids: entityIds,
        metric_keys: [PING_LATENCY_METRIC, PING_LOSS_METRIC],
        ...(taskId != null ? { tags: { task_id: String(taskId) } } : {}),
      },
      (item, intervalSeconds) => ({
        metricKey: item.metric_key,
        client: item.entity_id,
        tags: item.tags ?? item.tag ?? {},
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
  const intervalSeconds = Math.max(
    0,
    ...metricPayload.series.map((item) => item.interval_seconds),
  );
  const observedTaskIds = new Set([
    ...records.map((record) => record.task_id),
    ...stats.map((stat) => stat.taskId),
  ]);
  const statByTask = new Map(stats.map((stat) => [stat.taskId, stat] as const));
  const tasks = publicTasks
    ?.filter((task) =>
      taskId != null ? task.id === taskId : observedTaskIds.has(task.id),
    )
    .map((task) => ({
      ...task,
      loss: statByTask.get(task.id)?.loss ?? task.loss,
    }));
  const statsTasks = pingTasksFromMetricStats(stats);
  return {
    count: records.length,
    records,
    ...getMetricPayloadRange(metricPayload, requestRange),
    intervalSeconds: intervalSeconds > 0 ? intervalSeconds : undefined,
    taskAssignmentsKnown: publicTasks !== null,
    tasks: resolvePingTasks(tasks, statsTasks, records),
    stats,
  };
}

export async function getMe(options?: ApiCallOptions): Promise<Me> {
  // 必须 cast:zod `.loose()` schema 经 apiGet 推断出的是 input 类型(默认字段
  // 变可选),这里要重新收窄回来。
  return (await apiGet("/api/me", MeSchema, options)) as Me;
}

export async function getPublic(options?: ApiCallOptions): Promise<PublicConfig> {
  return (await apiGet("/api/public", PublicConfigSchema, options)) as PublicConfig;
}

export async function getNodesLatestStatus(
  uuids?: string[],
  options?: { timeout?: number; signal?: AbortSignal },
): Promise<Record<string, unknown>> {
  const payload = await rpcCall(
    "common:getNodesLatestStatus",
    uuids && uuids.length > 0 ? { uuids } : {},
    z.unknown(),
    options,
  );
  return normalizeRpcLatestStatus(payload);
}

export async function getNodes(options?: ApiCallOptions): Promise<NodeInfo[]> {
  // 走 common:getNodes（RPC2）：它按 SendIpAddrToGuest 设置下发 ipv4/ipv6（管理员全量 /
  // 访客打码），所以前端能显示 V4/V6；/api/nodes 则永远抹掉 IP，拿不到。
  try {
    const map = await rpcCall(
      "common:getNodes",
      {},
      z.record(z.string(), z.unknown()),
      options,
    );
    // 逐条解析(与 parseArrayLenient 同口径):单个坏条目只丢它自己,不让整表抛错、
    // 回退到不含 IP 的 /api/nodes(那样所有节点的 V4/V6 标签都会消失)。
    // 全部条目都坏时才当作 RPC 不可用,走下面的兜底。
    const entries = Object.values(map);
    const nodes = parseArrayLenient(NodeInfoSchema, entries) as NodeInfo[];
    if (entries.length > 0 && nodes.length === 0) {
      throw new Error("Schema mismatch on rpc:common:getNodes: no valid node entry");
    }
    return nodes;
  } catch (error) {
    rethrowIfAborted(options?.signal, error);
    // RPC 不可用时兜底回旧的 HTTP 接口（拿不到 IP，但节点列表照常加载）。
    // 提示一次：此时卡片不会有 V4/V6 标签，便于排查“标签消失”。
    warnDegradedOnce("nodes-rpc", "common:getNodes 不可用,已回退 /api/nodes(不含 IP,V4/V6 标签不显示)");
    return (await apiGet("/api/nodes", z.array(NodeInfoSchema), options)) as NodeInfo[];
  }
}

export async function getAdminClients(options?: ApiCallOptions): Promise<AdminClient[]> {
  return (await apiGet("/api/admin/client/list", z.array(AdminClientSchema), options)) as AdminClient[];
}

export async function getLoadRecords(
  uuid: string,
  hours = 6,
  options?: LoadRecordsOptions,
): Promise<LoadRecordsResponse> {
  const requestRange = createRequestRange(hours);
  if (!options?.skipMetricQuery) {
    try {
      return await getLoadMetricData(uuid, hours, options?.signal, options?.timeout);
    } catch (error) {
      rethrowIfAborted(options?.signal, error);
      // 旧版后端没有 public metric API，或新接口暂时失败时回退兼容记录接口。
      warnDegradedOnce(
        "load-records",
        error instanceof MetricApiUnavailableError
          ? "检测到旧版后端,负载数据已使用兼容 records 接口"
          : "负载 metrics 查询异常,已回退兼容 records 接口",
      );
    }
  }

  try {
    const maxCount = getRecordsMaxCount(hours, LOAD_RECORDS_PER_HOUR);
    const payload = await rpcCall(
      RPC_METHOD_GET_RECORDS,
      {
        uuid,
        hours,
        type: "load",
        maxCount,
      },
      RpcRecordsSchema,
      { signal: options?.signal, timeout: options?.timeout },
    );
    return normalizeRpcLoadRecords(uuid, payload, requestRange);
  } catch (error) {
    rethrowIfAborted(options?.signal, error);
    const legacy = (await apiGet(
      `/api/records/load?${new URLSearchParams({ uuid, hours: String(hours) })}`,
      z.object({
        count: z.number().default(0),
        records: z.array(LoadRecordSchema).default([]),
      }),
      { signal: options?.signal, timeout: options?.timeout },
    )) as LoadRecordsResponse;
    return {
      ...legacy,
      ...requestRange,
      intervalSeconds: inferHistoryIntervalSeconds(legacy.records),
    };
  }
}

interface TodayTrafficMetricResponse {
  series: TrafficMetricSeries[];
  rangeStartMs: number;
  rangeEndMs: number;
  intervalSeconds?: number;
}

/**
 * 查询浏览器本地“今天”的流量增量与上下行采样峰值。服务端按 5 分钟左右聚合，
 * 速率使用 max；流量总量不再对 traffic.up/down 的 5 分钟增量求和（突发流量会
 * 大幅少记），改为对 net.total.up/down
 * 累计计数器（聚合 last）逐点做 counterDelta 求和，与 records 回退路径同口径。
 * traffic.up/down 仍会拉取（昨日覆盖率判定要用），前端汇总时不再用它算总量。
 */
export async function getTodayTrafficMetrics(
  entityIds: string[],
  startMs: number,
  endMs: number,
  options?: ApiCallOptions,
): Promise<TodayTrafficMetricResponse> {
  if (entityIds.length === 0) {
    return { series: [], rangeStartMs: startMs, rangeEndMs: endMs };
  }

  const fiveMinutesMs = 5 * 60 * 1000;
  const deadline = requestDeadline(options?.timeout);
  const maxPoints = Math.max(1, Math.ceil((endMs - startMs) / fiveMinutesMs));
  // 总量与速率同用 5 分钟桶：此前总量只取 12 点（约一小时一桶），当前小时
  // 未封口的桶不计入汇总，突发流量要等整点后才出现在今日总量里。
  const totalMaxPoints = maxPoints;
  const requestRange = { rangeStartMs: startMs, rangeEndMs: endMs };
  const metricPayload = await queryMetricPayload(
    {
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      entity_ids: entityIds,
      metric_keys: TODAY_TRAFFIC_METRIC_KEYS,
      max_points: maxPoints,
      max_points_by_metric: {
        [TRAFFIC_UP_METRIC]: totalMaxPoints,
        [TRAFFIC_DOWN_METRIC]: totalMaxPoints,
        [NET_TOTAL_UP_METRIC]: totalMaxPoints,
        [NET_TOTAL_DOWN_METRIC]: totalMaxPoints,
        [RATE_UP_METRIC]: maxPoints,
        [RATE_DOWN_METRIC]: maxPoints,
      },
      aggregation_by_metric: TODAY_TRAFFIC_AGGREGATION,
      fill_empty: false,
    },
    options?.signal,
    remainingRequestTimeout(deadline),
  );
  let series: TrafficMetricSeries[] = metricPayload.series.map((item) => ({
    metricKey: item.metric_key,
    client: item.entity_id,
    intervalSeconds: item.interval_seconds,
    points: item.points,
  }));
  series = await repairMetricBoundary(
    series,
    metricPayload,
    requestRange,
    {
      entity_ids: entityIds,
      metric_keys: TODAY_TRAFFIC_METRIC_KEYS,
    },
    (item, intervalSeconds) => ({
      metricKey: item.metric_key,
      client: item.entity_id,
      intervalSeconds,
      points: rawMetricPoints(item),
    }),
    TODAY_TRAFFIC_AGGREGATION,
    options?.signal,
    remainingRequestTimeout(deadline),
  );
  const intervalSeconds = Math.max(0, ...series.map((item) => item.intervalSeconds ?? 0));
  return {
    series,
    ...getMetricPayloadRange(metricPayload, requestRange),
    intervalSeconds: intervalSeconds > 0 ? intervalSeconds : undefined,
  };
}

export async function getPingRecords(
  uuid: string,
  hours = 6,
  options?: ApiCallOptions,
): Promise<PingRecordsResponse> {
  const requestRange = createRequestRange(hours);
  try {
    // includeStats:records 与 stats 并行走同一次调用链,省掉实例页单独的 stats 往返;
    // stats 子请求失败会被内部吞掉,由 records 本地兜底,不影响图表主路径。
    return await getPingMetricData({
      hours,
      entityIds: [uuid],
      maxPoints: DETAIL_METRIC_MAX_POINTS,
      includeStats: true,
      signal: options?.signal,
      timeout: options?.timeout,
    });
  } catch (error) {
    rethrowIfAborted(options?.signal, error);
    // 旧版后端没有 public metric API，或新版接口暂时失败时回退兼容记录接口。
    warnDegradedOnce(
      "ping-records",
      error instanceof MetricApiUnavailableError
        ? "检测到旧版后端,Ping 数据已使用兼容 records 接口"
        : "Ping metrics 查询异常,已回退兼容 records 接口",
    );
  }

  try {
    const maxCount = getRecordsMaxCount(hours, PING_RECORDS_PER_HOUR);
    const payload = await rpcCall(
      RPC_METHOD_GET_RECORDS,
      {
        uuid,
        hours,
        type: "ping",
        maxCount,
      },
      RpcRecordsSchema,
      options,
    );
    return normalizeRpcPingRecords(uuid, payload, requestRange);
  } catch (error) {
    rethrowIfAborted(options?.signal, error);
    const legacy = (await apiGet(
      `/api/records/ping?${new URLSearchParams({ uuid, hours: String(hours) })}`,
      z.object({
        count: z.number().default(0),
        ...PingRecordsTasksShape,
      }),
      options,
    )) as PingRecordsResponse;
    return {
      ...legacy,
      ...requestRange,
    };
  }
}

export async function getAdminPingTasks(options?: ApiCallOptions): Promise<PingTask[]> {
  return (await apiGet("/api/admin/ping", z.array(PingTaskSchema), options)) as PingTask[];
}

export async function getPingOverviewStats(
  hours: number,
  taskIds: number[],
  options?: ApiCallOptions & { entityIds?: string[] },
): Promise<PingTaskStats[]> {
  const normalizedTaskIds = Array.from(
    new Set(taskIds.filter((taskId) => Number.isInteger(taskId) && taskId > 0)),
  ).sort((left, right) => left - right);
  if (normalizedTaskIds.length === 0) {
    return [];
  }

  const payload = await queryPingMetricStatsPayload(
    {
      hours,
      task_ids: normalizedTaskIds,
      ...(options?.entityIds?.length ? { entity_ids: options.entityIds } : {}),
      max_points: OVERVIEW_METRIC_MAX_POINTS,
    },
    { signal: options?.signal, timeout: options?.timeout },
  );
  return payload ? normalizePingMetricStats(payload) : [];
}

export async function getPingOverview(
  hours = 1,
  taskId?: number,
  options?: { signal?: AbortSignal; entityIds?: string[]; includeStats?: boolean; timeout?: number },
): Promise<PingOverviewResponse> {
  const requestRange = createRequestRange(hours);
  const timeout = options?.timeout ?? PING_OVERVIEW_TIMEOUT_MS;
  try {
    return await getPingMetricData({
      hours,
      entityIds: options?.entityIds,
      taskId,
      maxPoints: OVERVIEW_METRIC_MAX_POINTS,
      includeStats: options?.includeStats ?? true,
      repairBoundary: true,
      signal: options?.signal,
      timeout,
    });
  } catch (error) {
    rethrowIfAborted(options?.signal, error);
    // 旧版后端没有 public metric API 时继续走原有记录接口。
    warnDegradedOnce(
      "ping-overview",
      error instanceof MetricApiUnavailableError
        ? "检测到旧版后端,Ping 概览已使用兼容 records 接口"
        : "Ping overview metrics 查询异常,已回退兼容 records 接口",
    );
  }

  try {
    const payload = await rpcCall(
      RPC_METHOD_GET_RECORDS,
      {
        hours,
        type: "ping",
        ...(taskId != null ? { task_id: taskId } : {}),
        maxCount: OVERVIEW_PING_MAX_COUNT,
      },
      RpcRecordsSchema,
      { signal: options?.signal, timeout },
    );
    return normalizeRpcPingOverview(payload, requestRange);
  } catch {
    // 先判取消再判参数,避免把 abort 误报成缺 task_id。
    if (options?.signal?.aborted) {
      throw abortRejectionReason(options.signal);
    }

    // taskId 为空的是聚合视图（概览页无单个任务）：HTTP /api/records/ping 不依赖
    // 单个 task_id，同样可以回落；只有 HTTP 回落也失败时才抛错。
    const params = new URLSearchParams({ hours: String(hours) });
    if (taskId != null) {
      params.set("task_id", String(taskId));
    }
    const data = await apiGet(
      `/api/records/ping?${params}`,
      z.object({
        ...PingRecordsTasksShape,
      }),
      { signal: options?.signal },
    );
    return {
      records: data.records,
      tasks: data.tasks,
      ...requestRange,
    } as PingOverviewResponse;
  }
}
