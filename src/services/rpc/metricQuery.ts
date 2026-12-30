import { z } from "zod";
import {
  rpcCall,
  requestDeadline,
  remainingRequestTimeout,
  warnDegradedOnce,
  type ApiCallOptions,
} from "@/services/http/apiClient";
import { getRpc2Client, RpcResponseError } from "./rpc2Client";
import { rethrowIfAborted, waitForSharedRequest } from "@/utils/abort";

// 指标查询接口：先探测后端是否支持（带 TTL 的能力标志），再查询；不支持时由调用方走 records 兼容路径。

const MetricPointSchema = z
  .object({
    time: z.string(),
    value: z.number().nullable().default(null),
    count: z.number().default(0),
  })
  .loose();

export const MetricSeriesSchema = z
  .object({
    metric_key: z.string(),
    entity_id: z.string().default(""),
    tags: z.record(z.string(), z.string()).optional(),
    tag: z.record(z.string(), z.string()).optional(),
    interval_seconds: z.number().default(0),
    points: z.array(MetricPointSchema).default([]),
  })
  .loose();

export const MetricQueryResponseSchema = z
  .object({
    start: z.string().optional(),
    end: z.string().optional(),
    series: z.array(MetricSeriesSchema).default([]),
  })
  .loose();

const PingMetricStatSchema = z
  .object({
    entity_id: z.string().default(""),
    task_id: z.union([z.string(), z.number()]),
    name: z.string().default(""),
    type: z.string().default("icmp"),
    interval: z.number().default(60),
    total: z.number().default(0),
    valid: z.number().default(0),
    loss: z.number().default(0),
    min: z.number().nullable().optional(),
    max: z.number().nullable().optional(),
    avg: z.number().nullable().optional(),
    latest: z.number().nullable().optional(),
    p50: z.number().nullable().optional(),
    p99: z.number().nullable().optional(),
    stddev: z.number().nullable().optional(),
    p99_p50_ratio: z.number().default(0),
  })
  .loose();

export const PingMetricStatsResponseSchema = z
  .object({
    stats: z.array(PingMetricStatSchema).default([]),
  })
  .loose();

const BACKEND_CAPABILITY_TIMEOUT_MS = 5_000;
// RPC 方法名：queryMetrics 两处调用共用（能力探测与正式查询）。
const RPC_METHOD_QUERY_METRICS = "public:queryMetrics";
export class MetricApiUnavailableError extends Error {
  constructor() {
    super("Metric API is unavailable on this server");
    this.name = "MetricApiUnavailableError";
  }
}

let metricQueryApiAvailable: boolean | null = null;
let metricQueryApiAvailableAt = 0;
let metricQueryProbeRequest: Promise<boolean> | null = null;
/** 瞬时探测失败（超时/断网）的时间戳：30 秒内不再重探，不每次花 5 秒。 */
let metricQueryProbeFailedAt = 0;
let pingMetricStatsApiAvailable: boolean | null = null;
let pingMetricStatsApiAvailableAt = 0;
// 能力标志的 TTL：false 不是永久判决——后端升级/恢复后过期重探，不用整页刷新。
const METRIC_QUERY_CAPABILITY_TTL_MS = 5 * 60_000;
const PING_METRIC_STATS_CAPABILITY_TTL_MS = 5 * 60_000;
// 瞬时探测失败的短 TTL：30 秒内直接走兼容路径，不重复花 5 秒探测。
const METRIC_QUERY_PROBE_TRANSIENT_TTL_MS = 30_000;

/**
 * “方法不存在”只认明确信号：JSON-RPC 标准码 -32601，或错误文本明确说
 * 方法本身不存在（method not found / unknown method / no such method 等）。
 * 含 "method not found" 字样的瞬时错误（如超时文案里提到方法名、"unknown error
 * calling method …"）不算——否则一次断网就把能力标志永久置 false。
 * 超时/断网/取消类文本一律先排除。
 */
function isMissingMetricMethod(error: unknown) {
  if (error instanceof RpcResponseError && error.code === -32601) {
    return true;
  }
  if (!(error instanceof Error)) {
    return false;
  }
  const message = error.message;
  if (/timeout|timed out|network|fetch failed|abort|cancel/i.test(message)) {
    return false;
  }
  return /method not found|unknown method|no such method|method\s+\S+\s+(?:is\s+)?not\s+(?:found|registered|supported|implemented)|method\s+\S+\s+does not exist/i.test(
    message,
  );
}

async function probeMetricQueryApi() {
  try {
    // 空参数只触发参数校验，不读取指标数据；除 Method not found 外的 RPC 错误均说明方法存在。
    await getRpc2Client().call(RPC_METHOD_QUERY_METRICS, {}, {
      timeout: BACKEND_CAPABILITY_TIMEOUT_MS,
    });
    return true;
  } catch (error) {
    if (isMissingMetricMethod(error)) {
      return false;
    }
    if (error instanceof RpcResponseError) {
      return true;
    }
    throw error;
  }
}

