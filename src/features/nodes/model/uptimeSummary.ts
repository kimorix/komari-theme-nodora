import type { PingRecord } from "@/types/komari";
import { resolvePingSampleCounts } from "@/services/metrics/pingMetrics";
import { appendToGroup } from "@/utils/collections";
import { clamp, isFiniteNumber, isPositiveNumber } from "@/utils/numbers";
import { HOUR_MS, MINUTE_MS, SECOND_MS, normalizeEpochMs } from "@/utils/time";
import {
  UPTIME_BUCKET_COUNT,
  UPTIME_WINDOW_HOURS,
  uptimeTone,
  type UptimeBucket,
  type UptimeBucketStatus,
  type UptimeSummary,
} from "./uptime";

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

const DEFAULT_SLOT_SECONDS = 60;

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
    appendToGroup(byTask, task, time);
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

interface ParsedRecord {
  record: PingRecord;
  time: number;
}

/** 采样点：同一时刻（按采样间隔对齐）所有任务合并，任一任务有响应即可用。 */
interface UptimeSlot {
  up: boolean;
  bucket: number;
}

interface SampleTotals {
  total: number;
  lost: number;
  firstSampleAt: number;
  lastSampleAt: number;
}

/** 离线以来缺失的采样点；没有缺口时 count 为 0、start 为正无穷。 */
interface OfflineGap {
  start: number;
  count: number;
}

const NO_OFFLINE_GAP: OfflineGap = { start: Number.POSITIVE_INFINITY, count: 0 };

function parseRecordsInWindow(
  records: readonly PingRecord[],
  windowStart: number,
  now: number,
): ParsedRecord[] {
  return records
    .map((record) => ({ record, time: toMs(record.time) }))
    .filter(({ time }) => time >= windowStart && time <= now + MINUTE_MS);
}

