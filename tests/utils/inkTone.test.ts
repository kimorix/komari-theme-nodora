import { describe, expect, it } from "vitest";
import {
  inkVar,
  latencyInk,
  latencyInkTone,
  lossInk,
  lossInkTone,
  speedRateInk,
  uptimeInkTone,
  usageInkTone,
} from "@/utils/metricTone";

describe("状态墨色（文字专用）", () => {
  it("inkVar 只落在 --ink-* 或三级正文色", () => {
    expect(inkVar("ok")).toBe("var(--ink-ok)");
    expect(inkVar("warn")).toBe("var(--ink-warn)");
    expect(inkVar("crit")).toBe("var(--ink-crit)");
    expect(inkVar("muted")).toBe("var(--text-tertiary)");
  });

  it("延迟按 100 / 200ms 分三档，无样本为中性", () => {
    expect(latencyInkTone(null)).toBe("muted");
    expect(latencyInkTone(-1)).toBe("muted");
    expect(latencyInkTone(0)).toBe("ok");
    expect(latencyInkTone(100)).toBe("ok");
    expect(latencyInkTone(101)).toBe("warn");
    expect(latencyInkTone(200)).toBe("warn");
    expect(latencyInkTone(201)).toBe("crit");
    expect(latencyInk(129)).toBe("var(--ink-warn)");
  });

  it("丢包按 1% / 5% 分三档", () => {
    expect(lossInkTone(undefined)).toBe("muted");
    expect(lossInkTone(0)).toBe("ok");
    expect(lossInkTone(0.99)).toBe("ok");
    expect(lossInkTone(1)).toBe("warn");
    expect(lossInkTone(4.9)).toBe("warn");
    expect(lossInkTone(5)).toBe("crit");
    expect(lossInk(2.4)).toBe("var(--ink-warn)");
  });

  it("可用率 ≥99 正常、≥95 偏低", () => {
    expect(uptimeInkTone(99.12)).toBe("ok");
    expect(uptimeInkTone(97)).toBe("warn");
    expect(uptimeInkTone(91.26)).toBe("crit");
    expect(uptimeInkTone(Number.NaN)).toBe("muted");
  });

  it("占用率 ≥75 提醒、≥90 严重，其余用正文色", () => {
    expect(usageInkTone(6.4)).toBeNull();
    expect(usageInkTone(75)).toBe("warn");
    expect(usageInkTone(92)).toBe("crit");
    expect(usageInkTone(null)).toBeNull();
  });

  it("速率墨色与 speedRateColor 同一分档", () => {
    expect(speedRateInk("B/s")).toBe("var(--ink-speed-idle)");
    expect(speedRateInk("KB/s")).toBe("var(--ink-speed-low)");
    expect(speedRateInk("MB/s")).toBe("var(--ink-speed-high)");
    expect(speedRateInk("TB/s")).toBe("var(--ink-speed-max)");
    expect(speedRateInk("??")).toBe("var(--text-tertiary)");
  });
});
