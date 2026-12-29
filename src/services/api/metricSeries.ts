import { z } from "zod";
import {
  requestDeadline,
  remainingRequestTimeout,
  warnDegradedOnce,
} from "@/services/http/apiClient";
import {
  MetricQueryResponseSchema,
  MetricSeriesSchema,
  queryMetricPayload,
} from "@/services/rpc/metricQuery";
import { rethrowIfAborted } from "@/utils/abort";
import { HOUR_MS } from "@/utils/time";
import {
  fillMetricBoundaryGaps,
  getMetricBoundaryRepairRange,
  hasMetricBoundaryGap,
  type MetricBoundaryAggregation,
  type MetricBoundarySeries,
} from "@/features/charts/metricBoundaryRepair";

// 指标查询的公共部分：时间范围、原始点归一化与边界补点。

export interface RequestRange {
  rangeStartMs: number;
  rangeEndMs: number;
}

// 指标聚合方式：load/ping 两处查询共用均值聚合。
export const AVG_AGGREGATION = "avg" as const;

export const DETAIL_METRIC_MAX_POINTS = 500;

export function createRequestRange(hours: number, now = Date.now()): RequestRange {
  const safeHours = Number.isFinite(hours) && hours > 0 ? hours : 1;
  return {
    rangeStartMs: now - safeHours * HOUR_MS,
    rangeEndMs: now,
  };
}

export function getMetricPayloadRange(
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

export type MetricPayloadSeries = z.output<typeof MetricSeriesSchema>;

export function resolveRawPointCount(point: MetricPayloadSeries["points"][number]): number {
  if (point.count > 0) {
    return point.count;
  }
  if (point.value == null) {
    return 0;
  }
  return 1;
}

export function rawMetricPoints(item: MetricPayloadSeries) {
  return item.points.map((point) => ({
    ...point,
    // 支持混合查询的后端可在边界小窗口同时返回 raw 与 rollup；
    // rollup 的 count 是真实样本数，不能强制改成 1。旧后端 raw 点未返回 count 时才回退为 1。
    count: resolveRawPointCount(point),
  }));
}

export async function repairMetricBoundary<T extends MetricBoundarySeries>(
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
