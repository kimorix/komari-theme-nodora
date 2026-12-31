import type { PingOverviewBucket, PingOverviewItem } from "@/types/komari";
import { clamp, isPositiveNumber } from "@/utils/numbers";
import { HOUR_MS } from "@/utils/time";
import { resolvePingSampleCounts } from "@/services/metrics/pingMetrics";

/**
 * 首页延迟柱图默认格数。metric API 返回的是聚合区间而不是瞬时点，
 * 绘制时要把较粗的后端区间投影到它覆盖的每一格，同时保持各卡片密度一致。
 */
const DEFAULT_BUCKET_COUNT = 24;
const MAX_BUCKET_COUNT = 240;

type PingSample = PingOverviewItem["samples"][number];

interface BucketTotals {
  total: number;
  lost: number;
  validSum: number;
  validCount: number;
}

interface BucketWindow {
  start: number;
  end: number;
  bucketMs: number;
  count: number;
}

function addSample(bucket: BucketTotals, sample: PingSample) {
  const { total, lost, valid } = resolvePingSampleCounts(sample);
  bucket.total += total;
  bucket.lost += lost;
  // 聚合点的 value 已是成功样本均值，按成功数加权；旧接口没有 count，等价于单样本累加。
  if (sample.value >= 0 && valid > 0) {
    bucket.validSum += sample.value * valid;
    bucket.validCount += valid;
  }
}

/**
 * 样本落在哪些格子里。后端时间戳是聚合区间的起点：
 * 区间比一格宽时，中点落在区间内的格子都算（不留规律性空洞，柱宽也保持一致）；
 * 否则取区间与窗口重叠部分的中点归到一格。
 */
function resolveBucketRange(
  time: number,
  intervalMs: number,
  { start, end, bucketMs, count }: BucketWindow,
): [first: number, last: number] | null {
  const sampleEnd = time + intervalMs;
  if (time > end || (intervalMs > 0 ? sampleEnd <= start : time < start)) {
    return null;
  }
  if (intervalMs > bucketMs) {
    const first = Math.max(0, Math.ceil((time - start) / bucketMs - 0.5));
    const last = Math.min(count - 1, Math.ceil((sampleEnd - start) / bucketMs - 0.5) - 1);
    return [first, last];
  }
  const overlapStart = Math.max(time, start);
  const middle = overlapStart + (Math.min(sampleEnd, end) - overlapStart) / 2;
  const index = Math.min(count - 1, Math.floor((middle - start) / bucketMs));
  return [index, index];
}

export function buildPingBuckets(
  ping: Pick<PingOverviewItem, "samples" | "metricIntervalMs">,
  requestedCount: number = DEFAULT_BUCKET_COUNT,
  now = Date.now(),
): PingOverviewBucket[] {
  const count = isPositiveNumber(requestedCount)
    ? clamp(Math.round(requestedCount), 1, MAX_BUCKET_COUNT)
    : DEFAULT_BUCKET_COUNT;
  const intervalMs = isPositiveNumber(ping.metricIntervalMs) ? ping.metricIntervalMs : 0;
  const bucketMs = HOUR_MS / count;
  const window: BucketWindow = { start: now - HOUR_MS, end: now, bucketMs, count };
  const buckets = Array.from(
    { length: count },
    (): BucketTotals => ({ total: 0, lost: 0, validSum: 0, validCount: 0 }),
  );

  for (const sample of ping.samples ?? []) {
    const range = resolveBucketRange(sample.time, intervalMs, window);
    for (let index = range?.[0] ?? count; index <= (range?.[1] ?? -1); index += 1) {
      addSample(buckets[index], sample);
    }
  }

  return buckets.map((bucket, index) => {
    const lost = Math.round(bucket.lost);
    const startAt = window.start + index * bucketMs;
    return {
      index,
      value: bucket.validCount > 0 ? bucket.validSum / bucket.validCount : null,
      loss: bucket.total > 0 ? (lost / bucket.total) * 100 : null,
      total: bucket.total,
      lost,
      startAt,
      endAt: startAt + bucketMs,
    };
  });
}
