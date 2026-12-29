import { describe, expect, it } from "vitest";
import { computePopoverPosition, type PopoverAnchorRect } from "@/utils/popoverPosition";

const rect: PopoverAnchorRect = { top: 100, bottom: 120, left: 400, right: 460, width: 60 };

describe("computePopoverPosition", () => {
  it("下方空间充足时弹在触发元素下方、居中", () => {
    expect(
      computePopoverPosition({
        rect,
        width: 200,
        height: 100,
        viewportWidth: 1000,
        viewportHeight: 800,
      }),
    ).toEqual({ top: 128, left: 330 });
  });

  it("下方空间不足时翻到上方", () => {
    expect(
      computePopoverPosition({
        rect: { ...rect, top: 700, bottom: 720 },
        width: 200,
        height: 100,
        viewportWidth: 1000,
        viewportHeight: 800,
      }),
    ).toEqual({ top: 592, left: 330 });
  });

  it("左缘超出视口时收到 padding 处", () => {
    expect(
      computePopoverPosition({
        rect: { ...rect, left: 0, right: 60, width: 60 },
        width: 200,
        height: 100,
        viewportWidth: 1000,
        viewportHeight: 800,
      }),
    ).toEqual({ top: 128, left: 8 });
  });

  it("右缘超出视口时收到右边缘内", () => {
    expect(
      computePopoverPosition({
        rect: { ...rect, left: 950, right: 1010, width: 60 },
        width: 200,
        height: 100,
        viewportWidth: 1000,
        viewportHeight: 800,
      }),
    ).toEqual({ top: 128, left: 792 });
  });

  it("right 对齐取触发元素右缘", () => {
    expect(
      computePopoverPosition({
        rect,
        width: 200,
        height: 100,
        align: "right",
        viewportWidth: 1000,
        viewportHeight: 800,
      }),
    ).toEqual({ top: 128, left: 260 });
  });

  it("bottomLimit 更小时（底部悬浮栏）提前翻到上方", () => {
    expect(
      computePopoverPosition({
        rect: { ...rect, top: 500, bottom: 520 },
        width: 200,
        height: 100,
        bottomLimit: 600,
        viewportWidth: 1000,
        viewportHeight: 800,
      }),
    ).toEqual({ top: 392, left: 330 });
  });
});
