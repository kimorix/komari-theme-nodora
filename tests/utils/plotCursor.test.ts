import { describe, expect, it } from "vitest";
import { nearestPointIndex } from "@/utils/plotCursor";

describe("nearestPointIndex", () => {
  it("取最近的点，越界时落在首尾", () => {
    expect(nearestPointIndex([0, 0.4, 1], 0.25)).toBe(1);
    expect(nearestPointIndex([0, 0.4, 1], -3)).toBe(0);
    expect(nearestPointIndex([0, 0.4, 1], 9)).toBe(2);
  });

  it("没有采样点时返回 -1", () => {
    expect(nearestPointIndex([], 0.5)).toBe(-1);
  });
});
