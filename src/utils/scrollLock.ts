/**
 * 计数式 body 滚动锁：弹层/抽屉打开时锁住页面滚动。
 *
 * 旧写法是「保存旧值 → 锁 hidden → 关时恢复旧值」，两个弹层同时打开、
 * 或者锁逻辑在父组件重渲染时反复走保存/恢复，恢复的旧值本身就可能是
 * "hidden"，页面就永久滑不动（能点按钮、滑不动）。计数式只在第一个锁
 * 加上时保存一次旧值、只有全部锁都解开才恢复，多个弹层互不顶掉。
 * 返回的解锁函数可重复调用，只算一次。
 */
let lockCount = 0;
let savedOverflow = "";

export function lockBodyScroll(): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }
  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  lockCount += 1;
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = savedOverflow;
    }
  };
}

/**
 * `<dialog>` 清理：Esc 时浏览器默认行为已先自动关掉 dialog，父组件卸载时
 * 再调 `close()` 会抛 InvalidStateError；无论如何都要执行 unlock，否则
 * 滚动锁计数卡住、body 的 overflow:hidden 残留到刷新。已关闭时不调 close()，
 * close() 抛错时也一定执行 unlock。
 */
export function closeDialogAndUnlock(
  dialog: { open: boolean; close(): void } | null | undefined,
  unlock: () => void,
): void {
  try {
    if (dialog?.open) {
      dialog.close();
    }
  } finally {
    unlock();
  }
}
