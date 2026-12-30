import { appendToGroup } from "@/utils/collections";
import type { LoadRecord, MetricSeriesPoint, NodeTrafficTotals } from "@/types/komari";
import {
  compareTimeMs,
  isUsableMetricPoint,
  pointTimeMs,
} from "@/features/charts/metricBoundaryRepair";
import { normalizeEpochMs } from "@/utils/time";

export const TRAFFIC_UP_METRIC = "traffic.up";
export const TRAFFIC_DOWN_METRIC = "traffic.down";
export const NET_TOTAL_UP_METRIC = "net.total.up";
export const NET_TOTAL_DOWN_METRIC = "net.total.down";
export const RATE_UP_METRIC = "net.out.rate";
export const RATE_DOWN_METRIC = "net.in.rate";

export const TODAY_TRAFFIC_METRIC_KEYS = [
  TRAFFIC_UP_METRIC,
  TRAFFIC_DOWN_METRIC,
  NET_TOTAL_UP_METRIC,
  NET_TOTAL_DOWN_METRIC,
  RATE_UP_METRIC,
  RATE_DOWN_METRIC,
] as const;

export const TODAY_TRAFFIC_AGGREGATION = {
  [TRAFFIC_UP_METRIC]: "sum",
  [TRAFFIC_DOWN_METRIC]: "sum",
  // 累计计数器不能 sum：桶内只能取末值（last），否则同一累计量会被重复加和。
  // 与 loadMetrics.ts 的 LOAD_LAST_AGGREGATION 一致（同一组 net.total 指标），
  // 后端 MetricBoundaryAggregation 本就支持 "last"。
  [NET_TOTAL_UP_METRIC]: "last",
  [NET_TOTAL_DOWN_METRIC]: "last",
  [RATE_UP_METRIC]: "max",
  [RATE_DOWN_METRIC]: "max",
} as const;

export interface TrafficMetricSeries {
  metricKey: string;
  client: string;
  intervalSeconds?: number;
  points: MetricSeriesPoint[];
}

export interface TodayTrafficStat extends NodeTrafficTotals {
  // 峰值与采样数为 null 表示“未知”（如昨日快照只有冻结总量、没有逐点采样），
  // 与 0（实测无峰值/无采样）严格区分：下游展示 null 时显示“—”，不得显示 0。
  peakUp: number | null;
  peakUpAt: number | null;
  peakDown: number | null;
  peakDownAt: number | null;
  sampleCount: number | null;
  hasSamples: boolean;
}

export interface TodayTrafficSample {
  timeMs: number;
  up: number;
  down: number;
}

function emptyStat(uuid: string): TodayTrafficStat {
  return {
    uuid,
    trafficUp: 0,
    trafficDown: 0,
    peakUp: 0,
    peakUpAt: null,
    peakDown: 0,
    peakDownAt: null,
    sampleCount: 0,
    hasSamples: false,
  };
}

interface TimedValue {
  timeMs: number;
  value: number;
}

/** 序列里可用的采样点：空格、负计数和坏时间都去掉，负值按 0 算。 */
function usableValues(series: TrafficMetricSeries): TimedValue[] {
  return series.points
    .filter(isUsableMetricPoint)
    .map((point) => ({ timeMs: pointTimeMs(point), value: Math.max(0, point.value ?? 0) }))
    .filter(({ timeMs }) => Number.isFinite(timeMs));
}

/**
 * 累计计数器的区间增量：按时间升序逐点做 counterDelta，计数器重置时只计回落后的当前值。
 * 绝不能像区间流量那样把点值直接加和。范围内第一个点没有前一点，贡献 0
 * （午夜到首个采样之间不足一个桶，可忽略）。
 */
function sumCounterDeltas(values: TimedValue[]): number {
  const sorted = [...values].sort((left, right) => left.timeMs - right.timeMs);
  let total = 0;
  for (let index = 1; index < sorted.length; index += 1) {
    total += counterDelta(sorted[index].value, sorted[index - 1].value);
  }
  return total;
}

function findPeak(values: TimedValue[]): { peak: number; peakAt: number | null } {
  let peak = 0;
  let peakAt: number | null = null;
  for (const { timeMs, value } of values) {
    if (value > peak) {
      peak = value;
      peakAt = timeMs;
    }
  }
  return { peak, peakAt };
}

