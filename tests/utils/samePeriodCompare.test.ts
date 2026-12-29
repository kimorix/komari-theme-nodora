import { describe, expect, it } from "vitest";
import {
  MIN_COMPARE_ELAPSED_MS,
  describeCompareBasis,
  resolveCompareBaseline,
  yesterdaySamePeriodProgress,
  yesterdaySamePeriodWindow,
} from "@/utils/samePeriodCompare";
import { compareTraffic } from "@/utils/trafficCompare";
import { summarizeYesterday } from "@/utils/yesterdaySummary";

// 全部用本地时间构造（new Date(年, 月, 日, 时, 分)），与运行时区无关：CI 跑 UTC 也一样。
// 11 月 9 日、8 日在常见时区都不是夏令时切换日。
const local = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).getTime();
const NOW = local(9, 11, 39);

const full = (up: number, down: number) => ({ trafficUp: up, trafficDown: down, hasSamples: true });

describe("yesterdaySamePeriodWindow", () => {
  it("昨日 00:00 → 昨日同一钟点，dayEnd 为今日 00:00", () => {
    expect(yesterdaySamePeriodWindow(NOW)).toEqual({
      startMs: local(8, 0),
      endMs: local(8, 11, 39),
      dayEndMs: local(9, 0),
    });
  });

  it("今日 0 点整时窗口为空（终点等于起点）", () => {
    const window = yesterdaySamePeriodWindow(local(9, 0));
    expect(window.endMs).toBe(window.startMs);
  });

  it("跨月：12 月 1 日对应 11 月 30 日", () => {
    const now = new Date(2026, 11, 1, 8, 15).getTime();
    expect(yesterdaySamePeriodWindow(now).startMs).toBe(new Date(2026, 10, 30).getTime());
    expect(yesterdaySamePeriodWindow(now).endMs).toBe(new Date(2026, 10, 30, 8, 15).getTime());
  });
});

describe("yesterdaySamePeriodProgress", () => {
  it("11:39 的进度是 699/1440", () => {
    expect(yesterdaySamePeriodProgress(NOW)).toBeCloseTo((11 * 60 + 39) / 1440, 10);
  });

  it("中午 12 点正好一半，23:59 接近 1", () => {
    expect(yesterdaySamePeriodProgress(local(9, 12))).toBeCloseTo(0.5, 10);
    expect(yesterdaySamePeriodProgress(local(9, 23, 59))).toBeLessThan(1);
    expect(yesterdaySamePeriodProgress(local(9, 23, 59))).toBeGreaterThan(0.99);
  });
});

describe("resolveCompareBaseline", () => {
  it("同时段实测完整时直接用实测值", () => {
    const result = resolveCompareBaseline({
      full: full(1000, 2000),
      fullIncomplete: false,
      samePeriod: { stat: full(300, 900), incomplete: false },
      nowMs: NOW,
    });
    expect(result).toEqual({ status: "ok", up: 300, down: 900, basis: "same-period" });
  });

  it("同时段拿不到（null）时按昨日全天 × 进度折算", () => {
    const result = resolveCompareBaseline({
      full: full(1440, 2880),
      fullIncomplete: false,
      samePeriod: null,
      nowMs: local(9, 6),
    });
    expect(result).toEqual({ status: "ok", up: 360, down: 720, basis: "prorated" });
  });

  it("同时段覆盖不足或无采样时不用它，改为折算", () => {
    for (const samePeriod of [
      { stat: full(1, 1), incomplete: true },
      { stat: { trafficUp: 0, trafficDown: 0, hasSamples: false }, incomplete: false },
    ]) {
      const result = resolveCompareBaseline({
        full: full(1440, 1440),
        fullIncomplete: false,
        samePeriod,
        nowMs: local(9, 12),
      });
      expect(result).toEqual({ status: "ok", up: 720, down: 720, basis: "prorated" });
    }
  });

  it("昨日全天不完整的节点仍不进对比（保持既有排除规则），即使有同时段实测", () => {
    expect(
      resolveCompareBaseline({
        full: full(1000, 1000),
        fullIncomplete: true,
        samePeriod: { stat: full(10, 10), incomplete: false },
        nowMs: NOW,
      }),
    ).toEqual({ status: "none", reason: "incomplete" });
  });

  it("昨日无数据时不对比", () => {
    expect(
      resolveCompareBaseline({ full: null, fullIncomplete: false, samePeriod: null, nowMs: NOW }),
    ).toEqual({ status: "none", reason: "missing" });
    expect(
      resolveCompareBaseline({
        full: { trafficUp: 0, trafficDown: 0, hasSamples: false },
        fullIncomplete: false,
        samePeriod: null,
        nowMs: NOW,
      }),
    ).toEqual({ status: "none", reason: "missing" });
  });

  it("0 点后不足 30 分钟不给对比", () => {
    const early = local(9, 0) + MIN_COMPARE_ELAPSED_MS - 60_000;
    expect(
      resolveCompareBaseline({ full: full(1, 1), fullIncomplete: false, samePeriod: null, nowMs: early }),
    ).toEqual({ status: "none", reason: "too-early" });
    expect(
      resolveCompareBaseline({
        full: full(1, 1),
        fullIncomplete: false,
        samePeriod: null,
        nowMs: local(9, 0) + MIN_COMPARE_ELAPSED_MS,
      }).status,
    ).toBe("ok");
  });

  it("中午对比不再是 -90%：同样的流量节奏下，折算口径接近持平，旧口径（全天）约 -50%", () => {
    // 昨日全天 32 GB 均匀分布；今日到中午 12 点同节奏，跑了 16 GB。
    const GB = 1024 ** 3;
    const baseline = resolveCompareBaseline({
      full: full(14 * GB, 18 * GB),
      fullIncomplete: false,
      samePeriod: null,
      nowMs: local(9, 12),
    });
    expect(baseline.status).toBe("ok");
    if (baseline.status !== "ok") return;
    expect(compareTraffic(16 * GB, baseline.up + baseline.down).direction).toBe("flat");
    expect(compareTraffic(16 * GB, 32 * GB).pct).toBeCloseTo(-50, 5);
  });
});

