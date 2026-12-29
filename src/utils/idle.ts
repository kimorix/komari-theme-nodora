type IdleCapableWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

/** 浏览器一直不空闲时，最迟多久也要执行。 */
const IDLE_TIMEOUT_MS = 2_000;
/** Safari 没有 requestIdleCallback，退化成延时执行。 */
const FALLBACK_DELAY_MS = 1_000;

/** 等浏览器空闲再做不影响首屏的事；返回取消函数，可直接当 effect 的清理函数用。 */
export function runWhenIdle(task: () => void): () => void {
  const idleWindow = window as IdleCapableWindow;
  if (idleWindow.requestIdleCallback) {
    const handle = idleWindow.requestIdleCallback(task, { timeout: IDLE_TIMEOUT_MS });
    return () => idleWindow.cancelIdleCallback?.(handle);
  }
  const handle = window.setTimeout(task, FALLBACK_DELAY_MS);
  return () => window.clearTimeout(handle);
}
