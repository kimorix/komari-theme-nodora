import { describe, expect, it } from "vitest";
import { moveCanvasStripIndex } from "@/components/node/canvasStripKeyboard";

describe("moveCanvasStripIndex（大卡延迟/丢包条键盘导航）", () => {
  it("左右方向键逐格移动、两端夹住不越界", () => {
    expect(moveCanvasStripIndex(2, "ArrowLeft", 5)).toBe(1);
    expect(moveCanvasStripIndex(2, "ArrowRight", 5)).toBe(3);
    expect(moveCanvasStripIndex(0, "ArrowLeft", 5)).toBe(0);
    expect(moveCanvasStripIndex(4, "ArrowRight", 5)).toBe(4);
  });

  it("未选中时默认末格（最新一格），与聚焦自动选中一致", () => {
    expect(moveCanvasStripIndex(null, "ArrowLeft", 5)).toBe(3);
    expect(moveCanvasStripIndex(null, "ArrowRight", 5)).toBe(4);
    expect(moveCanvasStripIndex(null, "Home", 5)).toBe(0);
    expect(moveCanvasStripIndex(null, "End", 5)).toBe(4);
  });

  it("Home 到首格、End 到末格", () => {
    expect(moveCanvasStripIndex(2, "Home", 5)).toBe(0);
    expect(moveCanvasStripIndex(2, "End", 5)).toBe(4);
  });

  it("其他按键与空数据不处理", () => {
    expect(moveCanvasStripIndex(2, "Enter", 5)).toBeNull();
    expect(moveCanvasStripIndex(2, "Tab", 5)).toBeNull();
    expect(moveCanvasStripIndex(null, "ArrowRight", 0)).toBeNull();
  });
});
