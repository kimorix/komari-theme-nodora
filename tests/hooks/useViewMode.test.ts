import { describe, expect, it } from "vitest";
import { DESKTOP_VIEW_MODES, MOBILE_VIEW_MODES, normalizeViewModeForDevice } from "@/hooks/useViewMode";

describe("view mode device contracts", () => {
  it("normalizes the desktop-only list view to compact on mobile", () => {
    expect(normalizeViewModeForDevice("list", "mobile")).toBe("compact");
    expect(normalizeViewModeForDevice("list", "desktop")).toBe("list");
  });

  it("lists every desktop view in picker order, split last", () => {
    expect(DESKTOP_VIEW_MODES).toEqual(["large", "compact", "mini", "list", "split"]);
  });

  it("mobile picker hides the desktop-only list and split views", () => {
    expect(MOBILE_VIEW_MODES).toEqual(["large", "compact", "mini"]);
    expect(normalizeViewModeForDevice("split", "mobile")).toBe("compact");
    expect(normalizeViewModeForDevice("split", "desktop")).toBe("split");
  });
});
