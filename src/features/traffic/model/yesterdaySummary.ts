import type { CompareBaseline, CompareBasis } from "./samePeriodCompare";

/**
 * 流量详情页“今日流量”卡里的昨日汇总与对比口径（从 Traffic.tsx 抽出，便于单测）。
 * 对比只取“今日有采样 + 昨日完整”的节点，两边同一批节点同口径相加；昨日不完整的节点不进对比
 * （避免偏小的昨日把涨幅放大），但仍计入昨日总量，并把名字留给提示框说明是哪几台。
 */
export interface YesterdaySummaryEntry {
  name: string;
  today: { trafficUp: number; trafficDown: number; hasSamples: boolean };
  yesterday: {
    stat: { trafficUp: number; trafficDown: number; hasSamples: boolean };
    incomplete: boolean;
  } | null;
  /**
   * 对比基线（为“昨日同时段”，见 samePeriodCompare.ts）。
   * 传了就按它比（status 为 none 的节点不进对比）；不传沿用旧口径“昨日全天”。
   */
  baseline?: CompareBaseline;
}

export interface YesterdaySummary {
  up: number;
  down: number;
  /** 昨日有采样的节点数。 */
  sampled: number;
  /** 昨日采样不完整的节点名（按传入顺序）。 */
  incompleteNames: string[];
  compare: {
    todayUp: number;
    todayDown: number;
    yesterdayUp: number;
    yesterdayDown: number;
    /** 参与对比的节点数。 */
    nodes: number;
  };
  /** 参与对比的节点各用了哪种口径；全为同时段实测 / 全为折算 / 混用。没有参与节点时为 null。 */
  compareBasis: CompareBasis | "mixed" | null;
}

export function summarizeYesterday(entries: readonly YesterdaySummaryEntry[]): YesterdaySummary {
  let up = 0;
  let down = 0;
  let sampled = 0;
  const incompleteNames: string[] = [];
  const compare = { todayUp: 0, todayDown: 0, yesterdayUp: 0, yesterdayDown: 0, nodes: 0 };
  const bases = new Set<CompareBasis>();
  for (const entry of entries) {
    const stat = entry.yesterday?.stat;
    if (!stat?.hasSamples) {
      continue;
    }
    sampled += 1;
    up += stat.trafficUp;
    down += stat.trafficDown;
    if (entry.yesterday?.incomplete) {
      incompleteNames.push(entry.name);
      continue;
    }
    if (!entry.today.hasSamples) {
      continue;
    }
    let baseUp = stat.trafficUp;
    let baseDown = stat.trafficDown;
    if (entry.baseline) {
      if (entry.baseline.status !== "ok") {
        continue;
      }
      baseUp = entry.baseline.up;
      baseDown = entry.baseline.down;
      bases.add(entry.baseline.basis);
    }
    compare.nodes += 1;
    compare.todayUp += entry.today.trafficUp;
    compare.todayDown += entry.today.trafficDown;
    compare.yesterdayUp += baseUp;
    compare.yesterdayDown += baseDown;
  }
  const [firstBasis = null] = bases;
  const compareBasis = bases.size > 1 ? "mixed" : firstBasis;
  return { up, down, sampled, incompleteNames, compare, compareBasis };
}
