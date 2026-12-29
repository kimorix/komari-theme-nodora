import { describe, expect, it } from "vitest";
import { clampTipOffset } from "@/utils/tipPosition";

describe("clampTipOffset", () => {
  it("放得下时与锚点左缘对齐", () => {
    expect(clampTipOffset({ anchorLeft: 20, width: 200, boundaryLeft: 8, boundaryRight: 382 })).toBe(0);
  });

  it("右侧放不下时往左挪到贴住右边界", () => {
    expect(clampTipOffset({ anchorLeft: 300, width: 200, boundaryLeft: 8, boundaryRight: 382 })).toBe(-118);
  });

  it("比边界还宽时贴住左边界", () => {
    expect(clampTipOffset({ anchorLeft: 300, width: 500, boundaryLeft: 8, boundaryRight: 382 })).toBe(-292);
  });
});
