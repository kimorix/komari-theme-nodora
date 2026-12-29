import { describe, expect, it } from "vitest";
import { kpiBarWidthPct, kpiMeterValueNow } from "@/components/instance/InstanceKpis";
import { formatTodayTrafficValue } from "@/components/instance/instanceTodayTrafficFormat";
import type { TodayTrafficStat } from "@/utils/trafficStats";

const stat: TodayTrafficStat = {
  uuid: "node-a",
  trafficUp: 1024,
  trafficDown: 2048,
  peakUp: 0,
  peakUpAt: null,
  peakDown: 0,
  peakDownAt: null,
  sampleCount: 1,
  hasSamples: true,
};

describe("InstanceKpis KPI bar width", () => {
  it("maps a 50% value to a 50% bar width", () => {
    expect(kpiBarWidthPct(50)).toBe(50);
  });

  it("keeps the 0–100 percent scale instead of clamping to 0–1", () => {
    // 945 的 F166 曾把 bar 直接 clamp01：1/5/12.3 全变 100%。
    expect(kpiBarWidthPct(1)).toBe(1);
    expect(kpiBarWidthPct(5)).toBe(5);
    expect(kpiBarWidthPct(12.3)).toBe(12.3);
    expect(kpiBarWidthPct(0)).toBe(0);
    expect(kpiBarWidthPct(100)).toBe(100);
    expect(kpiBarWidthPct(150)).toBe(100);
    expect(kpiBarWidthPct(-5)).toBe(0);
    expect(kpiBarWidthPct(Number.NaN)).toBe(0);
  });
});

describe("InstanceKpis meter value", () => {
  it("clamps aria-valuenow to 100 when load exceeds 100% and matches the bar width", () => {
    // 负载 8、4 核机：loadPct = (8 / 4) * 100 = 200；旧代码 aria-valuenow 取 200，
    // 超出 aria-valuemax=100，读屏器读数与满格条宽不一致。
    const loadPct = (8 / 4) * 100;
    expect(kpiMeterValueNow(loadPct)).toBe(100);
    expect(kpiMeterValueNow(loadPct)).toBe(Math.round(kpiBarWidthPct(loadPct)));
    // 正常值不受影响。
    expect(kpiMeterValueNow(50)).toBe(50);
    expect(kpiMeterValueNow(0)).toBe(0);
    expect(kpiMeterValueNow(-5)).toBe(0);
  });
});

describe("InstanceDetails today traffic status", () => {
  it("reports a total query failure instead of normal no-sample state", () => {
    expect(formatTodayTrafficValue(undefined, false, true)).toBe("今日流量加载失败");
  });

  it("keeps stale data visible and marks a failed refresh", () => {
    expect(formatTodayTrafficValue(stat, false, true)).toContain("更新失败");
    expect(formatTodayTrafficValue(stat, false, true)).toContain("1.00 KB");
  });

  it("does not hide a failed refresh behind an empty cached result", () => {
    const emptyStat = { ...stat, hasSamples: false, sampleCount: 0 };
    expect(formatTodayTrafficValue(emptyStat, false, true)).toBe(
      "今日暂无采样（更新失败）",
    );
  });
});
