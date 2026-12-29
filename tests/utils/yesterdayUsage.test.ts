import { describe, expect, it } from "vitest";
import { yesterdayUsage } from "@/utils/yesterdayUsage";

const stat = {
  uuid: "n1",
  trafficUp: 1024 ** 3,
  trafficDown: 1024 ** 3,
  peakUp: null,
  peakUpAt: null,
  peakDown: null,
  peakDownAt: null,
  sampleCount: null,
  hasSamples: true,
};

describe("yesterdayUsage", () => {
  it("合计上下行并保留不完整标记", () => {
    expect(yesterdayUsage({ stat, incomplete: true })).toEqual({ label: "2.00 GB", incomplete: true });
  });

  it("查询未返回或没有采样时不显示", () => {
    expect(yesterdayUsage({ stat: null, incomplete: false })).toBeNull();
    expect(yesterdayUsage({ stat: { ...stat, hasSamples: false }, incomplete: false })).toBeNull();
  });
});
