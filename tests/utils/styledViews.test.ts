import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CARD_STYLE_AVAILABILITY } from "@/utils/cardStyle";
import {
  carrierRowLabel,
  isResetSoon,
  latencyCell,
  rateCell,
  resetDaysOf,
  resolveQuotaDaily,
  uptimeCell,
} from "@/utils/styledViews";
import type { TodayTrafficStat } from "@/utils/trafficStats";

const GB = 1024 ** 3;
const MB = 1024 ** 2;

function stat(partial: Partial<TodayTrafficStat> = {}): TodayTrafficStat {
  return {
    uuid: "n1",
    trafficUp: 168 * MB,
    trafficDown: 389 * MB,
    peakUp: 16.5 * MB,
    // 本地时间构造，测试不依赖运行时区（CI 跑 UTC）。
    peakUpAt: new Date(2026, 10, 11, 13, 10).getTime(),
    peakDown: 0,
    peakDownAt: new Date(2026, 10, 11, 0, 0).getTime(),
    sampleCount: 120,
    hasSamples: true,
    ...partial,
  };
}

describe("styled views · 在线 / 离线读数", () => {
  it("在线显示速率与单位，离线显示 — 且不带单位", () => {
    expect(rateCell({ value: "17.2", unit: "MB/s" }, false)).toEqual({ value: "17.2", unit: "MB/s" });
    expect(rateCell({ value: "0", unit: "B/s" }, true)).toEqual({ value: "—", unit: "" });
  });

  it("延迟：在线取整挂 ms；离线或无值显示 — 不挂 ms（不出现 “— ms”）", () => {
    expect(latencyCell(41.6, false)).toEqual({ text: "42", unit: "ms" });
    expect(latencyCell(41.6, true)).toEqual({ text: "—", unit: "" });
    expect(latencyCell(null, false)).toEqual({ text: "—", unit: "" });
  });

  it("24h 可用率与 formatUptimePercent 同口径，离线节点照常显示，没数据显示 —", () => {
    expect(uptimeCell(99.799)).toEqual({ text: "99.79", unit: "%" });
    expect(uptimeCell(100)).toEqual({ text: "100", unit: "%" });
    expect(uptimeCell(86.82)).toEqual({ text: "86.82", unit: "%" });
    expect(uptimeCell(null)).toEqual({ text: "—", unit: "" });
  });

  it("重置提示：今日 / 3 天内算临近", () => {
    expect(resetDaysOf("今日重置")).toBe(0);
    expect(resetDaysOf("24天后重置")).toBe(24);
    expect(resetDaysOf(undefined)).toBeNull();
    expect(isResetSoon("3天后重置")).toBe(true);
    expect(isResetSoon("5天后重置")).toBe(false);
    expect(isResetSoon(null)).toBe(false);
  });

  it("三网行标签去掉“中国”前缀（简称统一由 shared.carrierShort 提供）", () => {
    expect(carrierRowLabel("中国移动")).toBe("移动");
    expect(carrierRowLabel("电信")).toBe("电信");
    expect(carrierRowLabel("中国")).toBe("中国");
  });
});

describe("styled views · 今日 / 峰值 / 预计剩余", () => {
  const base = { forecast: null, used: 1.9 * 1024 * GB, limit: 4 * 1024 * GB, daysLeft: 24 };

  it("在线有采样：今日分上下行、峰值带时刻与刻度位置；峰值为 0 不给时刻", () => {
    const view = resolveQuotaDaily({ ...base, stat: stat() });
    expect(view.ready).toBe(true);
    expect(view.todayUp).toBe("168 MB");
    expect(view.todayDown).toBe("389 MB");
    expect(view.todayTotal).toEqual({ value: "557", unit: "MB" });
    expect(view.upShare).toBeCloseTo(168 / 557, 5);
    expect(view.peakUp).toMatchObject({ value: "16.5", unit: "MB/s", at: "13:10" });
    expect(view.peakUp?.pos).toBeCloseTo((13 * 60 + 10) / 1440, 5);
    expect(view.peakDown).toMatchObject({ at: null, pos: null });
  });

  it("无采样 / 无数据：全部按无数据处理（—），不编 0", () => {
    for (const input of [
      { stat: stat({ hasSamples: false }) },
      { stat: null },
    ]) {
      const view = resolveQuotaDaily({ ...base, ...input });
      expect(view.ready).toBe(false);
      expect(view.todayUp).toBeNull();
      expect(view.todayTotal).toBeNull();
      expect(view.upShare).toBeNull();
      expect(view.peakUp).toBeNull();
      expect(view.peakDown).toBeNull();
    }
  });

  it("峰值未知（快照无逐点采样）显示 —，与 0 区分", () => {
    const view = resolveQuotaDaily({ ...base, stat: stat({ peakUp: null, peakUpAt: null }) });
    expect(view.peakUp).toEqual({ value: "—", unit: "", at: null, pos: null });
  });

  it("预计剩余：有预测才给，斜纹条终点 = (已用 + 日均 × 剩余天数) / 额度，截到 1", () => {
    const forecast = { estimateBytes: 0.5 * 1024 * GB, dailyAvgBytes: 50 * GB, sampleDays: 6 };
    const view = resolveQuotaDaily({ ...base, stat: null, forecast });
    expect(view.forecast?.label).toBe("512 GB");
    expect(view.forecast?.sampleDays).toBe(6);
    expect(view.forecast?.projectedFraction).toBeCloseTo((1.9 * 1024 + 50 * 24) / (4 * 1024), 5);
    const over = resolveQuotaDaily({ ...base, stat: null, forecast: { ...forecast, dailyAvgBytes: 500 * GB } });
    expect(over.forecast?.projectedFraction).toBe(1);
    expect(resolveQuotaDaily({ ...base, stat: null }).forecast).toBeNull();
  });
});

describe("1.8.958 新组合登记", () => {
  it("小卡数据、分栏数据已在可用表里（不再显示“暂未提供”）", () => {
    expect(CARD_STYLE_AVAILABILITY.compact).toContain("data");
    expect(CARD_STYLE_AVAILABILITY.split).toEqual(expect.arrayContaining(["classic", "clean", "data"]));
  });

  it("分栏三种风格换的是组件：摘要与列表行按风格分流，不再只靠 CSS 皮肤", () => {
    const summary = readFileSync(new URL("../../src/components/node/NodeSummary.tsx", import.meta.url), "utf8");
    const split = readFileSync(new URL("../../src/components/node/NodeSplitView.tsx", import.meta.url), "utf8");
    const grid = readFileSync(new URL("../../src/components/node/NodeGrid.tsx", import.meta.url), "utf8");
    expect(summary).toContain("<SplitSummaryClean");
    expect(summary).toContain("<SplitSummaryData");
    expect(split).toContain("SplitRowDataBody");
    expect(split).toContain("SplitRowCleanBody");
    expect(grid).toContain("<CompactCardData");
  });
});
