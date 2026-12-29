/**
 * 流量详情页“较昨日”的同时段口径。
 *
 * 之前拿“今日截至目前”对比“昨日全天”，中午时几乎全是 -90% 以上，没有参考价值。
 * 现在改为对比“昨日 00:00 至昨日同一时刻”：
 * 1. 数据源（Komari metrics）能给出昨日同时段、且覆盖率达标（≥95%）时，直接用实测值（same-period）；
 * 2. 拿不到时（Komari 逐点指标通常只保留约 1 天，昨日 00:00 ~ 同一时刻恰好是已过期的那段；
 *    快照 yesterday-top.json 也只有全天合计），改用“昨日全天 × 昨日同一时刻的时间进度”折算（prorated），
 *    假设昨日流量在一天里均匀分布，所以只作参考，title 里写清口径。
 * 昨日全天数据不完整的节点仍然不进对比（与 summarizeYesterday 的既有规则一致）。
 * 本文件只做纯计算，不依赖运行时区以外的环境；窗口按本地日历算（夏令时日 23/25 小时）。
 */

/** 刚过 0 点时两边都只有几个采样点，百分比剧烈抖动没有意义：不足 30 分钟不给对比。 */
export const MIN_COMPARE_ELAPSED_MS = 30 * 60_000;

export type CompareBasis = "same-period" | "prorated";

export interface TrafficTotalsLike {
  trafficUp: number;
  trafficDown: number;
  hasSamples: boolean;
}

export type CompareBaseline =
  | { status: "ok"; up: number; down: number; basis: CompareBasis }
  | { status: "none"; reason: "missing" | "incomplete" | "too-early" };

/**
 * 昨日同时段窗口：昨日本地 0 点 → 昨日与 nowMs 同一钟点（时:分:秒）。
 * 用日历减一天而不是减 24h，夏令时切换日也落在“同一钟点”；结果钳制在昨日窗口内。
 */
export function yesterdaySamePeriodWindow(nowMs: number): { startMs: number; endMs: number; dayEndMs: number } {
  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  const yStart = new Date(todayStart);
  yStart.setDate(yStart.getDate() - 1);
  const sameClock = new Date(nowMs);
  sameClock.setDate(sameClock.getDate() - 1);
  const startMs = yStart.getTime();
  const dayEndMs = todayStart.getTime();
  const endMs = Math.min(Math.max(sameClock.getTime(), startMs), dayEndMs);
  return { startMs, endMs, dayEndMs };
}

/** 昨日同一时刻在昨日一整天里的进度（0~1）：折算口径的系数。 */
export function yesterdaySamePeriodProgress(nowMs: number): number {
  const { startMs, endMs, dayEndMs } = yesterdaySamePeriodWindow(nowMs);
  const dayMs = dayEndMs - startMs;
  if (dayMs <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, (endMs - startMs) / dayMs));
}

/**
 * 单节点的对比基线（“昨日同时段”的上下行）。
 * - full：昨日全天结果；fullIncomplete 为 true 时不进对比（既有规则）。
 * - samePeriod：昨日同时段的实测结果，拿不到传 null；覆盖不足（incomplete）时视同拿不到。
 * - nowMs：今日数据统计到的时刻（用它算进度，与今日数值同一时刻）。
 */
export function resolveCompareBaseline(input: {
  full: TrafficTotalsLike | null | undefined;
  fullIncomplete: boolean;
  samePeriod: { stat: TrafficTotalsLike; incomplete: boolean } | null | undefined;
  nowMs: number;
}): CompareBaseline {
  const { full, fullIncomplete, samePeriod, nowMs } = input;
  if (!full?.hasSamples) {
    return { status: "none", reason: "missing" };
  }
  if (fullIncomplete) {
    return { status: "none", reason: "incomplete" };
  }
  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  if (nowMs - todayStart.getTime() < MIN_COMPARE_ELAPSED_MS) {
    return { status: "none", reason: "too-early" };
  }
  if (samePeriod && !samePeriod.incomplete && samePeriod.stat.hasSamples) {
    return {
      status: "ok",
      up: samePeriod.stat.trafficUp,
      down: samePeriod.stat.trafficDown,
      basis: "same-period",
    };
  }
  const progress = yesterdaySamePeriodProgress(nowMs);
  return {
    status: "ok",
    up: full.trafficUp * progress,
    down: full.trafficDown * progress,
    basis: "prorated",
  };
}

const CLOCK = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });

/** 口径说明（title / aria-label 的前缀）：说清楚今日截至几点、对比的是哪段昨日数据。 */
export function describeCompareBasis(basis: CompareBasis | "mixed", nowMs: number): string {
  const clock = CLOCK.format(nowMs);
  const head = `今日 00:00–${clock} 对比 昨日 00:00–${clock}`;
  if (basis === "same-period") {
    return `${head}（昨日同时段实测）`;
  }
  if (basis === "prorated") {
    return `${head}（昨日同时段数据已过期，按昨日全天 × 时间进度折算，假设流量均匀分布，仅供参考）`;
  }
  return `${head}（部分节点有昨日同时段实测，其余按昨日全天 × 时间进度折算，仅供参考）`;
}

/**
 * 昨天窗口 = 昨天本地 0 点 → 今天本地 0 点。昨日 0 点按本地日历算，
 * 不用 todayStart - 24h：夏令时切换日的本地日是 23/25 小时，定死 24h 会错位。
 */
export function yesterdayWindow(todayStartMs: number) {
  const prevDay = new Date(todayStartMs - 1);
  prevDay.setHours(0, 0, 0, 0);
  return { startMs: prevDay.getTime(), endMs: todayStartMs };
}
