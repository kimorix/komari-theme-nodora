// 流量周期的日期推导，重置标签、当期基线、剩余预测三处共用。
//
// 一律按 Asia/Shanghai 的日历日期算（1.8.970）：服务器上的基线快照脚本按北京时间在
// 重置日种基线，periodStart 是北京时间日期；到期时间多为 UTC 午夜，访客在 UTC 以西时
// 本地日期比北京时间早一天，按本地时区推导的重置日会差一天、与基线对不上，
// 配额行就回退成开机累计。

import { DAY_MS, type DateParts } from "@/utils/time";

export function isResetDay(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 31;
}

/**
 * 相对 today 所在月偏移 monthOffset 个月的重置日。该月没有这一天时取月末：
 * 重置日 31 号在 2 月取月末，下月恢复 31 号。
 */
export function resetDateInMonth(today: DateParts, monthOffset: number, resetDay: number): DateParts {
  // 用 UTC 把年月归一化（偏移后可能跨年），再做月末钳制。
  const first = new Date(Date.UTC(today.year, today.month - 1 + monthOffset, 1));
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { year, month, day: Math.min(resetDay, lastDay) };
}

/** 当前周期起点：最近一次 ≤ 今天的重置日（今天就是重置日时，周期今天重启）。 */
export function resolveCycleStart(today: DateParts, resetDay: number): DateParts {
  const candidate = resetDateInMonth(today, 0, resetDay);
  return candidate.day > today.day ? resetDateInMonth(today, -1, resetDay) : candidate;
}

/** 下个周期起点：下一次严格晚于今天的重置日。 */
export function resolveNextCycleStart(today: DateParts, resetDay: number): DateParts {
  const candidate = resetDateInMonth(today, 0, resetDay);
  return candidate.day > today.day ? candidate : resetDateInMonth(today, 1, resetDay);
}

/** 两个日历日相差的天数（to − from）。按日期算，不受夏令时 23/25 小时影响。 */
export function calendarDaysBetween(from: DateParts, to: DateParts): number {
  const toOrdinal = (parts: DateParts) => Date.UTC(parts.year, parts.month - 1, parts.day);
  return Math.round((toOrdinal(to) - toOrdinal(from)) / DAY_MS);
}

/** 日期写成 YYYY-MM-DD，与基线 periodStart 同格式。 */
export function formatDateParts({ year, month, day }: DateParts): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
