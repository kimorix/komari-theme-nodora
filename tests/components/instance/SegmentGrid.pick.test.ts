import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * R3-04：pick() 的 rAF 节流回调不校验输入源，快速移出/同帧方向键后 active
 * 会被旧 hover 值抢回。修法是在方向键、点按、移出三处取消已排期的 rAF
 *（并清空 pendingActiveRef），而不是只在回调里校验 lastInputRef——
 * 移出网格时 lastInputRef 仍是 "pointer"，校验会放行旧值。
 * 本仓无 jsdom/testing-library，用源码断言钉住三处调用点。
 */
function source() {
  return readFileSync(new URL("../../../src/components/instance/SegmentGrid.tsx", import.meta.url), "utf8");
}

describe("R3-04 pick() rAF 节流竞态", () => {
  it("取消 helper 存在：取消已排期的 rAF 并清空 pendingActiveRef", () => {
    const src = source();
    const start = src.indexOf("const cancelPendingPick");
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf("};", start));
    expect(body).toContain("cancelAnimationFrame");
    expect(body).toContain("pendingActiveRef.current = null");
  });

  it("方向键移动先取消已排期的划过选中（同帧旧 hover 值不覆盖键盘 active）", () => {
    const src = source();
    const start = src.indexOf("const onKeyDown = (event: KeyboardEvent<HTMLDivElement>)");
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf("return (", start));
    expect(body).toContain("cancelPendingPick()");
  });

  it("移出网格先取消已排期的划过选中（rAF 不把 active 设回最后划过的格）", () => {
    const src = source();
    const start = src.indexOf("onPointerLeave");
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf("onKeyDown={onKeyDown}", start));
    expect(body).toContain("cancelPendingPick()");
  });

  it("点按立即提交前也取消已排期的划过选中", () => {
    const src = source();
    const start = src.indexOf("const pickNow");
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf("const onClick", start));
    expect(body).toContain("cancelPendingPick()");
  });
});
