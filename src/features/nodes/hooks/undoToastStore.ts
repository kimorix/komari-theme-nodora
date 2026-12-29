import { useSyncExternalStore } from "react";

// 切视图 / 切风格后的“已切换 · 撤销”提示（DESIGN.md §4.6）。全局只有一条：新的顶掉旧的，
// 4 秒后消失，悬停或键盘聚焦时暂停计时。撤销只回到这一步之前（不做多级栈，状态更好懂）。

export interface UndoToastPayload {
  message: string;
  /** 不传则只是提示，没有撤销按钮。 */
  undo?: () => void;
}

let current: (UndoToastPayload & { id: number }) | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) {
    l();
  }
}

export function showUndoToast(payload: UndoToastPayload) {
  seq += 1;
  current = { ...payload, id: seq };
  emit();
}

export function dismissUndoToast() {
  if (!current) {
    return;
  }
  current = null;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => current;

export function useUndoToast() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
