import { describe, expect, it } from "vitest";
import {
  estimateRemainingTraffic,
  getTrafficCycleProgress,
} from "@/utils/trafficForecast";

// 周期日期按 Asia/Shanghai 算（1.8.970）：构造上海时间 year-month-day hour 点
// 的时刻（UTC+8），与运行时本地时区无关，CI（UTC）与本地结果一致。
const local = (year: number, month: number, day: number, hour = 12) =>
  Date.UTC(year, month - 1, day, hour - 8);

describe("traffic cycle progress", () => {
  it("counts elapsed and remaining days from the monthly reset day", () => {
    // 每月 15 日重置，9 月 18 日：已过 3 天、剩余 27 天（与设计稿的 mock 场景一致）。
    expect(getTrafficCycleProgress(15, local(2026, 9, 18))).toEqual({
      elapsedDays: 3,
      daysLeft: 27,
      cycleDays: 30,
    });
  });

  it("reports zero elapsed on the reset day itself", () => {
    // 重置日当天周期重启：已过 0 天、剩余 30 天（终点是下月 15 日）。
    expect(getTrafficCycleProgress(15, local(2026, 9, 15))).toEqual({
      elapsedDays: 0,
      daysLeft: 30,
      cycleDays: 30,
    });
    expect(getTrafficCycleProgress(15, local(2026, 9, 16))).toEqual({
      elapsedDays: 1,
      daysLeft: 29,
      cycleDays: 30,
    });
  });

  it("clamps the reset day to month end and restores it next month", () => {
    // 每月 31 日重置：2 月只有 28 天，2 月 27 日距 2 月 28 日 1 天。
    expect(getTrafficCycleProgress(31, local(2026, 2, 27))).toEqual({
      elapsedDays: 27,
      daysLeft: 1,
      cycleDays: 28,
    });
    // 3 月 1 日：周期从 2 月 28 日起，已过 1 天。
    expect(getTrafficCycleProgress(31, local(2026, 3, 1))).toEqual({
      elapsedDays: 1,
      daysLeft: 30,
      cycleDays: 31,
    });
  });

  it("rolls December into the following year", () => {
    expect(getTrafficCycleProgress(5, local(2026, 12, 31))).toEqual({
      elapsedDays: 26,
      daysLeft: 5,
      cycleDays: 31,
    });
  });

  it("rejects invalid reset days and non-finite now", () => {
    for (const day of [0, 32, 1.5, Number.NaN]) {
      expect(getTrafficCycleProgress(day, local(2026, 9, 18))).toBeNull();
    }
    expect(getTrafficCycleProgress(15, Number.NaN)).toBeNull();
  });
});

describe("estimate remaining traffic", () => {
  it("forecasts the remaining quota at cycle end from the daily average", () => {
    // 剩余 586 GB、已用 14 GB、已过 3 天、剩余 27 天：日均约 4.67 GB，预测剩余约 460 GB。
    const forecast = estimateRemainingTraffic({
      remaining: 586 * 1024 ** 3,
      used: 14 * 1024 ** 3,
      unlimited: false,
      elapsedDays: 3,
      daysLeft: 27,
    });
    expect(forecast?.sampleDays).toBe(3);
    expect(forecast?.dailyAvgBytes).toBeCloseTo((14 * 1024 ** 3) / 3, 6);
    expect(forecast?.estimateBytes).toBeCloseTo(
      586 * 1024 ** 3 - ((14 * 1024 ** 3) / 3) * 27,
      6,
    );
  });

  it("counts the first day of a cycle as one sample day", () => {
    const forecast = estimateRemainingTraffic({
      remaining: 100 * 1024 ** 3,
      used: 2 * 1024 ** 3,
      unlimited: false,
      elapsedDays: 0,
      daysLeft: 29,
    });
    expect(forecast?.sampleDays).toBe(1);
    expect(forecast?.estimateBytes).toBe(42 * 1024 ** 3);
  });

  it("clamps the estimate at zero instead of showing a negative remainder", () => {
    const forecast = estimateRemainingTraffic({
      remaining: 10 * 1024 ** 3,
      used: 90 * 1024 ** 3,
      unlimited: false,
      elapsedDays: 3,
      daysLeft: 27,
    });
    expect(forecast?.estimateBytes).toBe(0);
  });

  it("returns null when there is nothing to forecast from", () => {
    const base = {
      remaining: 100 * 1024 ** 3,
      used: 10 * 1024 ** 3,
      unlimited: false,
      elapsedDays: 3,
      daysLeft: 27,
    };
    expect(estimateRemainingTraffic({ ...base, unlimited: true })).toBeNull();
    expect(estimateRemainingTraffic({ ...base, used: 0 })).toBeNull();
    expect(estimateRemainingTraffic({ ...base, daysLeft: 0 })).toBeNull();
    expect(estimateRemainingTraffic({ ...base, remaining: -1 })).toBeNull();
  });
});
