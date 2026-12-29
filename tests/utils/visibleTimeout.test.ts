import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVisibleTimeout } from "@/utils/visibleTimeout";

describe("createVisibleTimeout", () => {
  let doc: EventTarget & { hidden: boolean };

  beforeEach(() => {
    vi.useFakeTimers();
    doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal("document", doc);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function setHidden(hidden: boolean) {
    doc.hidden = hidden;
    doc.dispatchEvent(new Event("visibilitychange"));
  }

  it("页面可见时到点触发一次", () => {
    const callback = vi.fn();
    const timeout = createVisibleTimeout(callback);
    timeout.schedule(1_000);
    expect(timeout.isPending()).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(timeout.isPending()).toBe(false);
  });

  it("到点时在后台则挂起，切回前台只补一次", () => {
    const callback = vi.fn();
    const timeout = createVisibleTimeout(callback);
    timeout.schedule(1_000);
    setHidden(true);
    vi.advanceTimersByTime(60_000);
    expect(callback).not.toHaveBeenCalled();
    expect(timeout.isPending()).toBe(true);

    setHidden(false);
    setHidden(true);
    setHidden(false);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("取消后无论到点还是切回前台都不触发", () => {
    const callback = vi.fn();
    const timeout = createVisibleTimeout(callback);
    timeout.schedule(1_000);
    setHidden(true);
    vi.advanceTimersByTime(1_000);
    timeout.cancel();
    setHidden(false);
    vi.advanceTimersByTime(60_000);
    expect(callback).not.toHaveBeenCalled();
    expect(timeout.isPending()).toBe(false);
  });
});
