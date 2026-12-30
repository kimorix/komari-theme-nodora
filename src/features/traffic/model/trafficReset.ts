import { LONG_TERM_EXPIRE_DAYS, resolveExpireTimestamp } from "@/utils/format";
import { DAY_MS, shanghaiDateParts } from "@/utils/time";
import {
  calendarDaysBetween,
  formatDateParts,
  isResetDay,
  resetDateInMonth,
} from "./trafficCycle";

export interface TrafficResetDisplay {
  label: string;
  title: string;
  day: number;
  date: string;
}

export function normalizeTrafficResetDays(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  // 固定键序，避免同一份配置因编辑顺序不同被误判为未保存。
  return Object.fromEntries(
    Object.entries(value)
      .filter(([uuid, day]) => uuid.trim() !== "" && isResetDay(day))
      .sort(([left], [right]) => left.localeCompare(right)),
  );
}

/** 只推导月度重置计划，不改变流量计数；日期口径为 Asia/Shanghai（见 trafficCycle.ts）。 */
export function getTrafficResetDisplay(
  expiredAt: string | number | null | undefined,
  now: number,
  customDay?: number,
): TrafficResetDisplay | null {
  if (!Number.isFinite(now)) {
    return null;
  }
  const custom = isResetDay(customDay);
  let day: number;
  if (custom) {
    day = customDay;
  } else {
    const timestamp = resolveExpireTimestamp(expiredAt);
    if (timestamp == null || (timestamp - now) / DAY_MS > LONG_TERM_EXPIRE_DAYS) {
      return null;
    }
    day = shanghaiDateParts(timestamp).day;
  }

  const today = shanghaiDateParts(now);
  let next = resetDateInMonth(today, 0, day);
  // 当天整天显示“今日重置”，次日再滚动至下一月。
  if (next.day < today.day) {
    next = resetDateInMonth(today, 1, day);
  }
  const days = calendarDaysBetween(today, next);
  const dateLabel = formatDateParts(next);
  return {
    day,
    date: dateLabel,
    label: days === 0 ? "今日重置" : `${days}天后重置`,
    title: `流量重置日：${dateLabel} · ${custom ? "自定义" : "默认按到期日"}，每月${day}日重置（不足该日取月末）`,
  };
}