function summarizeNodeSeries(uuid: string, series: TrafficMetricSeries[]): TodayTrafficStat {
  const times = new Set<number>();
  const byMetric = new Map<string, TimedValue[]>();
  for (const item of series) {
    const values = usableValues(item);
    values.forEach(({ timeMs }) => times.add(timeMs));
    byMetric.set(item.metricKey, [...(byMetric.get(item.metricKey) ?? []), ...values]);
  }
  if (times.size === 0) {
    return emptyStat(uuid);
  }
  const valuesOf = (metricKey: string) => byMetric.get(metricKey) ?? [];
  const up = findPeak(valuesOf(RATE_UP_METRIC));
  const down = findPeak(valuesOf(RATE_DOWN_METRIC));
  return {
    uuid,
    // traffic.up/down 序列也会拉取（昨日覆盖率判定要用），但总量只认累计计数器。
    trafficUp: sumCounterDeltas(valuesOf(NET_TOTAL_UP_METRIC)),
    trafficDown: sumCounterDeltas(valuesOf(NET_TOTAL_DOWN_METRIC)),
    peakUp: up.peak,
    peakUpAt: up.peakAt,
    peakDown: down.peak,
    peakDownAt: down.peakAt,
    sampleCount: times.size,
    hasSamples: true,
  };
}

export function summarizeTodayTrafficMetrics(
  series: TrafficMetricSeries[],
  uuids: string[],
): TodayTrafficStat[] {
  const seriesByNode = new Map<string, TrafficMetricSeries[]>();
  for (const item of series) {
    appendToGroup(seriesByNode, item.client, item);
  }
  return [...new Set(uuids)].map((uuid) => summarizeNodeSeries(uuid, seriesByNode.get(uuid) ?? []));
}

/** 某节点逐点的上下行速率，最新在前。 */
export function buildTodayTrafficMetricSamples(
  series: TrafficMetricSeries[],
  uuid: string,
): TodayTrafficSample[] {
  const fieldByMetric: Partial<Record<string, "up" | "down">> = {
    [RATE_UP_METRIC]: "up",
    [RATE_DOWN_METRIC]: "down",
  };
  const samples = new Map<number, TodayTrafficSample>();
  for (const item of series) {
    const field = fieldByMetric[item.metricKey];
    if (item.client !== uuid || !field) {
      continue;
    }
    for (const { timeMs, value } of usableValues(item)) {
      const sample = samples.get(timeMs) ?? { timeMs, up: 0, down: 0 };
      samples.set(timeMs, { ...sample, [field]: value });
    }
  }
  return [...samples.values()].sort((left, right) => right.timeMs - left.timeMs);
}

export function recordTimeMs(record: LoadRecord) {
  if (typeof record.time === "number") {
    return normalizeEpochMs(record.time);
  }
  return Date.parse(record.time);
}

/** 给记录逐个挂上 timeMs；本文件两处汇总前处理共用。 */
function recordsWithTimeMs(
  records: LoadRecord[],
): Array<{ record: LoadRecord; timeMs: number }> {
  return records.map((record) => ({ record, timeMs: recordTimeMs(record) }));
}

function counterDelta(current: number, previous: number) {
  if (!Number.isFinite(current) || current < 0) {
    return 0;
  }
  if (!Number.isFinite(previous) || previous < 0) {
    return 0;
  }
  return current >= previous ? current - previous : current;
}

export function summarizeTodayTrafficRecords(
  uuid: string,
  records: LoadRecord[],
  startMs: number,
  endMs: number,
): TodayTrafficStat {
  const stat = emptyStat(uuid);
  const sorted = recordsWithTimeMs(records)
    .filter(({ timeMs }) => Number.isFinite(timeMs) && timeMs <= endMs)
    .sort(compareTimeMs);

  let previous: LoadRecord | null = null;
  for (const item of sorted) {
    const { record, timeMs } = item;
    if (timeMs < startMs) {
      previous = record;
      continue;
    }

    stat.hasSamples = true;
    stat.sampleCount = (stat.sampleCount ?? 0) + 1;
    if (previous) {
      stat.trafficUp += counterDelta(record.net_total_up, previous.net_total_up);
      stat.trafficDown += counterDelta(record.net_total_down, previous.net_total_down);
    }
    const netOut = Number.isFinite(record.net_out) ? record.net_out : 0;
    const netIn = Number.isFinite(record.net_in) ? record.net_in : 0;
    if (netOut > (stat.peakUp ?? 0)) {
      stat.peakUp = Math.max(0, netOut);
      stat.peakUpAt = timeMs;
    }
    if (netIn > (stat.peakDown ?? 0)) {
      stat.peakDown = Math.max(0, netIn);
      stat.peakDownAt = timeMs;
    }
    previous = record;
  }

  return stat;
}

// 本地 0 点：看面板设备的本地时区；今日与昨天窗口共用同一算法。
export function localDayStartMs(now: number): number {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start.getTime();
}

export function buildTodayTrafficRecordSamples(
  records: LoadRecord[],
  startMs: number,
  endMs: number,
): TodayTrafficSample[] {
  return recordsWithTimeMs(records)
    .filter(
      ({ timeMs }) => Number.isFinite(timeMs) && timeMs >= startMs && timeMs <= endMs,
    )
    .map(({ record, timeMs }) => ({
      timeMs,
      up: Math.max(0, Number.isFinite(record.net_out) ? record.net_out : 0),
      down: Math.max(0, Number.isFinite(record.net_in) ? record.net_in : 0),
    }))
    .sort((left, right) => right.timeMs - left.timeMs);
}
