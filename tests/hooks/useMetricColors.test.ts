import { describe, expect, it } from "vitest";
import {
  DEFAULT_DARK_DEPTH,
  normalizeDarkDepth,
  readDarkDepthFromSettings,
  withPalette,
} from "@/hooks/useMetricColors";

describe("dark depth settings", () => {
  it("keeps the existing gray-black palette as the default", () => {
    expect(readDarkDepthFromSettings(undefined)).toBe(DEFAULT_DARK_DEPTH);
    expect(readDarkDepthFromSettings({})).toBe(0);
  });

  it("rounds and clamps the persisted depth to the safe 0-100 range", () => {
    expect(normalizeDarkDepth(42.6)).toBe(43);
    expect(normalizeDarkDepth(-20)).toBe(0);
    expect(normalizeDarkDepth(180)).toBe(100);
  });

  it("falls back for invalid values and accepts a numeric stored string", () => {
    expect(readDarkDepthFromSettings({ darkDepth: "75" })).toBe(75);
    expect(readDarkDepthFromSettings({ darkDepth: "black" })).toBe(0);
  });
});

describe("withPalette", () => {
  it("兼容旧单色开关，改预设不覆盖流量基线", () => {
    const original = {monoMetrics:true, trafficBaselines:{"node-a":{}}};
    const draft = {colors:{},darkDepth:0};
    expect(withPalette(original,draft).monoMetrics).toBe(true);
    expect(withPalette(original,{...draft,monoMetrics:false})).toMatchObject({...original,monoMetrics:false});
    expect(withPalette({}, {...draft,monoMetrics:true}).monoMetrics).toBe(true);
  });
  it("只改配色两个键，其他设置原样保留", () => {
    const settings = { trafficBaselines: { "node-a": {} }, darkDepth: 30 };
    expect(withPalette(settings, { colors: { cpu: "#112233" }, darkDepth: 60 })).toEqual({
      trafficBaselines: { "node-a": {} },
      metricColors: { cpu: "#112233" },
      darkDepth: 60,
    });
  });

  it("恢复默认时删键而不是写默认值", () => {
    const settings = { metricColors: { cpu: "#112233" }, darkDepth: 30, surfaceOpacity: 80 };
    expect(withPalette(settings, { colors: {}, darkDepth: DEFAULT_DARK_DEPTH })).toEqual({
      surfaceOpacity: 80,
    });
  });
});
