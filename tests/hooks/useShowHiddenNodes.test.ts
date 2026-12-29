import { describe, expect, it } from "vitest";
import {
  getShowHiddenNodes,
  setShowHiddenNodes,
  toggleShowHiddenNodes,
} from "@/hooks/useShowHiddenNodes";

describe("show hidden nodes session switch", () => {
  it("starts off and toggles in memory", () => {
    setShowHiddenNodes(false);
    expect(getShowHiddenNodes()).toBe(false);
    toggleShowHiddenNodes();
    expect(getShowHiddenNodes()).toBe(true);
    toggleShowHiddenNodes();
    expect(getShowHiddenNodes()).toBe(false);
  });

  it("ignores redundant sets", () => {
    setShowHiddenNodes(true);
    setShowHiddenNodes(true);
    expect(getShowHiddenNodes()).toBe(true);
    setShowHiddenNodes(false);
  });
});
