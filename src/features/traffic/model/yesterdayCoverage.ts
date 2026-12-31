import type { LoadRecord, MetricSeriesPoint } from "@/types/komari";
import { isFiniteNumber, isPositiveNumber } from "@/utils/numbers";
import { HOUR_MS, SECOND_MS } from "@/utils/time";
import {
  TRAFFIC_DOWN_METRIC,
  TRAFFIC_UP_METRIC,
  type TrafficMetricSeries,
} from "@/services/metrics/trafficMetrics";
import { recordTimeMs, type TodayTrafficStat } from "./trafficStats";
import {
  SNAPSHOT_COVERAGE_THRESHOLD as COVERAGE_THRESHOLD,
  snapshotMatchesYesterday,
  type YesterdayTopSnapshot,
} from "./yesterdayTopSnapshot";

// 采样间隔缺省值（秒）：快照无逐点间隔、metrics 无 intervalSeconds 时都按 5 分钟一桶估算。
const DEFAULT_INTERVAL_SECONDS = 300;

export interface WindowTrafficResult {
  stat: TodayTrafficStat;
  source: "metrics" | "records" | "snapshot";
  /** 窗口数据是否完整覆盖；false 时 UI 必须标注“数据不完整”，不得按一整天展示。 */
  incomplete: boolean;
}

/**
 * 快照里一个节点的冻结总量转成窗口结果：快照没有峰值与逐点采样，
 * 峰值与采样数置 null（未知），不得用 0 冒充“无峰值”、不得用 coverage×应有
 * 桶数换算冒充真实采样数；不完整按快照 coverage 与昨日流量 95% 阈值判定
 * （快照覆盖率 96–98% 时按 95% 口径算完整）。
 */
export function snapshotWindowResult(
  uuid: string,
  node: YesterdayTopSnapshot["nodes"][number],
): WindowTrafficResult {
  return {
    stat: {
      uuid,
      trafficUp: node.trafficUp,
      trafficDown: node.trafficDown,
      peakUp: null,
      peakUpAt: null,
      peakDown: null,
      peakDownAt: null,
      sampleCount: null,
      hasSamples: node.hasSamples,
    },
    source: "snapshot",
    incomplete: node.coverage < COVERAGE_THRESHOLD,
  };
}

/**
 * 快照能用的条件：快照存在且日期等于服务端时区的昨日（见 snapshotMatchesYesterday：
 * 快照按北京时间冻结，浏览器本地时区与服务端不一致时也不能错过）。满足时返回快照覆盖的节点
 * 结果 + 快照里没有的节点（调用方对这些节点回落 live）；不满足返回 null，
 * 调用方整批回落 live。
 */
export function resolveYesterdayFromSnapshot(
  snapshot: YesterdayTopSnapshot | null,
  uuids: readonly string[],
  nowMs: number,
): { byUuid: Record<string, WindowTrafficResult>; missing: string[] } | null {
  if (!snapshot || !snapshotMatchesYesterday(snapshot, nowMs)) {
    return null;
  }
  const byUuid: Record<string, WindowTrafficResult> = {};
  // 扫一遍快照，只取请求范围内的首条记录，剩余节点交给批量查询补齐。
  const missing = new Set(uuids);
  for (const node of snapshot.nodes) {
    if (missing.delete(node.uuid)) {
      byUuid[node.uuid] = snapshotWindowResult(node.uuid, node);
    }
  }
  return { byUuid, missing: [...missing] };
}

function countCoveredBuckets(
  points: MetricSeriesPoint[],
  startMs: number,
  intervalMs: number,
  expected: number,
): number {
  const buckets = new Set<number>();
  for (const point of points) {
    const bucket = Math.floor((Date.parse(point.time) - startMs) / intervalMs);
    if (point.count > 0 && isFiniteNumber(point.value) && bucket >= 0 && bucket < expected) {
      buckets.add(bucket);
    }
  }
  return buckets.size;
}

/**
 * 昨日流量覆盖率：上、下行各自按流量序列自身的桶宽算应有桶数，取两者中较低的。
 * 任一方向完全没有序列按 0 计（不是跳过）：只有单向数据时整体判不完整。
 * 窗口用实际毫秒数，夏令时切换日按 23 / 25 小时算。
 */
export function metricsCoverageIncomplete(
  series: TrafficMetricSeries[],
  uuid: string,
  startMs: number,
  endMs: number,
  fallbackIntervalSeconds = DEFAULT_INTERVAL_SECONDS,
): boolean {
  const windowMs = endMs - startMs;
  if (windowMs <= 0) {
    return true;
  }
  return [TRAFFIC_UP_METRIC, TRAFFIC_DOWN_METRIC].some((metricKey) => {
    const items = series.filter((item) => item.client === uuid && item.metricKey === metricKey);
    // 优先用流量序列自身的间隔；缺失时才用调用方传的（各序列最大值）。
    const interval =
      items.map((item) => item.intervalSeconds).find(isPositiveNumber) ?? fallbackIntervalSeconds;
    if (items.length === 0 || interval <= 0) {
      return true;
    }
    const intervalMs = interval * SECOND_MS;
    const expected = Math.max(1, Math.round(windowMs / intervalMs));
    const points = items.flatMap((item) => item.points);
    const covered = countCoveredBuckets(points, startMs, intervalMs, expected);
    return covered / expected < COVERAGE_THRESHOLD;
  });
}

/** 5 分钟采样桶：records 是一天约 288 个桶的累计 counter 序列。 */
const RECORDS_BUCKET_MS = DEFAULT_INTERVAL_SECONDS * SECOND_MS;

/**
 * records 口径的覆盖判定：首尾缺口、中段断点超过 1 小时，或整体桶数不足都算不完整；
 * 没有记录是数据缺失，不是“完整零流量”。
 */
export function recordsCoverageIncomplete(
  records: LoadRecord[],
  startMs: number,
  endMs: number,
): boolean {
  const times = records
    .map(recordTimeMs)
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  if (times.length === 0) {
    return true;
  }
  const hasLongGap = times.some((time, index) => index > 0 && time - times[index - 1] > HOUR_MS);
  if (hasLongGap || times[0] > startMs + HOUR_MS || times[times.length - 1] < endMs - HOUR_MS) {
    return true;
  }
  const buckets = new Set(times.map((timeMs) => Math.floor(timeMs / RECORDS_BUCKET_MS)));
  const expected = Math.max(1, Math.round((endMs - startMs) / RECORDS_BUCKET_MS));
  return buckets.size / expected < COVERAGE_THRESHOLD;
}
