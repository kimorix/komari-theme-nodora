import type { PingOverviewItem, PingRecord, PingTaskStats } from "@/types/komari";
import { isPositiveNumber } from "@/utils/numbers";
import { SECOND_MS, normalizeEpochMs } from "@/utils/time";
import { resolvePingSampleCounts } from "./pingMetrics";

function toTimestamp(value: string | number) {
  if (typeof value === "number") {
    return normalizeEpochMs(value);
  }
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function groupByClient(records: PingRecord[], taskId: number): Map<string, PingRecord[]> {
  const grouped = new Map<string, PingRecord[]>();
  for (const record of records) {
    if (record.task_id !== taskId || !record.client) {
      continue;
    }
    const current = grouped.get(record.client);
    if (current) {
      current.push(record);
    } else {
      grouped.set(record.client, [record]);
    }
  }
  return grouped;
}

/** 本地推导的丢包率；没有样本时返回 null，不当成 0。 */
function calculateLossPercent(records: PingRecord[]): number | null {
  let total = 0;
  let lost = 0;
  for (const record of records) {
    const counts = resolvePingSampleCounts(record);
    total += counts.total;
    lost += counts.lost;
  }
  return total > 0 ? (lost / total) * 100 : null;
}

function toSample(record: PingRecord): PingOverviewItem["samples"][number] {
  return {
    time: toTimestamp(record.time),
    value: record.value,
    count: typeof record.count === "number" ? record.count : undefined,
    loss: typeof record.loss === "number" ? record.loss : undefined,
  };
}

function buildItem(
  client: string,
  records: PingRecord[],
  serverStats: PingTaskStats | undefined,
  metricIntervalMs: number | undefined,
): PingOverviewItem {
  const sorted = [...records].sort(
    (left, right) => toTimestamp(left.time) - toTimestamp(right.time),
  );
  const latest = sorted.at(-1);
  const latestValue = latest && latest.value >= 0 ? latest.value : null;
  return {
    client,
    isAssigned: true,
    lastValue: serverStats?.latest ?? latestValue,
    metricIntervalMs,
    samples: sorted.map(toSample).filter((sample) => sample.time > 0),
    max: serverStats?.max ?? sorted.reduce((max, record) => Math.max(max, record.value), 1),
    loss: serverStats?.loss ?? calculateLossPercent(records),
  };
}

/** 把一个任务的记录与服务端统计合成每台节点一条；统计优先，缺的用记录推导。 */
export function buildPingOverviewItems(
  taskId: number,
  records: PingRecord[],
  metricStats: PingTaskStats[] = [],
  metricIntervalSeconds?: number,
): Map<string, PingOverviewItem> {
  const metricIntervalMs = isPositiveNumber(metricIntervalSeconds)
    ? metricIntervalSeconds * SECOND_MS
    : undefined;
  const recordsByClient = groupByClient(records, taskId);
  const statsByClient = new Map(
    metricStats
      .filter((stat) => stat.taskId === taskId)
      .map((stat) => [stat.client, stat] as const),
  );
  const clients = new Set([...recordsByClient.keys(), ...statsByClient.keys()]);
  return new Map(
    [...clients].map((client) => [
      client,
      buildItem(
        client,
        recordsByClient.get(client) ?? [],
        statsByClient.get(client),
        metricIntervalMs,
      ),
    ]),
  );
}
