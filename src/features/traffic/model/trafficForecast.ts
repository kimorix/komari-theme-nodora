// 流量额度「预计剩余」的预测：按本周期已用 / 已过天数算日均，预测周期结束时的剩余。
// 日均口径与配额条一致——已用按节点的 traffic_limit_type 算（见 utils/traffic 的
// resolveTrafficUsage），剩余也是同一口径，避免预测与配额条各说各话。

import { shanghaiDateParts } from "@/utils/time";
import {
  calendarDaysBetween,
  isResetDay,
  resolveCycleStart,
  resolveNextCycleStart,
} from "./trafficCycle";

interface TrafficCycleProgress {
  /** 本周期已过天数（重置日当天为 0）。 */
  elapsedDays: number;
  /** 距下次重置的天数（重置日当天为 0）。 */
  daysLeft: number;
  /** 本周期总天数。 */
  cycleDays: number;
}

interface TrafficForecast {
  /** 预测的周期结束剩余量（字节，已截到 ≥ 0）。 */
  estimateBytes: number;
  /** 日均用量（字节/天）。 */
  dailyAvgBytes: number;
  /** 日均的样本天数（= 已过天数，周期首日按 1 天计）。 */
  sampleDays: number;
}

/**
 * 从每月重置日推导本周期进度。resetDay 取 TrafficResetDisplay.day（已校验的 1–31）。
 * 周期起点 = 最近一次 ≤ 今天的重置日（今天就是重置日时，周期今天重启，已过 0 天），
 * 周期终点 = 下一次 > 今天的重置日。注意与 getTrafficResetDisplay 的区别：
 * 后者当天显示「今日重置」（终点取今天），这里算预测需要的是严格在今天之后的终点。
 */
export function getTrafficCycleProgress(
  resetDay: number,
  now: number,
): TrafficCycleProgress | null {
  if (!isResetDay(resetDay) || !Number.isFinite(now)) {
    return null;
  }
  const today = shanghaiDateParts(now);
  const elapsedDays = calendarDaysBetween(resolveCycleStart(today, resetDay), today);
  const daysLeft = calendarDaysBetween(today, resolveNextCycleStart(today, resetDay));
  return { elapsedDays, daysLeft, cycleDays: elapsedDays + daysLeft };
}

/**
 * 预测周期结束时的剩余量。返回 null 表示无法预测（不限量、周期今天结束、
 * 或本周期尚无用量，算不出日均），调用方应省略该行而不是编一个数。
 * 周期首日已过天数为 0 时，按 1 天样本计（今天的用量就是第一个样本），
 * 标签如实写「按近 1 天日均」，不假装样本充足。
 */
export function estimateRemainingTraffic(args: {
  /** 当前剩余量（字节，与配额条同一口径）。 */
  remaining: number;
  /** 本周期已用量（字节，与配额条同一口径）。 */
  used: number;
  unlimited: boolean;
  elapsedDays: number;
  daysLeft: number;
}): TrafficForecast | null {
  const { remaining, used, unlimited, elapsedDays, daysLeft } = args;
  if (unlimited) {
    return null;
  }
  if (!Number.isFinite(remaining) || !Number.isFinite(used)) {
    return null;
  }
  if (remaining < 0 || used <= 0) {
    return null;
  }
  if (daysLeft <= 0) {
    return null;
  }
  const sampleDays = Math.max(1, elapsedDays);
  const dailyAvgBytes = used / sampleDays;
  return {
    estimateBytes: Math.max(0, remaining - dailyAvgBytes * daysLeft),
    dailyAvgBytes,
    sampleDays,
  };
}
