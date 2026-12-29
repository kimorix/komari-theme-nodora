import { describe, expect, it } from "vitest";
import type { PingRecord } from "@/types/komari";
import {
  bucketUptimePct,
  computeUptimeSummary,
  describeUptimeBucket,
  describeUptimeBucketDetail,
  sameUptimeSummary,
  formatLossPercent,
  formatUptimePercent,
  uptimeTone,
} from "@/utils/uptime";

const MIN = 60_000;
const HOUR = 60 * MIN;
// 固定在半点上,48 格边界可预期。
const NOW = Date.UTC(2026, 10, 3, 6, 0, 0);

function record(time: number, value: number, extra: Partial<PingRecord> = {}): PingRecord {
  return { task_id: 1, time, value, client: "n1", ...extra };
}

/** 24h 每分钟一条,lose(i) 为 true 的分钟记为丢包。 */
function series(lose: (minute: number) => boolean, taskId = 1) {
  return Array.from({ length: 24 * 60 }, (_, i) =>
    // 每分钟取中点,便于断言每格(30 分钟)正好 30 条。
    record(NOW - 24 * HOUR + i * MIN + 30_000, lose(i) ? -1 : 20, { task_id: taskId }),
  );
}

describe("thresholds and formatting", () => {
  it("maps uptime and loss to tones", () => {
    expect(uptimeTone(99.95, 0.2)).toBe("good");
    expect(uptimeTone(99.9, 1)).toBe("good");
    expect(uptimeTone(99.95, 1.5)).toBe("warn");
    expect(uptimeTone(99.5, 0)).toBe("warn");
    expect(uptimeTone(98.99, 0)).toBe("bad");
  });

  it("floors uptime to two decimals and never rounds up to 100%", () => {
    expect(formatUptimePercent(100)).toBe("100%");
    expect(formatUptimePercent(99.996)).toBe("99.99%");
    expect(formatUptimePercent(86.7)).toBe("86.70%");
    expect(formatLossPercent(0)).toBe("0%");
    expect(formatLossPercent(0.04)).toBe("<0.1%");
    expect(formatLossPercent(0.24)).toBe("0.2%");
  });
});

