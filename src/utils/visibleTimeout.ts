export interface VisibleTimeout {
  schedule: (delayMs: number) => void;
  cancel: () => void;
  /** 已排期，或已到点但在等页面切回前台。 */
  isPending: () => boolean;
}

/**
 * 只在页面可见时触发的单次定时器：到点时页面在后台就先挂起，切回前台立即补一次。
 * 供轮询使用，后台标签页不再持续请求。
 */
export function createVisibleTimeout(callback: () => void): VisibleTimeout {
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let waitingForVisible = false;

  const stopWaiting = () => {
    if (!waitingForVisible) {
      return;
    }
    waitingForVisible = false;
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  };

  function handleVisibilityChange() {
    if (document.hidden) {
      return;
    }
    stopWaiting();
    callback();
  }

  const cancel = () => {
    if (timer != null) {
      globalThis.clearTimeout(timer);
    }
    timer = null;
    stopWaiting();
  };

  const schedule = (delayMs: number) => {
    cancel();
    timer = globalThis.setTimeout(() => {
      timer = null;
      if (!document.hidden) {
        callback();
        return;
      }
      waitingForVisible = true;
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }, delayMs);
  };

  return { schedule, cancel, isPending: () => timer != null || waitingForVisible };
}
