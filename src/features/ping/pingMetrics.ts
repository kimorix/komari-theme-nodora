import { clamp, isFiniteNumber, isPositiveNumber } from "@/utils/numbers";
import type { MetricSeriesPoint, PingRecord, PingTask, PingTaskStats } from "@/types/komari";

export const PING_LATENCY_METRIC = "ping.latency_ms";
export const PING_LOSS_METRIC = "ping.loss";

/** Ping 任务默认周期 60 秒：图表间隔回退与旧统计行去重共用。 */
const DEFAULT_PING_INTERVAL_SECONDS = 60;

export interface PingMetricSeries {
  metricKey: string;
  client: string;
  tags: Record<string, string>;
  intervalSeconds?: number;
  points: MetricSeriesPoint[];
}

function parseTaskId(tags: Record<string, string>) {
  const parsed = Number.parseInt(tags.task_id ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function seriesKey(client: string, taskId: number) {
  return `${client}\u0000${taskId}`;
}

export function resolvePingSampleCounts(
  sample: Pick<PingRecord, "value" | "count" | "loss">,
) {
  const total = isPositiveNumber(sample.count) ? Math.max(1, Math.round(sample.count)) : 1;
  const inferredLost = sample.value < 0 ? total : 0;
  const lost = isFiniteNumber(sample.loss)
    ? clamp(Math.round((sample.loss / 100) * total), 0, total)
    : inferredLost;
  return { total, lost, valid: total - lost };
}

/** 返回图表使用的 0–100 丢包百分比；旧 records 数据没有 loss 时由负延迟推导。 */
export function resolvePingRecordLossPercent(record: PingRecord) {
  if (isFiniteNumber(record.loss)) {
    return clamp(record.loss, 0, 100);
  }
  const { total, lost } = resolvePingSampleCounts(record);
  return (lost / total) * 100;
}

function pointTimeKey(time: string) {
  const timestamp = Date.parse(time);
  return Number.isFinite(timestamp) ? String(timestamp) : time;
}

/** 长区间图表必须优先使用后端聚合间隔，而不是原始 Ping 任务周期。 */
export function resolvePingChartInterval(
  metricIntervalSeconds: number | null | undefined,
  taskIntervalSeconds: number | null | undefined,
  fallbackSeconds = DEFAULT_PING_INTERVAL_SECONDS,
) {
  for (const value of [metricIntervalSeconds, taskIntervalSeconds, fallbackSeconds]) {
    if (isPositiveNumber(value)) {
      return value;
    }
  }
  return DEFAULT_PING_INTERVAL_SECONDS;
}

type MetricPoint = PingMetricSeries["points"][number];

/**
 * 合并同一时刻的延迟与丢包。latency 的 rollup 平均值仍把 -1 丢包样本算在分母里；
 * 已知同桶 loss 比例与 count 时可由 `(avgAll * total + lost) / valid` 恢复成功样本均值，
 * 长时间窗口才不会因少量丢包被人为拉低延迟曲线。
 */
function mergeLatencyPoint(
  point: MetricPoint,
  lossPoint: MetricPoint | undefined,
): Pick<PingRecord, "value" | "count" | "loss"> | null {
  const count = Math.max(point.count, lossPoint?.count ?? 0);
  if (count <= 0) {
    return null; // fill_empty 产生的空格，不伪造成丢包。
  }
  const fallbackLossRatio = point.value != null && point.value < 0 ? 1 : 0;
  const lossRatio = clamp(lossPoint?.value ?? fallbackLossRatio, 0, 1);
  const lost = clamp(Math.round(lossRatio * count), 0, count);
  const valid = count - lost;
  const loss = lossRatio * 100;
  if (valid <= 0) {
    return { value: -1, count, loss };
  }
  if (point.value == null) {
    // 有样本但 latency 为 null 只应出现在全丢包桶；防御性地跳过不完整响应。
    return null;
  }
  const value = lost > 0 ? (point.value * count + lost) / valid : point.value;
  return { value, count, loss };
}

/**
 * 将新版 metric API 的 latency/loss 聚合序列还原成旧图表可消费的 PingRecord。
 */
export function mergePingMetricSeries(series: PingMetricSeries[]): PingRecord[] {
  const lossSeries = new Map<string, PingMetricSeries>();
  for (const item of series) {
    if (item.metricKey !== PING_LOSS_METRIC) {
      continue;
    }
    const taskId = parseTaskId(item.tags);
    if (taskId == null || !item.client) {
      continue;
    }
    lossSeries.set(seriesKey(item.client, taskId), item);
  }

  const records: PingRecord[] = [];
  for (const latency of series) {
    if (latency.metricKey !== PING_LATENCY_METRIC) {
      continue;
    }
    const taskId = parseTaskId(latency.tags);
    if (taskId == null || !latency.client) {
      continue;
    }

    const matchingLoss = lossSeries.get(seriesKey(latency.client, taskId));
    const lossByTime = new Map(
      (matchingLoss?.points ?? []).map((point) => [pointTimeKey(point.time), point] as const),
    );

    for (const point of latency.points) {
      const merged = mergeLatencyPoint(point, lossByTime.get(pointTimeKey(point.time)));
      if (merged) {
        records.push({
          task_id: taskId,
          time: point.time,
          client: latency.client,
          ...merged,
        });
      }
    }
  }

  // 预解析时间戳,避免比较器里 O(n log n) 次 Date.parse;不可解析的时间归一到
  // +Infinity(排最后),让比较器满足传递性。
  const decorated = records.map((record) => {
    const timeMs = Date.parse(String(record.time));
    return { record, timeMs: Number.isFinite(timeMs) ? timeMs : Number.POSITIVE_INFINITY };
  });
  decorated.sort((left, right) => {
    if (left.timeMs !== right.timeMs) {
      return left.timeMs - right.timeMs;
    }
    if (left.record.client !== right.record.client) {
      return left.record.client.localeCompare(right.record.client);
    }
    return left.record.task_id - right.record.task_id;
  });
  return decorated.map(({ record }) => record);
}

export function reconcilePingMetricStats(
  stats: PingTaskStats[],
  records: PingRecord[],
): PingTaskStats[] {
  const totals = new Map<
    string,
    { total: number; valid: number; lost: number; latencySum: number }
  >();

  for (const record of records) {
    if (!record.client || !Number.isFinite(record.task_id)) {
      continue;
    }
    const { total: count, lost, valid } = resolvePingSampleCounts(record);
    const key = seriesKey(record.client, record.task_id);
    const current = totals.get(key) ?? {
      total: 0,
      valid: 0,
      lost: 0,
      latencySum: 0,
    };
    current.total += count;
    current.valid += valid;
    current.lost += lost;
    if (record.value >= 0 && valid > 0) {
      current.latencySum += record.value * valid;
    }
    totals.set(key, current);
  }

  return stats.map((stat) => {
    const total = totals.get(seriesKey(stat.client, stat.taskId));
    if (!total || total.total <= 0) {
      return stat;
    }
    return {
      ...stat,
      total: total.total,
      valid: total.valid,
      loss: (total.lost / total.total) * 100,
      avg: total.valid > 0 ? total.latencySum / total.valid : null,
    };
  });
}

/** 把按节点返回的统计行去重成旧 UI 使用的任务清单。 */
export function pingTasksFromMetricStats(stats: PingTaskStats[]): PingTask[] {
  const tasks = new Map<number, PingTask>();
  for (const stat of stats) {
    const existing = tasks.get(stat.taskId);
    if (existing) {
      if (stat.client && !existing.clients.includes(stat.client)) {
        existing.clients.push(stat.client);
      }
      continue;
    }
    tasks.set(stat.taskId, {
      id: stat.taskId,
      interval: stat.interval || DEFAULT_PING_INTERVAL_SECONDS,
      name: stat.name || `任务 #${stat.taskId}`,
      loss: stat.loss,
      clients: stat.client ? [stat.client] : [],
      type: stat.type || "icmp",
      target: "",
      weight: stat.taskId,
    });
  }
  return [...tasks.values()].sort((left, right) => left.id - right.id);
}
