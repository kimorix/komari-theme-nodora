import { describe, expect, it } from "vitest";
import {
  calendarDaysBetween,
  formatDateParts,
  isResetDay,
  resetDateInMonth,
  resolveCycleStart,
  resolveNextCycleStart,
} from "@/utils/trafficCycle";

const date = (year: number, month: number, day: number) => ({ year, month, day });

describe("trafficCycle", () => {
  it("重置日只接受 1–31 的整数", () => {
    expect([1, 31].every(isResetDay)).toBe(true);
    expect([0, 32, 1.5, "1", null, Number.NaN].some(isResetDay)).toBe(false);
  });

  it("该月没有重置日时取月末，跨年偏移正确归一化", () => {
    expect(resetDateInMonth(date(2026, 1, 15), 1, 31)).toEqual(date(2026, 2, 28));
    expect(resetDateInMonth(date(2028, 1, 15), 1, 31)).toEqual(date(2028, 2, 29));
    expect(resetDateInMonth(date(2026, 1, 15), -1, 31)).toEqual(date(2025, 12, 31));
    expect(resetDateInMonth(date(2026, 12, 15), 1, 5)).toEqual(date(2027, 1, 5));
  });

  it("重置日当天：周期从今天开始，下一次在下个月", () => {
    const today = date(2026, 7, 10);
    expect(resolveCycleStart(today, 10)).toEqual(today);
    expect(resolveNextCycleStart(today, 10)).toEqual(date(2026, 8, 10));
  });

  it("重置日未到：周期从上月开始，下一次在本月", () => {
    const today = date(2026, 1, 9);
    expect(resolveCycleStart(today, 10)).toEqual(date(2025, 12, 10));
    expect(resolveNextCycleStart(today, 10)).toEqual(date(2026, 1, 10));
  });

  it("按日历日算天数并输出补零日期", () => {
    expect(calendarDaysBetween(date(2026, 2, 28), date(2026, 3, 1))).toBe(1);
    expect(formatDateParts(date(2026, 3, 1))).toBe("2026-03-01");
  });
});
