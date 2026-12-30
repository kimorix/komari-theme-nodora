import { appendToGroup } from "@/utils/collections";
import { isFiniteNumber, isPositiveNumber } from "@/utils/numbers";
import type { MetricSeriesPoint } from "@/types/komari";
import { MINUTE_MS, SECOND_MS } from "@/utils/time";

const RAW_RETENTION_MS = 15 * MINUTE_MS;
const COMPACTION_INTERVAL_MS = 5 * MINUTE_MS;
const BOUNDARY_MARGIN_MS = MINUTE_MS;

export interface MetricBoundarySeries {
  metricKey: string;
  client: string;
  tags?: Record<string, string>;
  intervalSeconds?: number;
  points: MetricSeriesPoint[];
}

interface MetricBoundaryRange {
  startMs: number;
  endMs: number;
}

export type MetricBoundaryAggregation = "avg" | "last" | "sum" | "max";

function seriesKey(series: MetricBoundarySeries) {
  const tags = Object.entries(series.tags ?? {}).sort(([left], [right]) =>
    left.localeCompare(right),
  );
  return `${series.metricKey}\u0000${series.client}\u0000${JSON.stringify(tags)}`;
}

/** 序列点的时间戳(毫秒);load / traffic / ping 三处序列共用同一解析。 */
export function pointTimeMs(point: MetricSeriesPoint) {
  return Date.parse(point.time);
}

/** 按时间戳升序：loadMetrics / trafficStats / 本文件三处 `.sort` 共用同一比较器。 */
export function compareTimeMs(
  left: { timeMs: number },
  right: { timeMs: number },
): number {
  return left.timeMs - right.timeMs;
}

/** 给序列点逐个挂上 timeMs；本文件两处聚合前处理共用。 */
function pointsWithTimeMs(
  points: MetricSeriesPoint[],
): Array<{ point: MetricSeriesPoint; timeMs: number }> {
  return points.map((point) => ({ point, timeMs: pointTimeMs(point) }));
}

/** 序列点是否可用作聚合:有有效计数且值为有限数;trafficStats 与 loadMetrics 共用。类型谓词,调用方在守卫后可直接取 number 类型的 value。 */
export function isUsableMetricPoint(
  point: MetricSeriesPoint,
): point is MetricSeriesPoint & { value: number } {
  return point.count > 0 && point.value != null && Number.isFinite(point.value);
}

function overlapsRange(startMs: number, endMs: number, range: MetricBoundaryRange) {
  return startMs < range.endMs && endMs > range.startMs;
}

export function getMetricBoundaryRepairRange(
  rangeStartMs: number,
  rangeEndMs: number,
): MetricBoundaryRange | null {
  if (!Number.isFinite(rangeStartMs) || !Number.isFinite(rangeEndMs)) {
    return null;
  }
  const boundaryMs = rangeEndMs - RAW_RETENTION_MS;
  if (rangeStartMs >= boundaryMs) {
    return null;
  }

  const startMs = Math.max(rangeStartMs, boundaryMs - COMPACTION_INTERVAL_MS);
  const endMs = Math.min(rangeEndMs, boundaryMs + BOUNDARY_MARGIN_MS);
  return endMs > startMs ? { startMs, endMs } : null;
}

/** 相邻点间隔超过 1.5 个采样周期才算断档，容忍时间戳抖动。 */
const GAP_TOLERANCE_INTERVALS = 1.5;

function hasGapInSeries(
  points: MetricSeriesPoint[],
  intervalMs: number,
  range: MetricBoundaryRange,
): boolean {
  const timed = pointsWithTimeMs(points).filter(({ timeMs }) => Number.isFinite(timeMs));
  const emptyInRange = timed.some(
    ({ point, timeMs }) =>
      !isUsableMetricPoint(point) && overlapsRange(timeMs, timeMs + intervalMs, range),
  );
  if (emptyInRange) {
    return true;
  }
  const populatedTimes = timed
    .filter(({ point }) => isUsableMetricPoint(point))
    .map(({ timeMs }) => timeMs)
    .sort((left, right) => left - right);
  return populatedTimes.some((current, index) => {
    const previous = populatedTimes[index - 1];
    return (
      previous !== undefined &&
      current - previous > intervalMs * GAP_TOLERANCE_INTERVALS &&
      overlapsRange(previous + intervalMs, current, range)
    );
  });
}

export function hasMetricBoundaryGap(
  series: MetricBoundarySeries[],
  range: MetricBoundaryRange,
) {
  return series.some((item) => {
    const intervalMs = (item.intervalSeconds ?? 0) * SECOND_MS;
    return isPositiveNumber(intervalMs) && hasGapInSeries(item.points, intervalMs, range);
  });
}

