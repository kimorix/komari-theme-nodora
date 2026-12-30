import { z } from "zod";
import {
  apiGet,
  rpcCall,
  parseArrayLenient,
  warnDegradedOnce,
  type ApiCallOptions,
} from "@/services/http/apiClient";
import {
  loadMetricQueryCapability,
  MetricApiUnavailableError,
  queryPingMetricStatsPayload,
} from "@/services/rpc/metricQuery";
import {
  PingRecordSchema,
  PingTaskSchema,
  type PingRecordsResponse,
  type PingTask,
  type PingTaskStats,
} from "@/types/komari";
import { abortRejectionReason, rethrowIfAborted } from "@/utils/abort";
import { type RequestRange, createRequestRange, DETAIL_METRIC_MAX_POINTS } from "./metricSeries";
import { getPingMetricData, normalizePingMetricStats } from "./pingMetricsApi";
import { derivePingTasks, loadPublicPingTasks } from "./pingTasksApi";
import {
  type RpcRecordsPayload,
  extractRpcRecords,
  resolveRpcRecordCount,
  getRecordsMaxCount,
  RPC_METHOD_GET_RECORDS,
  RpcRecordsSchema,
} from "./recordsPayload";

// Ping 历史与首页概览：优先指标接口，旧后端回退 records。

const PING_RECORDS_PER_HOUR = 240;

const OVERVIEW_PING_MAX_COUNT = 4_000;
const OVERVIEW_METRIC_MAX_POINTS = 24;
// Ping 概览两级查询共用同一预算：metric 主路与 RPC 回落都不得超过它，
// 慢后端挂住概览查询时最长 15 秒即失败走下一级/报错，而不是各挂 30 秒。
const PING_OVERVIEW_TIMEOUT_MS = 15_000;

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

export function prewarmPingOverviewDependencies() {
  void loadMetricQueryCapability().catch(() => undefined);
  void loadPublicPingTasks().catch(() => undefined);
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
