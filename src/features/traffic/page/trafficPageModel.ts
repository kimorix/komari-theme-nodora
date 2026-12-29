import {
  resolveCompareBaseline,
  type CompareBaseline,
} from "@/features/traffic/model/samePeriodCompare";
import type { TodayTrafficStat } from "@/features/traffic/model/trafficStats";
import type { WindowTrafficResult } from "@/features/traffic/model/yesterdayCoverage";
import type { YesterdayStatus } from "@/features/traffic/model/yesterdayStatus";
import type { YesterdaySummary } from "@/features/traffic/model/yesterdaySummary";
import { CLOCK_TIME_FORMATTER } from "@/utils/format";
import type { NodeInfo } from "@/types/komari";

export interface TrafficDetail {
  node: NodeInfo;
  stat: TodayTrafficStat;
  total: number;
  /** 昨日结果；查询中 / 失败 / 该节点缺席时为 null。 */
  yesterday: WindowTrafficResult | null;
  /** 昨日批量查询里该节点失败（有错误标记），与“节点无流量”区分。 */
  yesterdayFailed: boolean;
  /** “较昨日”的对比基线：昨日同时段实测或按进度折算（samePeriodCompare）。 */
  baseline: CompareBaseline;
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

type ResultsByUuid = Record<string, WindowTrafficResult | undefined>;

export interface TrafficDetailInput {
  nodes: readonly NodeInfo[];
  today: readonly TodayTrafficStat[] | undefined;
  yesterday: ResultsByUuid | undefined;
  yesterdayErrors: Record<string, unknown> | undefined;
  samePeriod: ResultsByUuid | undefined;
  /** 今日数据统计到的时刻：对比进度按它算，和今日数值同一时刻，不用分钟时钟。 */
  updatedAt: number;
}

/** 每个节点一行；有采样的在前，再按今日总量从大到小，最后按节点权重。 */
export function buildTrafficDetails(input: TrafficDetailInput): TrafficDetail[] {
  const statByUuid = new Map(input.today?.map((row) => [row.uuid, row] as const));
  return input.nodes
    .map((node) => {
      const stat = statByUuid.get(node.uuid) ?? emptyStat(node.uuid);
      const yesterday = input.yesterday?.[node.uuid] ?? null;
      return {
        node,
        stat,
        total: stat.trafficUp + stat.trafficDown,
        yesterday,
        yesterdayFailed: Boolean(input.yesterdayErrors?.[node.uuid]),
        baseline: resolveCompareBaseline({
          full: yesterday?.stat,
          fullIncomplete: yesterday?.incomplete ?? false,
          samePeriod: input.samePeriod?.[node.uuid],
          nowMs: input.updatedAt,
        }),
      };
    })
    .sort(
      (left, right) =>
        Number(right.stat.hasSamples) - Number(left.stat.hasSamples) ||
        right.total - left.total ||
        left.node.weight - right.node.weight,
    );
}

export type Direction = "up" | "down";

export interface PeakPick {
  node: NodeInfo;
  /** null = 未知（快照没有逐点采样），与 0（实测无峰值）不同。 */
  value: number | null;
  timeMs: number | null;
}

export function peakOf({ node, stat }: TrafficDetail, direction: Direction): PeakPick {
  return direction === "up"
    ? { node, value: stat.peakUp, timeMs: stat.peakUpAt }
    : { node, value: stat.peakDown, timeMs: stat.peakDownAt };
}

function highestPeak(details: readonly TrafficDetail[], direction: Direction): PeakPick | null {
  let best: PeakPick | null = null;
  for (const detail of details) {
    const pick = peakOf(detail, direction);
    if (!best || (pick.value ?? -1) > (best.value ?? -1)) {
      best = pick;
    }
  }
  return best;
}

export interface TodaySummary {
  sampledCount: number;
  totalUp: number;
  totalDown: number;
  peakUp: PeakPick | null;
  peakDown: PeakPick | null;
}

export function summarizeToday(details: readonly TrafficDetail[]): TodaySummary {
  const sampled = details.filter((detail) => detail.stat.hasSamples);
  return {
    sampledCount: sampled.length,
    totalUp: sampled.reduce((sum, { stat }) => sum + stat.trafficUp, 0),
    totalDown: sampled.reduce((sum, { stat }) => sum + stat.trafficDown, 0),
    peakUp: highestPeak(sampled, "up"),
    peakDown: highestPeak(sampled, "down"),
  };
}

export function resolveYesterdayStatus(
  summary: YesterdaySummary,
  query: { isPending: boolean; isError: boolean },
): YesterdayStatus {
  if (summary.sampled > 0) {
    return "ready";
  }
  if (query.isPending) {
    return "pending";
  }
  return query.isError ? "error" : "empty";
}

/** 峰值出现时刻；峰值未知或为 0 时没有时刻可言（旧数据可能残留时间戳）。 */
export function formatPeakTime(timeMs: number | null, value: number | null): string {
  return timeMs != null && value != null && value > 0 ? CLOCK_TIME_FORMATTER.format(timeMs) : "—";
}
