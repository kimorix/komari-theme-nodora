import { describe, expect, it } from "vitest";
import {
  resolveSplitSelection,
  splitKeyAction,
  splitMoveTarget,
  splitNeighbor,
} from "@/utils/splitView";

const IDS = ["a", "b", "c"];

describe("resolveSplitSelection", () => {
  it("选中还在结果里就保持，不改 URL", () => {
    expect(resolveSplitSelection(IDS, "b", "desktop")).toEqual({ selected: "b", rewrite: undefined });
    expect(resolveSplitSelection(IDS, "b", "mobile")).toEqual({ selected: "b", rewrite: undefined });
  });

  it("被筛掉时选结果第一台并改写 URL", () => {
    expect(resolveSplitSelection(["c"], "b", "desktop")).toEqual({ selected: "c", rewrite: "c" });
    expect(resolveSplitSelection(["c"], "zzz", "mobile")).toEqual({ selected: "c", rewrite: "c" });
  });

  it("结果为空时删掉参数", () => {
    expect(resolveSplitSelection([], "b", "desktop")).toEqual({ selected: null, rewrite: null });
  });

  it("缺省：桌面默认第一台但不写 URL；手机停在列表", () => {
    expect(resolveSplitSelection(IDS, null, "desktop")).toEqual({ selected: "a", rewrite: undefined });
    expect(resolveSplitSelection(IDS, null, "mobile")).toEqual({ selected: null, rewrite: undefined });
    expect(resolveSplitSelection([], null, "desktop")).toEqual({ selected: null, rewrite: undefined });
  });
});

describe("上一台 / 下一台", () => {
  it("在结果里走，到头停住", () => {
    expect(splitNeighbor(IDS, "b", 1)).toBe("c");
    expect(splitNeighbor(IDS, "b", -1)).toBe("a");
    expect(splitNeighbor(IDS, "c", 1)).toBeNull();
    expect(splitNeighbor(IDS, "a", -1)).toBeNull();
  });

  it("当前不在结果里时落到第一台", () => {
    expect(splitNeighbor(IDS, "x", 1)).toBe("a");
    expect(splitNeighbor(IDS, null, -1)).toBe("a");
    expect(splitNeighbor([], "a", 1)).toBeNull();
  });

  it("Home / End 到两端", () => {
    expect(splitMoveTarget(IDS, "b", "first")).toBe("a");
    expect(splitMoveTarget(IDS, "b", "last")).toBe("c");
    expect(splitMoveTarget(IDS, "b", "next")).toBe("c");
  });
});

describe("splitKeyAction", () => {
  it("↑↓ / J K / Home End / Enter / 斜杠", () => {
    expect(splitKeyAction("ArrowDown")).toEqual({ kind: "move", to: "next" });
    expect(splitKeyAction("j")).toEqual({ kind: "move", to: "next" });
    expect(splitKeyAction("K")).toEqual({ kind: "move", to: "prev" });
    expect(splitKeyAction("Home")).toEqual({ kind: "move", to: "first" });
    expect(splitKeyAction("End")).toEqual({ kind: "move", to: "last" });
    expect(splitKeyAction("Enter")).toEqual({ kind: "enter" });
    expect(splitKeyAction("/")).toEqual({ kind: "search" });
    expect(splitKeyAction("x")).toBeNull();
  });

  it("带修饰键时不抢浏览器快捷键", () => {
    expect(splitKeyAction("j", { ctrl: true })).toBeNull();
    expect(splitKeyAction("k", { meta: true })).toBeNull();
  });
});