describe("computeUptimeSummary", () => {
  it("returns null without records in the window", () => {
    expect(computeUptimeSummary([], { now: NOW })).toBeNull();
    expect(computeUptimeSummary([record(NOW - 30 * HOUR, 20)], { now: NOW })).toBeNull();
  });

  it("counts successful sample slots and averages loss", () => {
    const summary = computeUptimeSummary(series((i) => i === 100), { now: NOW })!;
    expect(summary.slotMs).toBe(MIN);
    expect(summary.uptimePct).toBeCloseTo((1439 / 1440) * 100, 5);
    expect(summary.lossPct).toBeCloseTo((1 / 1440) * 100, 5);
    expect(summary.tone).toBe("good");
    expect(summary.buckets).toHaveLength(48);
    expect(summary.buckets.filter((b) => b.status === "degraded")).toHaveLength(1);
    expect(summary.buckets.filter((b) => b.status === "ok")).toHaveLength(47);
  });

  it("treats a slot as up when any task succeeded", () => {
    const records = [
      ...series(() => true, 1), // 任务 1 全挂(目标自身故障)
      ...series(() => false, 2),
    ];
    const summary = computeUptimeSummary(records, { now: NOW })!;
    expect(summary.uptimePct).toBe(100);
    expect(summary.lossPct).toBeCloseTo(50, 5);
    expect(summary.tone).toBe("warn");
  });

  it("uses aggregated count/loss from the metric API", () => {
    const records = Array.from({ length: 480 }, (_, i) =>
      record(NOW - (479 - i) * 3 * MIN, i === 10 ? -1 : 25, {
        count: 3,
        loss: i === 10 ? 100 : i % 4 === 0 ? 100 / 3 : 0,
      }),
    );
    const summary = computeUptimeSummary(records, { now: NOW, intervalSeconds: 180 })!;
    expect(summary.slotMs).toBe(3 * MIN);
    expect(summary.uptimePct).toBeCloseTo((479 / 480) * 100, 5);
    // 120 个点(i % 4 === 0)各丢 1/3 即 1 个样本,另 i=10 全丢 3 个。
    expect(summary.lossPct).toBeCloseTo(((120 + 3) / 1440) * 100, 5);
    expect(summary.tone).toBe("warn");
  });

  it("marks no-data buckets after the first record as offline and full-loss buckets as down", () => {
    // 中间 60 分钟(2 格)缺记录:旧口径留灰“无数据”,新口径按离线标红(节点此前在上报)。
    const records = series((i) => i >= 600 && i < 630).filter((_, i) => i < 1200 || i >= 1260);
    const summary = computeUptimeSummary(records, { now: NOW })!;
    const statuses = summary.buckets.map((b) => b.status);
    expect(statuses.filter((s) => s === "down")).toHaveLength(3);
    expect(statuses.filter((s) => s === "empty")).toHaveLength(0);
    const lossDown = summary.buckets.find((b) => b.status === "down" && b.total > 0)!;
    expect(describeUptimeBucket(lossDown, summary.slotMs, NOW).status).toBe("中断");
    const gapDown = summary.buckets.find((b) => b.status === "down" && b.total === 0)!;
    expect(gapDown.offline).toBe(true);
    expect(describeUptimeBucket(gapDown, summary.slotMs, NOW).status).toBe("节点离线");
  });

  it("counts missing slots after going offline as unavailable", () => {
    const offlineSince = NOW - 3 * HOUR;
    const records = series(() => false).filter((r) => (r.time as number) <= offlineSince);
    const summary = computeUptimeSummary(records, { now: NOW, offlineSince })!;
    expect(summary.uptimePct).toBeCloseTo((21 / 24) * 100, 0);
    expect(summary.tone).toBe("bad");
    const offlineBuckets = summary.buckets.filter((b) => b.offline);
    expect(offlineBuckets).toHaveLength(6);
    expect(offlineBuckets.every((b) => b.status === "down")).toBe(true);
    expect(describeUptimeBucket(offlineBuckets[0]!, summary.slotMs, NOW).status).toBe("节点离线");
  });

  it("counts no-data time as unavailable even without offlineSince", () => {
    // 窗口内只有开头 2.5 小时有记录(全可用),之后 21.5 小时停报且没传
    // offlineSince。旧口径只拿有数据的点算分母,会显示 100%;新口径分母按首条
    // 记录到现在的期望采样点算,无数据时段按不可用计入,应约等于在线时长占比。
    const records = series(() => false).filter((_, i) => i < 150);
    const summary = computeUptimeSummary(records, { now: NOW })!;
    expect(summary.uptimePct).toBeCloseTo((2.5 / 24) * 100, 0);
    expect(summary.tone).toBe("bad");
    const offlineBuckets = summary.buckets.filter((b) => b.offline);
    expect(offlineBuckets.length).toBeGreaterThan(0);
    expect(offlineBuckets.every((b) => b.status === "down")).toBe(true);
    expect(summary.buckets.filter((b) => b.status === "empty")).toHaveLength(0);
    expect(describeUptimeBucket(offlineBuckets[0]!, summary.slotMs, NOW).status).toBe("节点离线");
  });

  it("keeps a healthy node at ~100% mid-bucket (no future slots in the denominator)", () => {
    for (const off of [1, 10, 29]) {
      const now = NOW + off * MIN;
      const records = Array.from({ length: 24 * 60 }, (_, i) =>
        record(now - 24 * HOUR + i * MIN + 30_000, 20),
      );
      const summary = computeUptimeSummary(records, { now })!;
      expect(summary.uptimePct).toBeGreaterThan(99.9);
      expect(summary.tone).toBe("good");
    }
  });

  it("does not mark the just-started current bucket offline before its first sample", () => {
    const now = NOW + 30_000;
    const records = series(() => false);
    const summary = computeUptimeSummary(records, { now })!;
    expect(summary.buckets.at(-1)!.offline).toBe(false);
  });

  it("does not penalize a newly added node for time before its first record", () => {
    // 新接入节点:窗口内只有最近 1 小时有记录,首条记录之前的空缺不算离线。
    const records = series(() => false).filter((_, i) => i >= 24 * 60 - 60);
    const summary = computeUptimeSummary(records, { now: NOW })!;
    expect(summary.uptimePct).toBeCloseTo(100, 5);
    expect(summary.tone).toBe("good");
  });

  it("describes a single 30-minute bucket with uptime, loss, peak latency and offline flag", () => {
    // 第 600–614 分钟全丢:第 20 格 30 个采样点里 15 个不可用。
    const records = series((i) => i >= 600 && i < 615);
    const summary = computeUptimeSummary(records, { now: NOW })!;
    const bucket = summary.buckets[20]!;
    expect(bucket.slots).toBe(30);
    expect(bucketUptimePct(bucket)).toBeCloseTo(50, 5);
    const detail = describeUptimeBucketDetail(bucket, summary.slotMs, NOW);
    expect(detail.uptime).toBe("50.00%");
    expect(detail.loss).toBe("50.0%");
    expect(detail.maxLatency).toBe("20 ms");
    expect(detail.offline).toBe(false);

    const offlineSince = NOW - 3 * HOUR;
    const offline = computeUptimeSummary(
      series(() => false).filter((r) => (r.time as number) <= offlineSince),
      { now: NOW, offlineSince },
    )!;
    const offlineDetail = describeUptimeBucketDetail(offline.buckets[47]!, offline.slotMs, NOW);
    expect(offlineDetail).toMatchObject({ uptime: "0%", loss: "—", maxLatency: "—", offline: true });
  });

  it("treats structurally equal summaries as the same so the badge keeps its reference", () => {
    // 同一输入重复计算(轮询拿到相同记录)应判为相同,角标保持引用不重渲染。
    // 注:停报节点的可用率本就该随时钟下降,所以不再要求“分钟时钟前移也不变”。
    const records = series((i) => i % 50 === 0).filter((_, i) => i >= 120 && i < 1200);
    const a = computeUptimeSummary(records, { now: NOW - 10 * MIN })!;
    const b = computeUptimeSummary([...records], { now: NOW - 10 * MIN })!;
    expect(sameUptimeSummary(a, b)).toBe(true);
    const c = computeUptimeSummary(series((i) => i % 40 === 0), { now: NOW - 10 * MIN })!;
    expect(sameUptimeSummary(a, c)).toBe(false);
    expect(sameUptimeSummary(null, a)).toBe(false);
  });
});