/** 时间格按整点/半点对齐，最后一格包含“现在”。 */
function createBuckets(now: number, bucketMs: number, bucketCount: number): UptimeBucket[] {
  const gridEnd = Math.ceil(now / bucketMs) * bucketMs;
  const gridStart = gridEnd - bucketCount * bucketMs;
  return Array.from({ length: bucketCount }, (_, index) => ({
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
}

/** 把记录计入各时间格，并按时刻合并成采样点。 */
function collectSamples(
  parsed: ParsedRecord[],
  buckets: UptimeBucket[],
  bucketMs: number,
  toSlotKey: (time: number) => number,
) {
  const slots = new Map<number, UptimeSlot>();
  const totals: SampleTotals = {
    total: 0,
    lost: 0,
    firstSampleAt: Number.POSITIVE_INFINITY,
    lastSampleAt: Number.NEGATIVE_INFINITY,
  };
  for (const { record, time } of parsed) {
    const counts = resolvePingSampleCounts(record);
    totals.total += counts.total;
    totals.lost += counts.lost;
    totals.firstSampleAt = Math.min(totals.firstSampleAt, time);
    totals.lastSampleAt = Math.max(totals.lastSampleAt, time);

    const bucketIndex = clamp(
      Math.floor((time - buckets[0]!.start) / bucketMs),
      0,
      buckets.length - 1,
    );
    const bucket = buckets[bucketIndex]!;
    bucket.total += counts.total;
    bucket.lost += counts.lost;
    const isUp = counts.valid > 0;
    if (isUp && record.value > 0) {
      bucket.maxLatency = Math.max(bucket.maxLatency ?? 0, record.value);
    }
    const slot = slots.get(toSlotKey(time)) ?? { up: false, bucket: bucketIndex };
    slot.up ||= isUp;
    slots.set(toSlotKey(time), slot);
  }
  return { slots, totals };
}

/** 采样点计入所属时间格，返回可用采样点总数。 */
function countUpSlots(slots: Iterable<UptimeSlot>, buckets: UptimeBucket[]) {
  let upSlots = 0;
  for (const { up, bucket } of slots) {
    buckets[bucket]!.slots += 1;
    if (up) {
      upSlots += 1;
    } else {
      buckets[bucket]!.downSlots += 1;
    }
  }
  return upSlots;
}

function resolveOfflineGap(
  offlineSince: number | null,
  lastSampleAt: number,
  now: number,
  slotMs: number,
): OfflineGap {
  if (!isFiniteNumber(offlineSince) || offlineSince >= now) {
    return NO_OFFLINE_GAP;
  }
  const start = Math.max(offlineSince, lastSampleAt);
  const count = Math.floor((now - start) / slotMs);
  return count > 0 ? { start, count } : NO_OFFLINE_GAP;
}

function sampledBucketStatus({ total, lost, downSlots }: UptimeBucket): UptimeBucketStatus {
  if (lost >= total) {
    return "down";
  }
  return (lost / total) * 100 > 1 || downSlots > 0 ? "degraded" : "ok";
}

/** 按离线缺口与样本情况给每个时间格定状态。 */
function finalizeBucket(
  bucket: UptimeBucket,
  gap: OfflineGap,
  firstSampleAt: number,
  { now, slotMs }: { now: number; slotMs: number },
) {
  const overlap = Math.min(bucket.end, now) - Math.max(bucket.start, gap.start);
  if (overlap > 0) {
    bucket.missingSlots = Math.floor(overlap / slotMs);
  }
  if (bucket.total > 0) {
    bucket.status = sampledBucketStatus(bucket);
    return;
  }
  // 首条记录之后无样本的格：节点此前在上报，缺数据就是停报/离线，按中断标红，
  // 不再留灰“无数据”。首条记录之前的格仍为灰（节点尚未接入或未开始探测）。
  // missingSlots 不在这里补：缺省为 0 时 bucketUptimePct 对 offline 格返回 0%，
  // 且不随分钟时钟变化，保证同一格内两次计算结构一致、角标不无谓重渲染。
  const inOfflineGap = bucket.end > gap.start && bucket.start < now;
  // 当前格刚开始、首个样本还没到时不算离线：留两个采样间隔的宽限。
  const afterFirstSample = bucket.end > firstSampleAt && bucket.start < now - 2 * slotMs;
  if (inOfflineGap || afterFirstSample) {
    bucket.status = "down";
    bucket.offline = true;
  }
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
  const windowMs = hours * HOUR_MS;
  const windowStart = now - windowMs;
  const parsed = parseRecordsInWindow(records, windowStart, now);
  if (parsed.length === 0) {
    return null;
  }

  const slotMs = isPositiveNumber(intervalSeconds)
    ? intervalSeconds * SECOND_MS
    : inferSlotMs(parsed.map(({ record, time }) => ({ task: record.task_id, time })));
  const bucketMs = windowMs / bucketCount;
  const buckets = createBuckets(now, bucketMs, bucketCount);
  const { slots, totals } = collectSamples(parsed, buckets, bucketMs, (time) =>
    Math.floor((time - windowStart) / slotMs),
  );
  const upSlots = countUpSlots(slots.values(), buckets);
  const gap = resolveOfflineGap(offlineSince, totals.lastSampleAt, now, slotMs);
  for (const bucket of buckets) {
    finalizeBucket(bucket, gap, totals.firstSampleAt, { now, slotMs });
  }

  // 分母用“期望采样点”(首条记录到现在的采样间隔数),而不是“有数据的采样点数”:
  // 无数据的时段(停报/离线)全部按不可用计入。只拿有数据的点算分母时,离线 21 小时
  // 的节点也会因为有数据的点全可用而显示 100%。
  // 新接入节点首条记录晚,期望点数只从它开始算,不会因为“之前没数据”被误判离线。
  // 只能数到“现在”为止：若数到当前格末端，尚未到来的时段也会进分母，
  // 健康节点在每个半小时的大部分时间里会被压到 98% 左右并标红。
  // 最近一个采样间隔的样本可能还没上报，宽限一个间隔，不计入期望点。
  const expectedSlots = Math.max(
    slots.size,
    Math.floor(Math.max(0, now - slotMs - totals.firstSampleAt) / slotMs) + 1,
  );
  const uptimePct = (upSlots / expectedSlots) * 100;
  const lossPct = totals.total > 0 ? (totals.lost / totals.total) * 100 : 0;
  return { uptimePct, lossPct, tone: uptimeTone(uptimePct, lossPct), slotMs, buckets };
}
