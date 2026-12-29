import { describe, expect, it } from "vitest";
import { OTHER_SLICE_KEY, buildShareSlices } from "@/utils/assetShare";

const item = (uuid: string, value: number) => ({ uuid, name: uuid.toUpperCase(), value });

describe("buildShareSlices", () => {
  it("按价值降序并计算占比", () => {
    const slices = buildShareSlices([item("a", 10), item("b", 30), item("c", 60)]);
    expect(slices.map((s) => s.key)).toEqual(["c", "b", "a"]);
    expect(slices[0].share).toBeCloseTo(0.6);
  });

  it("超过上限时合并为「其他」并保留 uuid 列表", () => {
    const slices = buildShareSlices(
      [item("a", 50), item("b", 20), item("c", 10), item("d", 8), item("e", 6), item("f", 4), item("g", 2)],
      5,
    );
    expect(slices).toHaveLength(5);
    const other = slices[slices.length - 1];
    expect(other.key).toBe(OTHER_SLICE_KEY);
    expect(other.uuids).toEqual(["e", "f", "g"]);
    expect(other.name).toBe("其他 3 台");
    expect(slices.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1);
  });

  it("过小份额进「其他」；只剩一台时不合并", () => {
    const slices = buildShareSlices([item("a", 97), item("b", 2), item("c", 1)]);
    expect(slices.map((s) => s.key)).toEqual(["a", OTHER_SLICE_KEY]);
    expect(buildShareSlices([item("a", 98), item("b", 2)]).map((s) => s.key)).toEqual(["a", "b"]);
  });

  it("忽略 0 与无效值；全为 0 返回空", () => {
    expect(buildShareSlices([item("a", 0), item("b", Number.NaN)])).toEqual([]);
    expect(buildShareSlices([item("a", 5), item("b", 0)]).map((s) => s.key)).toEqual(["a"]);
  });
});
