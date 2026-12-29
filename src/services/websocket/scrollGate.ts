// 滚动期间暂缓刷新：页面滚动时不提交新数据，停下来再补一次。

const SCROLL_IDLE_DELAY_MS = 160;

export interface ScrollGate {
  start: () => void;
  stop: () => void;
  /** 正在滚动时返回 true，并记下停止后要补一次。 */
  defer: () => boolean;
}

export function createScrollGate(onIdle: () => void): ScrollGate {
  let idleTimer: number | null = null;
  let tracking = false;
  let deferred = false;

  function markActivity() {
    if (idleTimer != null) {
      window.clearTimeout(idleTimer);
    }
    idleTimer = window.setTimeout(() => {
      idleTimer = null;
      if (deferred) {
        deferred = false;
        onIdle();
      }
    }, SCROLL_IDLE_DELAY_MS);
  }

  return {
    start() {
      if (!tracking) {
        tracking = true;
        window.addEventListener("scroll", markActivity, { passive: true });
      }
    },
    stop() {
      if (idleTimer != null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (tracking) {
        window.removeEventListener("scroll", markActivity);
        tracking = false;
      }
      deferred = false;
    },
    defer() {
      if (idleTimer == null) {
        return false;
      }
      deferred = true;
      return true;
    },
  };
}
