import { describe, expect, it } from "vitest";
import {
  buildLoadTimeRangeOptions,
  buildPingTimeRangeOptions,
} from "@/components/instance/chartShared";

describe("detail chart time ranges", () => {
  it("keeps Ping limited to 1h, 4h, 1d and 7d even with 90 days retained", () => {
    expect(buildPingTimeRangeOptions(90 * 24)).toEqual([
      { label: "1 小时", value: 1 },
      { label: "4 小时", value: 4 },
      { label: "1 天", value: 24 },
      { label: "7 天", value: 168 },
    ]);
  });

  it("keeps load history capped at 30 days even with 90 days retained", () => {
    expect(buildLoadTimeRangeOptions(90 * 24)).toEqual([
      { label: "实时", value: 0 },
      { label: "1 小时", value: 1 },
      { label: "4 小时", value: 4 },
      { label: "1 天", value: 24 },
      { label: "7 天", value: 168 },
      { label: "30 天", value: 720 },
    ]);
  });

  it("retention under 1 hour still yields one minimal range instead of an empty list", () => {
    // 保留期 (0,1)h 时直接 filter 会得 []，默认 4h 越界；现在至少给 1 小时档。
    expect(buildPingTimeRangeOptions(0.5)).toEqual([{ label: "1 小时", value: 1 }]);
    expect(buildPingTimeRangeOptions(0.9)).toEqual([{ label: "1 小时", value: 1 }]);
    expect(buildPingTimeRangeOptions(0.1)).toEqual([{ label: "1 小时", value: 1 }]);
  });

  it("retention of 1.5 hours yields only the 1 hour range", () => {
    expect(buildPingTimeRangeOptions(1.5)).toEqual([{ label: "1 小时", value: 1 }]);
  });
});
