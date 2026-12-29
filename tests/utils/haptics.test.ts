import { afterEach, describe, expect, it, vi } from "vitest";
import { haptic } from "@/utils/haptics";

describe("haptic", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses navigator.vibrate with a short pulse when available", () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal("navigator", { vibrate, userAgent: "Android", maxTouchPoints: 5 });
    haptic("light");
    haptic("medium");
    expect(vibrate).toHaveBeenNthCalledWith(1, 8);
    expect(vibrate).toHaveBeenNthCalledWith(2, 10);
  });

  it("stays silent when nothing is supported or the call throws", () => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
      maxTouchPoints: 0,
      vibrate: () => {
        throw new Error("blocked");
      },
    });
    expect(() => haptic()).not.toThrow();
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 0 });
    expect(() => haptic()).not.toThrow();
  });
});
