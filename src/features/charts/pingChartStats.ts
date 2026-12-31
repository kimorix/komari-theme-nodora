import type { PingRecord, PingTask, PingTaskStats } from "@/types/komari";
import { resolvePingSampleCounts } from "@/services/metrics/pingMetrics";
import { appendToGroup } from "@/utils/collections";
import { clamp } from "@/utils/numbers";

interface WeightedLatency {
  value: number;
  weight: number;
}

function valueAtWeightedIndex(sorted: WeightedLatency[], index: number) {
  let offset = 0;
  for (const sample of sorted) {
    offset += sample.weight;
    if (index < offset) {
      return sample.value;
    }
  }
  return sorted[sorted.length - 1]?.value ?? null;
}

function percentileFromWeighted(sorted: WeightedLatency[], ratio: number) {
  const total = sorted.reduce((sum, sample) => sum + sample.weight, 0);
  if (total <= 0) {
    return null;
  }
  const index = (total - 1) * ratio;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const lowerValue = valueAtWeightedIndex(sorted, lower);
  const upperValue = valueAtWeightedIndex(sorted, upper);
  if (lowerValue == null || upperValue == null) {
    return null;
  }
  if (lower === upper) {
    return lowerValue;
  }
  const weight = index - lower;
  return lowerValue + (upperValue - lowerValue) * weight;
}

export function summarizePingRecords(records: PingRecord[]) {
  const samples = records.map((record) => ({
    record,
    ...resolvePingSampleCounts(record),
  }));
  const valid = samples
    .filter(({ record, valid: count }) => record.value >= 0 && count > 0)
    .map(({ record, valid: count }) => ({ value: record.value, weight: count }))
    .sort((a, b) => a.value - b.value);
  const total = samples.reduce((sum, sample) => sum + sample.total, 0);
  const lost = samples.reduce((sum, sample) => sum + sample.lost, 0);
  const validCount = valid.reduce((sum, sample) => sum + sample.weight, 0);

  const lastValid = [...samples]
    .reverse()
    .find(({ record, valid: count }) => record.value >= 0 && count > 0);

  return {
    latest: lastValid?.record.value ?? null,
    avg:
      validCount > 0
        ? valid.reduce((sum, sample) => sum + sample.value * sample.weight, 0) / validCount
        : null,
    min: valid[0]?.value ?? null,
    max: valid[valid.length - 1]?.value ?? null,
    p50: percentileFromWeighted(valid, 0.5),
    p99: percentileFromWeighted(valid, 0.99),
    total,
    lost,
    loss: total > 0 ? (lost / total) * 100 : 0,
  };
}

/** 一条线路在所选区间内的统计。 */
export interface PingLineStats {
  latest: number | null;
  avg: number | null;
  min: number | null;
  max: number | null;
  p50: number | null;
  p99: number | null;
  /** 抖动：p99 相对 p50 的倍数。 */
  volatility: number | null;
  total: number;
  loss: number;
}

/** 本地推算抖动时，分母（p50）的上下限，避免极低/极高延迟把倍数放大或压没。 */
const VOLATILITY_BASE_MIN_MS = 10;
const VOLATILITY_BASE_MAX_MS = 50;

function estimateVolatility(p50: number | null, p99: number | null) {
  if (p50 == null || p99 == null) {
    return null;
  }
  return (
    Math.max(0, p99 - p50) / clamp(p50, VOLATILITY_BASE_MIN_MS, VOLATILITY_BASE_MAX_MS)
  );
}

function resolveLineStats(
  task: PingTask,
  records: PingRecord[],
  server: PingTaskStats | undefined,
): PingLineStats {
  if (server) {
    const { latest, avg, min, max, p50, p99, p99P50Ratio, total, loss } = server;
    const volatility = Number.isFinite(p99P50Ratio) ? p99P50Ratio : estimateVolatility(p50, p99);
    return { latest, avg, min, max, p50, p99, volatility, total, loss };
  }
  const { latest, avg, min, max, p50, p99, total, loss } = summarizePingRecords(records);
  return {
    latest,
    avg,
    min,
    max,
    p50,
    p99,
    volatility: estimateVolatility(p50, p99),
    total,
    // 区间内没有样本时用任务自带的丢包率。
    loss: total > 0 ? loss : task.loss,
  };
}

/** 各线路统计：服务端给了就用服务端的，否则按记录本地汇总（排序/分位数不便宜，只在缺时算）。 */
export function buildPingLineStats({
  uuid,
  tasks,
  records,
  serverStats,
}: {
  uuid: string;
  tasks: PingTask[];
  records: PingRecord[];
  serverStats: PingTaskStats[];
}): Map<number, PingLineStats> {
  const recordsByTask = new Map<number, PingRecord[]>();
  for (const record of records) {
    appendToGroup(recordsByTask, record.task_id, record);
  }
  const statsByTask = new Map(
    serverStats
      .filter((stat) => !stat.client || stat.client === uuid)
      .map((stat) => [stat.taskId, stat] as const),
  );
  return new Map(
    tasks.map((task) => [
      task.id,
      resolveLineStats(task, recordsByTask.get(task.id) ?? [], statsByTask.get(task.id)),
    ]),
  );
}
