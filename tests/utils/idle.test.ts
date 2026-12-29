import { afterEach, describe, expect, it, vi } from "vitest";
import { runWhenIdle } from "@/utils/idle";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("runWhenIdle", () => {
  it("支持 requestIdleCallback 时用它，并能取消", () => {
    const requestIdleCallback = vi.fn(() => 7);
    const cancelIdleCallback = vi.fn();
    vi.stubGlobal("window", { requestIdleCallback, cancelIdleCallback });
    runWhenIdle(() => undefined)();
    expect(cancelIdleCallback).toHaveBeenCalledWith(7);
  });

  it("不支持时退化为延时执行，取消后不再执行", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    const kept = vi.fn();
    const cancelled = vi.fn();
    runWhenIdle(kept);
    runWhenIdle(cancelled)();
    vi.runAllTimers();
    expect(kept).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
  });
});
