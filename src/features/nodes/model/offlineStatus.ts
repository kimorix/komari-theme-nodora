// 离线节点的时长与“最后上报”文案。纯函数,便于单测;时钟由调用方传入。
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@/utils/time";
import { pad2 } from "@/utils/format";

/** 把最后上报时间归一成毫秒时间戳;拿不到(0、负数、非有限值)时返回 null,调用方退化为只显示“离线”。 */
export function resolveLastSeenAt(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function splitDuration(ms: number) {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const days = Math.floor(safe / DAY_MS);
  const hours = Math.floor((safe % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((safe % HOUR_MS) / MINUTE_MS);
  return { safe, days, hours, minutes };
}

/**
 * 标题旁徽标的完整文案:
 * - < 1 分钟:刚刚离线
 * - < 1 小时:离线 12 分
 * - < 1 天:离线 3 小时 12 分(整点时省掉“0 分”)
 * - ≥ 1 天:离线 2 天 4 小时(整天时省掉“0 小时”)
 */
export function formatOfflineDuration(ms: number): string {
  const { safe, days, hours, minutes } = splitDuration(ms);
  if (safe < MINUTE_MS) {
    return "刚刚离线";
  }
  if (days > 0) {
    return hours > 0 ? `离线 ${days} 天 ${hours} 小时` : `离线 ${days} 天`;
  }
  if (hours > 0) {
    return minutes > 0 ? `离线 ${hours} 小时 ${minutes} 分` : `离线 ${hours} 小时`;
  }
  return `离线 ${minutes} 分`;
}

/** 小卡/迷你卡/列表行用的短文案:刚刚、12m、3h12m、2d4h。 */
export function formatOfflineDurationShort(ms: number): string {
  const { safe, days, hours, minutes } = splitDuration(ms);
  if (safe < MINUTE_MS) {
    return "刚刚";
  }
  if (days > 0) {
    return hours > 0 ? `${days}d${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}


/**
 * “最后上报”时间:同一天只显示 13:02;跨天显示 11-02 13:02;跨年再带上年份。
 * 按浏览器本地时区计算,与页面其它时间展示一致。
 */
export function formatLastSeen(lastSeenAt: number, now: number): string {
  const seen = new Date(lastSeenAt);
  const current = new Date(now);
  const time = `${pad2(seen.getHours())}:${pad2(seen.getMinutes())}`;
  const sameYear = seen.getFullYear() === current.getFullYear();
  const sameDay =
    sameYear && seen.getMonth() === current.getMonth() && seen.getDate() === current.getDate();
  if (sameDay) {
    return time;
  }
  const date = `${pad2(seen.getMonth() + 1)}-${pad2(seen.getDate())}`;
  return sameYear ? `${date} ${time}` : `${seen.getFullYear()}-${date} ${time}`;
}

export interface OfflineDisplay {
  /** 是否拿到了最后上报时间;false 时只显示“离线”。 */
  known: boolean;
  badge: string;
  shortBadge: string;
  /** 小卡标题旁:离线 3h12m / 刚刚离线。 */
  compactBadge: string;
  lastSeenLabel: string | null;
  /** 走势位置的说明：最后上报 3 小时 12 分前。 */
  sinceLabel: string;
  title: string;
}

export function buildOfflineDisplay(lastSeenAt: number | null, now: number): OfflineDisplay {
  if (lastSeenAt == null) {
    return {
      known: false,
      badge: "离线",
      shortBadge: "离线",
      compactBadge: "离线",
      lastSeenLabel: null,
      sinceLabel: "没有上报记录",
      title: "节点离线",
    };
  }
  const elapsed = Math.max(0, now - lastSeenAt);
  const badge = formatOfflineDuration(elapsed);
  const shortBadge = formatOfflineDurationShort(elapsed);
  const lastSeenLabel = formatLastSeen(lastSeenAt, now);
  return {
    known: true,
    badge,
    shortBadge,
    compactBadge: elapsed < MINUTE_MS ? "刚刚离线" : `离线 ${shortBadge}`,
    lastSeenLabel,
    sinceLabel: elapsed < MINUTE_MS ? "刚刚停止上报" : `最后上报 ${badge.replace("离线 ", "")}前`,
    title: `${badge} · 最后上报 ${lastSeenLabel}`,
  };
}
