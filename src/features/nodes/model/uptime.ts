import { pad2 } from "@/utils/format";
import { msToWholeMinutes } from "@/utils/time";

// 24h 可用率的类型、格式化与悬停说明；计算口径见 uptimeSummary.ts。

export const UPTIME_WINDOW_HOURS = 24;
export const UPTIME_BUCKET_COUNT = 48;

type UptimeTone = "good" | "warn" | "bad";
export type UptimeBucketStatus = "ok" | "degraded" | "down" | "empty";

export interface UptimeBucket {
  start: number;
  end: number;
  status: UptimeBucketStatus;
  /** 格内样本数与丢失数(全部任务)。 */
  total: number;
  lost: number;
  /** 格内全失败的采样点数,用于估算中断时长。 */
  downSlots: number;
  /** 格内有记录的采样点数(多任务按时刻合并)。 */
  slots: number;
  /** 格内因节点离线而缺失、按不可用计入的采样点数。 */
  missingSlots: number;
  /** 该格的空缺来自节点离线(无样本但处于离线区间)。 */
  offline: boolean;
  maxLatency: number | null;
}

export interface UptimeSummary {
  uptimePct: number;
  lossPct: number;
  tone: UptimeTone;
  slotMs: number;
  buckets: UptimeBucket[];
}

export function uptimeTone(uptimePct: number, lossPct: number): UptimeTone {
  if (uptimePct < 99) {
    return "bad";
  }
  if (uptimePct < 99.9 || lossPct > 1) {
    return "warn";
  }
  return "good";
}

/** 99.98% 这类两位小数;向下取整,避免 99.996% 被四舍五入成 100%。 */
export function formatUptimePercent(pct: number): string {
  if (!Number.isFinite(pct)) {
    return "—";
  }
  if (pct >= 100) {
    return "100%";
  }
  const floored = Math.floor(Math.max(0, pct) * 100) / 100;
  return `${floored.toFixed(2)}%`;
}

export function formatLossPercent(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) {
    return "0%";
  }
  if (pct < 0.1) {
    return "<0.1%";
  }
  return `${pct.toFixed(1)}%`;
}

export function formatClockLabel(time: number, now: number): string {
  const date = new Date(time);
  const current = new Date(now);
  const clock = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  const sameDay =
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate();
  return sameDay ? clock : `昨天 ${clock}`;
}

function formatApproxDuration(ms: number): string {
  const minutes = msToWholeMinutes(ms);
  if (minutes < 60) {
    return `${minutes} 分钟`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours} 小时 ${rest} 分` : `${hours} 小时`;
}

/** 悬停某一格时的说明:时间段 + 状态 + 关键数字。 */
export function describeUptimeBucket(bucket: UptimeBucket, slotMs: number, now: number) {
  const range = `${formatClockLabel(bucket.start, now)} – ${formatClockLabel(Math.min(bucket.end, now), now).replace(/^昨天 /, "")}`;
  const lossPct = bucket.total > 0 ? (bucket.lost / bucket.total) * 100 : 0;
  const latency = bucket.maxLatency != null ? `延迟峰值 ${Math.round(bucket.maxLatency)} ms` : null;
  switch (bucket.status) {
    case "empty":
      return { range, status: "无数据", detail: "该时段没有 Ping 记录" };
    case "down":
      return bucket.offline
        ? { range, status: "节点离线", detail: "离线期间无 Ping 记录,按不可用计" }
        : { range, status: "中断", detail: `全部 Ping 失败 · 丢包 ${formatLossPercent(lossPct)}` };
    case "degraded":
      return {
        range,
        status: bucket.downSlots > 0 ? `中断约 ${formatApproxDuration(bucket.downSlots * slotMs)}` : "降级",
        detail: [`丢包 ${formatLossPercent(lossPct)}`, latency].filter(Boolean).join(" · "),
      };
    default:
      return {
        range,
        status: "正常",
        detail: [`丢包 ${formatLossPercent(lossPct)}`, latency].filter(Boolean).join(" · "),
      };
  }
}

/** 单格可用率(%);格内既无记录也无离线缺口时返回 null。 */
export function bucketUptimePct(bucket: UptimeBucket): number | null {
  const denominator = bucket.slots + bucket.missingSlots;
  if (denominator <= 0) {
    return bucket.offline ? 0 : null;
  }
  return ((bucket.slots - bucket.downSlots) / denominator) * 100;
}

function formatBucketUptime(uptimePct: number | null) {
  if (uptimePct == null) {
    return "—";
  }
  return uptimePct <= 0 ? "0%" : formatUptimePercent(uptimePct);
}

interface UptimeBucketDetail {
  range: string;
  status: string;
  uptime: string;
  loss: string;
  maxLatency: string;
  offline: boolean;
}

/** 点选某一格时的完整读数:时间段、可用率、丢包、最高延迟、是否离线。 */
export function describeUptimeBucketDetail(
  bucket: UptimeBucket,
  slotMs: number,
  now: number,
): UptimeBucketDetail {
  const base = describeUptimeBucket(bucket, slotMs, now);
  const uptimePct = bucketUptimePct(bucket);
  const hasSamples = bucket.total > 0;
  return {
    range: base.range,
    status: base.status,
    uptime: formatBucketUptime(uptimePct),
    loss: hasSamples ? formatLossPercent((bucket.lost / bucket.total) * 100) : "—",
    maxLatency: bucket.maxLatency != null ? `${Math.round(bucket.maxLatency)} ms` : "—",
    offline: bucket.offline || bucket.missingSlots > 0,
  };
}

/** 两次计算结果展示上是否一致;一致时沿用旧对象,避免角标/弹层无谓重渲染。 */
export function sameUptimeSummary(a: UptimeSummary | null, b: UptimeSummary | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  if (
    a.uptimePct !== b.uptimePct ||
    a.lossPct !== b.lossPct ||
    a.tone !== b.tone ||
    a.slotMs !== b.slotMs ||
    a.buckets.length !== b.buckets.length
  ) {
    return false;
  }
  return a.buckets.every((bucket, index) => {
    const other = b.buckets[index]!;
    return (
      bucket.start === other.start &&
      bucket.status === other.status &&
      bucket.total === other.total &&
      bucket.lost === other.lost &&
      bucket.downSlots === other.downSlots &&
      bucket.slots === other.slots &&
      bucket.missingSlots === other.missingSlots &&
      bucket.offline === other.offline &&
      bucket.maxLatency === other.maxLatency
    );
  });
}
