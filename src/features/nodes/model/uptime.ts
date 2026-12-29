import type { PingRecord } from "@/types/komari";
import { resolvePingSampleCounts } from "@/features/ping/pingMetrics";
import { pad2 } from "@/utils/format";
import { MINUTE_MS, SECOND_MS, msToWholeMinutes, normalizeEpochMs } from "@/utils/time";

// 24h 可用率角标的纯计算。输入是 Komari ping 记录(新 metric API 的聚合点或旧 records
// 的原始样本,两者都由 resolvePingSampleCounts 统一成 total/lost)。
//
// 口径:
// - “采样点”= 同一时刻(按采样间隔对齐)所有 ping 任务的合并;任一任务有成功响应即算可用。
//   这样某个探测目标自己挂了不会把节点判成不可用,更接近“节点可达”的含义。
// - 可用率 = 可用采样点 / 期望采样点;期望采样点从窗口内第一条记录到“现在”按采样间隔算,
//   这样“无数据”的时段(节点停报、探测中断)都按不可用计入,不再只拿有数据的点算。
//   只算有数据的点时,离线 21 小时的节点也会显示 100%。
// - 丢包率 = 丢失样本 / 样本总数(全部任务平均)。
// - 节点当前离线且知道最后上报时间时,离线以来缺失的采样点按“不可用”计入,
//   并把对应时间格标成红色,避免离线几个小时仍显示 99.9%。
// - 48 格(每格 30 分钟):格内无样本为灰(仅限首条记录之前的时段);首条记录之后无样本
//   的格按离线标红;有样本但全失败为红(中断);丢包 > 1% 为琥珀(降级);否则绿。

export const UPTIME_WINDOW_HOURS = 24;
const UPTIME_BUCKET_COUNT = 48;
const DEFAULT_SLOT_SECONDS = 60;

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

interface UptimeOptions {
  now: number;
  hours?: number;
  bucketCount?: number;
  /** metric API 的聚合间隔(秒);没有时从记录时间差推断。 */
  intervalSeconds?: number;
  /** 节点当前离线时的最后上报时间;在线或未知时传 null。 */
  offlineSince?: number | null;
}

function toMs(value: string | number): number {
  if (typeof value === "number") {
    return normalizeEpochMs(value);
  }
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) {
    return normalizeEpochMs(numeric);
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

/** 从记录推断采样间隔:取同一任务相邻时间差的中位数。 */
function inferSlotMs(times: Array<{ task: number; time: number }>): number {
  const byTask = new Map<number, number[]>();
  for (const { task, time } of times) {
    const list = byTask.get(task);
    if (list) {
      list.push(time);
    }
    else {
      byTask.set(task, [time]);
    }
  }
  const diffs: number[] = [];
  for (const list of byTask.values()) {
    list.sort((a, b) => a - b);
    for (let i = 1; i < list.length; i++) {
      const diff = list[i]! - list[i - 1]!;
      if (diff > 0) {
        diffs.push(diff);
      }
    }
  }
  if (diffs.length === 0) {
    return DEFAULT_SLOT_SECONDS * SECOND_MS;
  }
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)]!;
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

