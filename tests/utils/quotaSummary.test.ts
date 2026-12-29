import { describe, expect, it } from "vitest";
import { compactBytesLabel, compactUsageLabel } from "@/utils/quotaSummary";

describe("compactBytesLabel", () => {
  it("压掉空格与 B，数字原样保留", () => {
    expect(compactBytesLabel("221 GB")).toBe("221G");
    expect(compactBytesLabel("5.41 GB")).toBe("5.41G");
    expect(compactBytesLabel("35.0 GB")).toBe("35.0G");
    expect(compactBytesLabel("2.10 TB")).toBe("2.10T");
    expect(compactBytesLabel("512 B")).toBe("512B");
  });

  it("不认识的文案原样返回", () => {
    expect(compactBytesLabel("∞")).toBe("∞");
    expect(compactBytesLabel("—")).toBe("—");
  });
});

describe("compactUsageLabel", () => {
  it("同单位只写一次", () => {
    expect(compactUsageLabel("35.0 GB", "256 GB")).toBe("35.0/256G");
    expect(compactUsageLabel("5.83 GB", "1000 GB")).toBe("5.83/1000G");
  });

  it("单位不同各写各的", () => {
    expect(compactUsageLabel("512 MB", "256 GB")).toBe("512M/256G");
    expect(compactUsageLabel("1.90 TB", "4.00 TB")).toBe("1.90/4.00T");
  });

  it("无上限只给已用量", () => {
    expect(compactUsageLabel("35.0 GB", null)).toBe("35.0G");
  });
});
