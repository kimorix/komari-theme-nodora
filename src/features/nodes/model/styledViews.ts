// 小卡数据 / 分栏清爽与数据风格共用的纯展示逻辑（DESIGN.md §4.1、§4.3）。
// 只做“数据 → 要显示的字”，不碰 React，方便按在线 / 离线两种状态写单测。
import { formatByteRate, formatBytes, formatClockTime, type ByteRateDisplay } from "@/utils/format";
import type { TodayTrafficStat } from "@/features/traffic/model/trafficStats";
import { formatUptimePercent } from "./uptime";

/** 重置提示 label（“今日重置”“5天后重置”）→ 剩余天数；认不出返回 null。 */
export function resetDaysOf(label: string | null | undefined): number | null {
  if (!label) {
    return null;
  }
  if (label.startsWith("今日")) {
    return 0;
  }
  const days = Number.parseInt(label, 10);
  return Number.isFinite(days) ? days : null;
}

/** 3 天内重置用提醒墨色（与大卡数据同一口径）。 */
export function isResetSoon(label: string | null | undefined, within = 3): boolean {
  const days = resetDaysOf(label);
  return days != null && days <= within;
}

/** 实时速率：离线显示 “—” 且不带单位（不显示 0，DESIGN.md §4.3）。 */
export function rateCell(rate: ByteRateDisplay, offline: boolean): ByteRateDisplay {
  return offline ? { value: "—", unit: "" } : rate;
}

/** 延迟格：离线或无值显示 “—”；只有真有数字时才挂 ms，避免 “— ms”。 */
export function latencyCell(latency: number | null | undefined, offline: boolean): { text: string; unit: string } {
  if (offline || latency == null || !Number.isFinite(latency)) {
    return { text: "—", unit: "" };
  }
  return { text: String(Math.round(latency)), unit: "ms" };
}

/** 24h 可用率读数：没有数据显示 “—”；离线节点仍显示（是过去 24 小时的事实）。 */
export function uptimeCell(pct: number | null | undefined): { text: string; unit: string } {
  if (pct == null || !Number.isFinite(pct)) {
    return { text: "—", unit: "" };
  }
  // 与 formatUptimePercent 同一取整（向下截两位，满 100 写 100），只把 % 拆出来做小单位。
  return { text: formatUptimePercent(pct).replace(/%$/, ""), unit: "%" };
}

export interface PeakView {
  value: string;
  unit: string;
  /** 出现时刻 HH:mm；峰值为 0 或时刻未知时为 null。 */
  at: string | null;
  /** 在 24 小时刻度条上的位置 0–1（本地时间）；没有时刻时为 null。 */
  pos: number | null;
}

export interface QuotaDailyView {
  showTodayTraffic: boolean;
  ready: boolean;
  todayUp: string | null;
  todayDown: string | null;
  todayTotal: ByteRateDisplay | null;
  /** 今日上行占比 0–1（数据风格的分色条）；没有采样或合计为 0 时为 null。 */
  upShare: number | null;
  /** null = 没有采样（显示 —）；value 为 “—” = 采样里没有逐点峰值（未知，不等于 0）。 */
  peakUp: PeakView | null;
  peakDown: PeakView | null;
  forecast: {
    label: string;
    sampleDays: number;
    title: string;
    /** 周期末预计累计用量占额度的比例 0–1（数据风格斜纹条的终点）。 */
    projectedFraction: number;
  } | null;
}

function peakOf(rate: number | null, at: number | null): PeakView {
  if (rate == null) {
    return { value: "—", unit: "", at: null, pos: null };
  }
  const { value, unit } = formatByteRate(rate);
  if (!(rate > 0) || at == null) {
    return { value, unit, at: null, pos: null };
  }
  const date = new Date(at);
  const minutes = date.getHours() * 60 + date.getMinutes();
  return { value, unit, at: formatClockTime(at), pos: Math.min(1, Math.max(0, minutes / 1440)) };
}

/**
 * 今日 / 今日峰值 / 预计剩余。
 * forecast 由调用方用 trafficForecast 算好传进来（null = 算不出，不编数、不占位）。
 */
export function resolveQuotaDaily({
  showTodayTraffic,
  stat,
  forecast,
  used,
  limit,
  daysLeft,
}: {
  showTodayTraffic: boolean;
  stat: TodayTrafficStat | null | undefined;
  forecast: { estimateBytes: number; dailyAvgBytes: number; sampleDays: number } | null;
  used: number;
  limit: number;
  daysLeft: number;
}): QuotaDailyView {
  const ready = showTodayTraffic && stat != null && stat.hasSamples;
  const total = ready ? stat.trafficUp + stat.trafficDown : 0;
  return {
    showTodayTraffic,
    ready,
    todayUp: ready ? formatBytes(stat.trafficUp) : null,
    todayDown: ready ? formatBytes(stat.trafficDown) : null,
    todayTotal: ready ? splitBytes(total) : null,
    upShare: ready && total > 0 ? stat.trafficUp / total : null,
    peakUp: ready ? peakOf(stat.peakUp, stat.peakUpAt) : null,
    peakDown: ready ? peakOf(stat.peakDown, stat.peakDownAt) : null,
    forecast: forecast
      ? {
          label: formatBytes(forecast.estimateBytes),
          sampleDays: forecast.sampleDays,
          title: `按近 ${forecast.sampleDays} 天日均（${formatBytes(forecast.dailyAvgBytes)}/天）预测`,
          projectedFraction: limit > 0 ? Math.min(1, Math.max(0, (used + forecast.dailyAvgBytes * daysLeft) / limit)) : 0,
        }
      : null,
  };
}

/** “1.20 GB” → { value: "1.20", unit: "GB" }，给“大数字 + 小单位”的读数用。 */
function splitBytes(bytes: number): ByteRateDisplay {
  const [value, unit = "B"] = formatBytes(bytes).split(" ");
  return { value, unit };
}

/** 三网行标签：去掉“中国”前缀（“中国电信” → “电信”），窄标签列放得下，与设计稿一致。 */
export function carrierRowLabel(label: string): string {
  const trimmed = label.trim();
  return trimmed.startsWith("中国") && trimmed.length > 2 ? trimmed.slice(2) : trimmed;
}