export function computeUptimeSummary(
  records: readonly PingRecord[],
  {
    now,
    hours = UPTIME_WINDOW_HOURS,
    bucketCount = UPTIME_BUCKET_COUNT,
    intervalSeconds,
    offlineSince = null,
  }: UptimeOptions,
): UptimeSummary | null {
  const windowMs = hours * 3_600_000;
  const windowStart = now - windowMs;
  const parsed: Array<{ record: PingRecord; time: number }> = [];
  for (const record of records) {
    const time = toMs(record.time);
    if (!Number.isFinite(time) || time < windowStart || time > now + MINUTE_MS) {
      continue;
    }
    parsed.push({ record, time });
  }
  if (parsed.length === 0) {
    return null;
  }

  const slotMs =
    typeof intervalSeconds === "number" && Number.isFinite(intervalSeconds) && intervalSeconds > 0
      ? intervalSeconds * SECOND_MS
      : inferSlotMs(parsed.map(({ record, time }) => ({ task: record.task_id, time })));

  // 30 分钟格按整点/半点对齐,最后一格包含“现在”。
  const bucketMs = windowMs / bucketCount;
  const gridEnd = Math.ceil(now / bucketMs) * bucketMs;
  const gridStart = gridEnd - bucketCount * bucketMs;
  const buckets: UptimeBucket[] = Array.from({ length: bucketCount }, (_, index) => ({
    start: gridStart + index * bucketMs,
    end: gridStart + (index + 1) * bucketMs,
    status: "empty",
    total: 0,
    lost: 0,
    downSlots: 0,
    slots: 0,
    missingSlots: 0,
    offline: false,
    maxLatency: null,
  }));

  const slots = new Map<number, { up: boolean; bucket: number }>();
  let total = 0;
  let lost = 0;
  let lastSampleAt = Number.NEGATIVE_INFINITY;
  let firstSampleAt = Number.POSITIVE_INFINITY;

  for (const { record, time } of parsed) {
    const counts = resolvePingSampleCounts(record);
    total += counts.total;
    lost += counts.lost;
    if (time > lastSampleAt) {
      lastSampleAt = time;
    }
    if (time < firstSampleAt) {
      firstSampleAt = time;
    }

    const bucketIndex = Math.min(
      bucketCount - 1,
      Math.max(0, Math.floor((time - gridStart) / bucketMs)),
    );
    const bucket = buckets[bucketIndex]!;
    bucket.total += counts.total;
    bucket.lost += counts.lost;
    if (counts.valid > 0 && record.value > 0) {
      bucket.maxLatency = Math.max(bucket.maxLatency ?? 0, record.value);
    }

    const slotKey = Math.floor((time - windowStart) / slotMs);
    const slot = slots.get(slotKey);
    if (slot) {
      slot.up ||= counts.valid > 0;
    }
    else {
      slots.set(slotKey, { up: counts.valid > 0, bucket: bucketIndex });
    }
  }

  let upSlots = 0;
  for (const slot of slots.values()) {
    buckets[slot.bucket]!.slots += 1;
    if (slot.up) {
      upSlots += 1;
    }
    else {
      buckets[slot.bucket]!.downSlots += 1;
    }
  }

  // 离线以来缺失的采样点计为不可用。
  let missingSlots = 0;
  let gapStart = Number.POSITIVE_INFINITY;
  if (offlineSince != null && Number.isFinite(offlineSince) && offlineSince < now) {
    gapStart = Math.max(offlineSince, lastSampleAt, windowStart);
    missingSlots = Math.max(0, Math.floor((now - gapStart) / slotMs));
    if (missingSlots === 0) {
      gapStart = Number.POSITIVE_INFINITY;
    }
  }

  for (const bucket of buckets) {
    if (missingSlots > 0) {
      const overlap = Math.min(bucket.end, now) - Math.max(bucket.start, gapStart);
      if (overlap > 0) {
        bucket.missingSlots = Math.floor(overlap / slotMs);
      }
    }
    if (bucket.total === 0) {
      // 首条记录之后无样本的格:节点此前在上报,缺数据就是停报/离线,按中断标红,
      // 不再留灰“无数据”。首条记录之前的格仍为灰(节点尚未接入或未开始探测)。
      // missingSlots 不在这里补:缺省为 0 时 bucketUptimePct 对 offline 格返回 0%,
      // 且不随分钟时钟变化,保证同一格内两次计算结构一致、角标不无谓重渲染。
      const inOfflineGap = bucket.end > gapStart && bucket.start < now;
      // 当前格刚开始、首个样本还没到时不算离线：留两个采样间隔的宽限。
      const afterFirstSample = bucket.end > firstSampleAt && bucket.start < now - 2 * slotMs;
      if (inOfflineGap || afterFirstSample) {
        bucket.status = "down";
        bucket.offline = true;
      }
      continue;
    }
    const lossPct = (bucket.lost / bucket.total) * 100;
    if (bucket.lost >= bucket.total) {
      bucket.status = "down";
    }
    else if (lossPct > 1 || bucket.downSlots > 0) {
      bucket.status = "degraded";
    }
    else {
      bucket.status = "ok";
    }
  }

  // 分母用“期望采样点”(首条记录到现在的采样间隔数),而不是“有数据的采样点数”:
  // 无数据的时段(停报/离线)全部按不可用计入。只拿有数据的点算分母时,离线 21 小时
  // 的节点也会因为有数据的点全可用而显示 100%。
  // 新接入节点首条记录晚,期望点数只从它开始算,不会因为“之前没数据”被误判离线。
  // “现在”对齐到当前 30 分钟格的末端 gridEnd(格子边界),避免分钟时钟每走一格
  // 分母就 +1、角标每分钟重渲染;格内数值只随新记录变化。
  // 注意：只能数到“现在”为止。若数到 gridEnd，当前格里尚未到来的时段也会进分母，
  // 健康节点在每个半小时的大部分时间里会被压到 98% 左右并标红。
  // 最近一个采样间隔的样本可能还没上报，宽限一个间隔，不计入期望点。
  const expectedSlots = Math.max(
    slots.size,
    Math.floor((Math.max(firstSampleAt, now - slotMs) - firstSampleAt) / slotMs) + 1,
  );
  const uptimePct = expectedSlots > 0 ? (upSlots / expectedSlots) * 100 : 0;
  const lossPct = total > 0 ? (lost / total) * 100 : 0;
  return {
    uptimePct,
    lossPct,
    tone: uptimeTone(uptimePct, lossPct),
    slotMs,
    buckets,
  };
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
    uptime: uptimePct == null ? "—" : uptimePct <= 0 ? "0%" : formatUptimePercent(uptimePct),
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
