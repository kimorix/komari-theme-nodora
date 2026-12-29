import { describe, expect, it } from "vitest";
import { pickScrollAnchor, scrollAnchorDelta } from "@/utils/scrollAnchor";

describe("pickScrollAnchor", () => {
  it("选视口里最靠上、仍看得见的卡（含上半截已滚出的）", () => {
    const anchor = pickScrollAnchor(
      [
        { uuid: "a", top: -300, bottom: -20 },
        { uuid: "b", top: -120, bottom: 200 },
        { uuid: "c", top: 220, bottom: 540 },
      ],
      800,
    );
    expect(anchor).toEqual({ uuid: "b", offset: -120 });
  });

  it("还没滚到卡片区（第一张卡完整可见）时不纠正", () => {
    expect(
      pickScrollAnchor(
        [
          { uuid: "a", top: 420, bottom: 700 },
          { uuid: "b", top: 720, bottom: 1000 },
        ],
        800,
      ),
    ).toBeNull();
  });

  it("全部卡片都在视口外时返回 null", () => {
    expect(pickScrollAnchor([{ uuid: "a", top: 900, bottom: 1200 }], 800)).toBeNull();
    expect(pickScrollAnchor([], 800)).toBeNull();
  });

  it("恢复距离 = 现在的位置 − 原来的偏移", () => {
    expect(scrollAnchorDelta({ uuid: "b", offset: -120 }, 380)).toBe(500);
    expect(scrollAnchorDelta({ uuid: "b", offset: 40 }, 40)).toBe(0);
  });
});