/** 旧后端的 raw 点可能不带 count，按单样本计；混合结果里的 rollup 点保留真实样本数。 */
function sampleWeight(point: MetricSeriesPoint): number {
  return point.count > 0 ? point.count : 1;
}

function aggregateValues(
  points: MetricSeriesPoint[],
  aggregation: MetricBoundaryAggregation,
): number {
  const values = points.map((point) => point.value ?? 0);
  switch (aggregation) {
    case "last":
      return values[values.length - 1];
    case "sum":
      return values.reduce((sum, value) => sum + value, 0);
    case "max":
      return Math.max(...values);
    default: {
      const weights = points.map(sampleWeight);
      const weightedSum = values.reduce((sum, value, index) => sum + value * weights[index], 0);
      return weightedSum / weights.reduce((sum, weight) => sum + weight, 0);
    }
  }
}

function aggregateRawPoints(
  points: MetricSeriesPoint[],
  aggregation: MetricBoundaryAggregation,
): MetricSeriesPoint | null {
  const valid = pointsWithTimeMs(points)
    .filter(({ point, timeMs }) => Number.isFinite(timeMs) && isFiniteNumber(point.value))
    .sort(compareTimeMs)
    .map(({ point }) => point);
  if (valid.length === 0) {
    return null;
  }
  return {
    time: valid[0].time,
    value: aggregateValues(valid, aggregation),
    count: valid.reduce((sum, point) => sum + sampleWeight(point), 0),
  };
}

function groupByBucket(
  points: MetricSeriesPoint[],
  intervalMs: number,
): Map<number, MetricSeriesPoint[]> {
  const buckets = new Map<number, MetricSeriesPoint[]>();
  for (const { point, timeMs } of pointsWithTimeMs(points)) {
    if (Number.isFinite(timeMs)) {
      appendToGroup(buckets, Math.floor(timeMs / intervalMs) * intervalMs, point);
    }
  }
  return buckets;
}

/** 用原始点补上聚合序列里缺失或为空的桶；已有数据的桶不动。 */
function repairSeries<T extends MetricBoundarySeries>(
  aggregate: T | undefined,
  raw: T,
  aggregation: MetricBoundaryAggregation,
): { series: T; repairedSamples: number } {
  const intervalSeconds = aggregate?.intervalSeconds ?? raw.intervalSeconds ?? 0;
  const intervalMs = intervalSeconds * SECOND_MS;
  if (!isPositiveNumber(intervalMs)) {
    return { series: aggregate ?? raw, repairedSamples: 0 };
  }

  const points = [...(aggregate?.points ?? [])];
  const existingBuckets = groupByBucket(points, intervalMs);
  let repairedSamples = 0;
  for (const [bucketMs, rawPoints] of groupByBucket(raw.points, intervalMs)) {
    const existing = existingBuckets.get(bucketMs)?.at(-1);
    const repaired =
      existing && isUsableMetricPoint(existing) ? null : aggregateRawPoints(rawPoints, aggregation);
    if (!repaired) {
      continue;
    }
    const time = existing?.time ?? new Date(bucketMs).toISOString();
    const position = existing ? points.indexOf(existing) : points.length;
    points[position] = { ...repaired, time };
    repairedSamples += repaired.count;
  }

  const orderedPoints = pointsWithTimeMs(points)
    .sort(compareTimeMs)
    .map(({ point }) => point);
  return {
    series: { ...(aggregate ?? raw), intervalSeconds, points: orderedPoints },
    repairedSamples,
  };
}

export function fillMetricBoundaryGaps<T extends MetricBoundarySeries>(
  aggregateSeries: T[],
  rawSeries: T[],
  aggregationByMetric: Partial<Record<string, MetricBoundaryAggregation>> = {},
) {
  const rawBySeries = new Map(rawSeries.map((item) => [seriesKey(item), item] as const));
  const aggregateKeys = new Set(aggregateSeries.map(seriesKey));
  const output: T[] = [];
  let repairedSamples = 0;
  const repairInto = (aggregate: T | undefined, raw: T) => {
    const repaired = repairSeries(aggregate, raw, aggregationByMetric[raw.metricKey] ?? "avg");
    output.push(repaired.series);
    repairedSamples += repaired.repairedSamples;
  };

  for (const aggregate of aggregateSeries) {
    const raw = rawBySeries.get(seriesKey(aggregate));
    if (raw) {
      repairInto(aggregate, raw);
    } else {
      output.push(aggregate);
    }
  }
  for (const raw of rawSeries) {
    if (!aggregateKeys.has(seriesKey(raw))) {
      repairInto(undefined, raw);
    }
  }
  return { series: output, repairedSamples };
}
