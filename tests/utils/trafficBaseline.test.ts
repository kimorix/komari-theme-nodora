import { describe, expect, it } from "vitest";
import {
  getTrafficPeriodStart,
  hasPeriodBaseline,
  normalizeTrafficBaselines,
  resolvePeriodTraffic,
  type TrafficBaseline,
} from "@/utils/trafficBaseline";

// 周期日期按 Asia/Shanghai 算（1.8.970）：构造上海时间 year-month-day hour 点
// 的时刻（UTC+8），与运行时本地时区无关，CI（UTC）与本地结果一致。
const local = (year: number, month: number, day: number, hour = 12) =>
  Date.UTC(year, month - 1, day, hour - 8);

// 当期用量 = 当前累计 − 周期开始时的基线。
const SAMPLE_NOW = local(2026, 11, 19);
const SAMPLE_UP = 49_000_000_000;
const SAMPLE_DOWN = 50_000_000_000;
const SAMPLE_BASELINE: TrafficBaseline = {
  resetDay: 15,
  periodStart: "2026-11-15",
  baselineUp: 42_000_000_000,
  baselineDown: 42_000_000_000,
  baselineAt: "2026-11-15T00:00:00+08:00",
};

describe("getTrafficPeriodStart", () => {
  it("returns the reset day of the current month once it has passed", () => {
    expect(getTrafficPeriodStart(15, local(2026, 11, 19))).toBe("2026-11-15");
    expect(getTrafficPeriodStart(15, local(2026, 11, 15))).toBe("2026-11-15");
  });

  it("falls back to the previous month before the reset day", () => {
    expect(getTrafficPeriodStart(15, local(2026, 11, 14))).toBe("2026-10-15");
    expect(getTrafficPeriodStart(1, local(2026, 11, 1))).toBe("2026-11-01");
  });

  it("clamps to month end and restores the original day in the next month", () => {
    expect(getTrafficPeriodStart(31, local(2026, 2, 27))).toBe("2026-01-31");
    expect(getTrafficPeriodStart(31, local(2026, 2, 28))).toBe("2026-02-28");
    expect(getTrafficPeriodStart(31, local(2026, 3, 1))).toBe("2026-02-28");
    expect(getTrafficPeriodStart(31, local(2026, 3, 31))).toBe("2026-03-31");
  });

  it("rolls December into the following year", () => {
    expect(getTrafficPeriodStart(5, local(2026, 12, 31))).toBe("2026-12-05");
    expect(getTrafficPeriodStart(5, local(2027, 1, 4))).toBe("2026-12-05");
  });

  it("rejects invalid reset days and timestamps", () => {
    for (const day of [0, 32, 1.5, Number.NaN]) {
      expect(getTrafficPeriodStart(day, SAMPLE_NOW)).toBeNull();
    }
    expect(getTrafficPeriodStart(15, Number.NaN)).toBeNull();
  });
});

