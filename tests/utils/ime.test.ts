import { describe, expect, it } from "vitest";
import { isImeKeyEvent } from "@/utils/ime";

describe("isImeKeyEvent", () => {
  it("组字中的按键属于输入法", () => {
    expect(isImeKeyEvent({ isComposing: true, keyCode: 13 })).toBe(true);
  });

  it("Safari 上屏时 isComposing 已为 false，靠 keyCode 229 识别", () => {
    expect(isImeKeyEvent({ isComposing: false, keyCode: 229 })).toBe(true);
  });

  it("普通 Enter / Esc 不受影响", () => {
    expect(isImeKeyEvent({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeKeyEvent({ isComposing: false, keyCode: 27 })).toBe(false);
  });
});