describe("summarizeYesterday 按同时段基线对比", () => {
  const entry = (name: string, baseline: ReturnType<typeof resolveCompareBaseline>, incomplete = false) => ({
    name,
    today: full(10, 20),
    yesterday: { stat: full(100, 200), incomplete },
    baseline,
  });

  it("用基线而不是昨日全天相加，昨日全天总量不变", () => {
    const result = summarizeYesterday([
      entry("A", { status: "ok", up: 8, down: 16, basis: "same-period" }),
      entry("B", { status: "ok", up: 12, down: 24, basis: "same-period" }),
    ]);
    expect(result.up).toBe(200);
    expect(result.down).toBe(400);
    expect(result.compare).toEqual({ todayUp: 20, todayDown: 40, yesterdayUp: 20, yesterdayDown: 40, nodes: 2 });
    expect(result.compareBasis).toBe("same-period");
  });

  it("口径混用标 mixed；基线为 none 的节点不进对比；不完整节点照旧记名", () => {
    const result = summarizeYesterday([
      entry("A", { status: "ok", up: 8, down: 16, basis: "same-period" }),
      entry("B", { status: "ok", up: 12, down: 24, basis: "prorated" }),
      entry("C", { status: "none", reason: "too-early" }),
      entry("D", { status: "none", reason: "incomplete" }, true),
    ]);
    expect(result.compare.nodes).toBe(2);
    expect(result.compareBasis).toBe("mixed");
    expect(result.incompleteNames).toEqual(["D"]);
    expect(result.sampled).toBe(4);
  });

  it("没有参与对比的节点时 compareBasis 为 null；不传基线时沿用昨日全天（兼容旧调用）", () => {
    expect(summarizeYesterday([entry("C", { status: "none", reason: "missing" })]).compareBasis).toBeNull();
    const legacy = summarizeYesterday([{ name: "A", today: full(1, 2), yesterday: { stat: full(3, 4), incomplete: false } }]);
    expect(legacy.compare.yesterdayUp).toBe(3);
    expect(legacy.compareBasis).toBeNull();
  });
});

describe("describeCompareBasis", () => {
  it("写清今日与昨日的时段和口径", () => {
    const samePeriod = describeCompareBasis("same-period", NOW);
    expect(samePeriod).toContain("今日 00:00–11:39 对比 昨日 00:00–11:39");
    expect(samePeriod).toContain("实测");
    expect(describeCompareBasis("prorated", NOW)).toContain("按昨日全天 × 时间进度折算");
    expect(describeCompareBasis("mixed", NOW)).toContain("部分节点");
  });
});
