import { z } from "zod";
import {
  apiGet,
  rpcCall,
  parseArrayLenient,
  warnDegradedOnce,
  type ApiCallOptions,
} from "@/services/http/apiClient";
import { MetricApiUnavailableError, queryMetricPayload } from "@/services/rpc/metricQuery";
import { LoadRecordSchema, type LoadRecordsResponse } from "@/types/komari";
import { rethrowIfAborted } from "@/utils/abort";
import { inferHistoryIntervalSeconds } from "@/services/metrics/historyInterval";
import {
  LOAD_LAST_AGGREGATION,
  LOAD_METRIC_KEYS,
  mergeLoadMetricSeries,
  type LoadMetricSeries,
} from "@/services/metrics/loadMetrics";
import {
  type RequestRange,
  createRequestRange,
  DETAIL_METRIC_MAX_POINTS,
  AVG_AGGREGATION,
  getMetricPayloadRange,
} from "./metricSeries";
import {
  type RpcRecordsPayload,
  extractRpcRecords,
  resolveRpcRecordCount,
  getRecordsMaxCount,
  RPC_METHOD_GET_RECORDS,
  RpcRecordsSchema,
} from "./recordsPayload";

// 负载历史：优先指标接口，旧后端回退 records。

const LOAD_RECORDS_PER_HOUR = 12;

// skipMetricQuery 只有 getLoadRecords 实现(跳过 metric 探测直读 records),
// 不放进通用选项,避免"写了但不生效"的签名。
interface LoadRecordsOptions extends ApiCallOptions {
  skipMetricQuery?: boolean;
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