describe("resolvePeriodTraffic", () => {
  it("subtracts the baseline for the current period", () => {
    expect(resolvePeriodTraffic(SAMPLE_UP, SAMPLE_DOWN, 15, SAMPLE_BASELINE, SAMPLE_NOW)).toEqual({
      up: 7_000_000_000,
      down: 8_000_000_000,
    });
  });

  it("matches a Beijing-dated baseline for a visitor west of UTC (1.8.970)", () => {
    // 基线脚本按北京时间种基线（periodStart 2026-12-13、重置日 13）；
    // 访客在 UTC-6 时本地日期差一天，旧口径会把基线误判过期，
    // 配额显示开机累计而不是当期用量。
    const now = Date.UTC(2026, 11, 19, 6, 8); // UTC-6 12-19 00:08 / 北京 12-19 14:08
    const baseline: TrafficBaseline = {
      resetDay: 13,
      periodStart: "2026-12-13",
      baselineUp: 150_000_000_000,
      baselineDown: 151_000_000_000,
      baselineAt: "2026-12-13T00:05:00+08:00",
    };
    expect(getTrafficPeriodStart(13, now)).toBe("2026-12-13");
    expect(resolvePeriodTraffic(159_000_000_000, 163_000_000_000, 13, baseline, now)).toEqual({
      up: 9_000_000_000,
      down: 12_000_000_000,
    });
  });

  it("falls back to the cumulative counters when the baseline is stale", () => {
    const stale: TrafficBaseline = { ...SAMPLE_BASELINE, periodStart: "2026-10-15" };
    expect(resolvePeriodTraffic(SAMPLE_UP, SAMPLE_DOWN, 15, stale, SAMPLE_NOW)).toEqual({
      up: SAMPLE_UP,
      down: SAMPLE_DOWN,
    });
  });

  it("falls back to the cumulative counters without a baseline or reset day", () => {
    expect(resolvePeriodTraffic(SAMPLE_UP, SAMPLE_DOWN, 15, null, SAMPLE_NOW)).toEqual({
      up: SAMPLE_UP,
      down: SAMPLE_DOWN,
    });
    expect(resolvePeriodTraffic(SAMPLE_UP, SAMPLE_DOWN, null, SAMPLE_BASELINE, SAMPLE_NOW)).toEqual({
      up: SAMPLE_UP,
      down: SAMPLE_DOWN,
    });
  });

  it("clamps to zero when the counter wrapped (machine rebooted mid-period)", () => {
    expect(
      resolvePeriodTraffic(1_000_000, 2_000_000, 15, SAMPLE_BASELINE, SAMPLE_NOW),
    ).toEqual({ up: 0, down: 0 });
  });

  // vnstat 在周期开始后才安装、没有当时的快照时，手动种基线 0，当期即等于累计。
  it("uses the vnstat cumulative minus a zero baseline", () => {
    const GiB = 1024 ** 3;
    const totalUp = 150 * GiB;
    const totalDown = 140 * GiB;
    const zeroBaseline: TrafficBaseline = {
      resetDay: 3,
      periodStart: "2026-11-03",
      baselineUp: 0,
      baselineDown: 0,
      baselineAt: "2026-11-22T20:00:00+08:00",
    };
    expect(resolvePeriodTraffic(totalUp, totalDown, 3, zeroBaseline, local(2026, 11, 22))).toEqual({
      up: totalUp,
      down: totalDown,
    });
  });

  it("returns zero on the reset day once the vnstat baseline is snapshotted", () => {
    const GiB = 1024 ** 3;
    const up = 160 * GiB;
    const down = 150 * GiB;
    const resetDayBaseline: TrafficBaseline = {
      resetDay: 3,
      periodStart: "2026-12-03",
      baselineUp: up,
      baselineDown: down,
      baselineAt: "2026-12-03T00:00:00+08:00",
    };
    expect(resolvePeriodTraffic(up, down, 3, resetDayBaseline, local(2026, 12, 3))).toEqual({
      up: 0,
      down: 0,
    });
  });
});

describe("normalizeTrafficBaselines", () => {
  it("keeps valid entries and sorts keys", () => {
    expect(
      normalizeTrafficBaselines({
        "b-uuid": SAMPLE_BASELINE,
        "a-uuid": { ...SAMPLE_BASELINE, periodStart: "2026-11-01", resetDay: 1 },
      }),
    ).toEqual({
      "a-uuid": { ...SAMPLE_BASELINE, periodStart: "2026-11-01", resetDay: 1 },
      "b-uuid": SAMPLE_BASELINE,
    });
  });

  it("drops invalid entries and non-object input", () => {
    expect(
      normalizeTrafficBaselines({
        ok: SAMPLE_BASELINE,
        "bad-day": { ...SAMPLE_BASELINE, resetDay: 32 },
        "bad-date": { ...SAMPLE_BASELINE, periodStart: "15/11/2026" },
        "bad-bytes": { ...SAMPLE_BASELINE, baselineUp: -1 },
        "bad-at": { ...SAMPLE_BASELINE, baselineAt: "" },
        "": SAMPLE_BASELINE,
      }),
    ).toEqual({ ok: SAMPLE_BASELINE });
    expect(normalizeTrafficBaselines(null)).toEqual({});
    expect(normalizeTrafficBaselines([])).toEqual({});
    expect(normalizeTrafficBaselines("nope")).toEqual({});
  });
});

describe("月流量标签", () => {
  it("仅当前周期有基线时标为月流量", () => {
    expect(hasPeriodBaseline(15, SAMPLE_BASELINE, SAMPLE_NOW)).toBe(true);
    expect(hasPeriodBaseline(15, SAMPLE_BASELINE, local(2026, 12, 15))).toBe(false);
    expect(hasPeriodBaseline(null, SAMPLE_BASELINE, SAMPLE_NOW)).toBe(false);
    expect(hasPeriodBaseline(15, undefined, SAMPLE_NOW)).toBe(false);
  });
});