export function loadMetricQueryCapability() {
  if (metricQueryApiAvailable != null) {
    // false 标志带 TTL：过期后重新探测一次，后端升级/恢复后不用整页刷新。
    if (
      metricQueryApiAvailable === false &&
      metricQueryApiAvailableAt > 0 &&
      Date.now() - metricQueryApiAvailableAt >= METRIC_QUERY_CAPABILITY_TTL_MS
    ) {
      metricQueryApiAvailable = null;
    } else {
      return Promise.resolve(metricQueryApiAvailable);
    }
  }
  if (metricQueryProbeRequest) {
    return metricQueryProbeRequest;
  }
  // 瞬时失败 30 秒内不再重探：直接走兼容路径，不每次调用都花 5 秒探测。
  if (
    metricQueryProbeFailedAt > 0 &&
    Date.now() - metricQueryProbeFailedAt < METRIC_QUERY_PROBE_TRANSIENT_TTL_MS
  ) {
    return Promise.resolve(false);
  }

  metricQueryProbeRequest = probeMetricQueryApi()
    .then((available) => {
      metricQueryApiAvailable = available;
      metricQueryApiAvailableAt = Date.now();
      return available;
    })
    .catch((error) => {
      // 能力探测失败不等于后端没有该接口：瞬时错误（超时/断网）不置 false，
      // 标志保持 null、下次重探；只记失败时间，30 秒内不再重探。
      metricQueryProbeFailedAt = Date.now();
      warnDegradedOnce(
        "metric-capability-probe",
        error instanceof Error
          ? `Metric API 能力探测失败,已使用兼容路径: ${error.message}`
          : "Metric API 能力探测失败,已使用兼容路径",
      );
      return false;
    })
    .finally(() => {
      metricQueryProbeRequest = null;
    });
  return metricQueryProbeRequest;
}

/** Ping 统计接口是否可用：false 标志同样带 5 分钟 TTL，过期重探。 */
function isPingMetricStatsAvailable(): boolean {
  if (
    pingMetricStatsApiAvailable === false &&
    pingMetricStatsApiAvailableAt > 0 &&
    Date.now() - pingMetricStatsApiAvailableAt >= PING_METRIC_STATS_CAPABILITY_TTL_MS
  ) {
    pingMetricStatsApiAvailable = null;
  }
  return pingMetricStatsApiAvailable !== false;
}

export function waitForMetricQueryCapability(options?: ApiCallOptions) {
  return waitForSharedRequest(
    loadMetricQueryCapability(),
    options?.signal,
    options?.timeout,
  );
}

export async function queryPingMetricStatsPayload(
  params: Record<string, unknown>,
  options?: ApiCallOptions,
): Promise<z.output<typeof PingMetricStatsResponseSchema> | null> {
  const deadline = requestDeadline(options?.timeout);
  const metricQueryAvailable = await waitForMetricQueryCapability({
    signal: options?.signal,
    timeout: remainingRequestTimeout(deadline),
  });
  if (!metricQueryAvailable || !isPingMetricStatsAvailable()) {
    return null;
  }

  try {
    return (await rpcCall(
      "public:getPingMetricStats",
      params,
      PingMetricStatsResponseSchema,
      { signal: options?.signal, timeout: remainingRequestTimeout(deadline) },
    )) as z.output<typeof PingMetricStatsResponseSchema>;
  } catch (error) {
    rethrowIfAborted(options?.signal, error);
    if (isMissingMetricMethod(error)) {
      pingMetricStatsApiAvailable = false;
      pingMetricStatsApiAvailableAt = Date.now();
    }
    warnDegradedOnce("ping-stats", "Ping 统计接口失败,已由 records 本地兜底计算");
    return null;
  }
}

export async function queryMetricPayload(
  params: Record<string, unknown>,
  signal?: AbortSignal,
  timeout?: number,
): Promise<z.output<typeof MetricQueryResponseSchema>> {
  const deadline = requestDeadline(timeout);
  const available = await waitForMetricQueryCapability({
    signal,
    timeout: remainingRequestTimeout(deadline),
  });
  if (!available) {
    throw new MetricApiUnavailableError();
  }

  try {
    const payload = await rpcCall(
      RPC_METHOD_QUERY_METRICS,
      params,
      MetricQueryResponseSchema,
      { signal, timeout: remainingRequestTimeout(deadline) },
    );
    return payload as z.output<typeof MetricQueryResponseSchema>;
  } catch (error) {
    rethrowIfAborted(signal, error);
    if (isMissingMetricMethod(error)) {
      metricQueryApiAvailable = false;
      metricQueryApiAvailableAt = Date.now();
      throw new MetricApiUnavailableError();
    }
    throw error;
  }
}
