// 时间换算常量：魔法数字统一放这里，各处直接引用，不要再手写 60 * 60 * 1000。
export const SECOND_MS = 1000;
export const MINUTE_MS = 60 * SECOND_MS;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** 毫秒时间戳与秒时间戳的分界：大于它即为毫秒，否则按秒换算成毫秒。 */
export const EPOCH_MS_THRESHOLD = 1_000_000_000_000;

/**
 * 秒/毫秒二义时间戳归一化成毫秒。只处理数值分支；
 * 字符串输入的兜底语义各调用方不同（Date.parse / 0 / NaN），仍由调用方自己处理。
 */
export function normalizeEpochMs(value: number): number {
  return value > EPOCH_MS_THRESHOLD ? value : value * SECOND_MS;
}

/** 毫秒换算成整分钟，不足 1 分钟按 1 分钟计（historyRange / uptime 的时长文案共用）。 */
export function msToWholeMinutes(ms: number): number {
  return Math.max(1, Math.round(ms / MINUTE_MS));
}

export interface DateParts {
  year: number;
  /** 1–12。 */
  month: number;
  day: number;
}

const SHANGHAI_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * 某时刻在 Asia/Shanghai 的日历日期。服务端脚本（流量基线快照、昨日快照）
 * 都按北京时间跑，周期/日期标签必须与它同口径，不能读访客本地时区——
 * 否则 UTC 以西的访客日期恒差一天，基线会被误判过期（1.8.970）。
 */
export function shanghaiDateParts(ms: number): DateParts {
  const parts = SHANGHAI_DATE_FORMATTER.formatToParts(new Date(ms));
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

/** 本地时区的 YYYY-MM-DD 日期键（cost 摊销、昨日快照共用同一口径）。 */
export function formatLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
