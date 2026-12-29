import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import "@/features/nodes/toolbar/styles/undo-toast.css";

// 切视图 / 切风格后的“已切换 · 撤销”提示（DESIGN.md §4.6）。全局只有一条：新的顶掉旧的，
// 4 秒后消失，悬停或键盘聚焦时暂停计时。撤销只回到这一步之前（不做多级栈，状态更好懂）。

export interface UndoToastPayload {
  message: string;
  /** 不传则只是提示，没有撤销按钮。 */
  undo?: () => void;
}

const TOAST_DURATION_MS = 4_000;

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

function dismissUndoToast() {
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

export function UndoToastHost() {
  const toast = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(TOAST_DURATION_MS);
  const idRef = useRef<number | null>(null);

  if (toast && idRef.current !== toast.id) {
    idRef.current = toast.id;
    remainingRef.current = TOAST_DURATION_MS;
  }

  useEffect(() => {
    if (!toast || paused) {
      return undefined;
    }
    const started = Date.now();
    const timer = window.setTimeout(dismissUndoToast, remainingRef.current);
    return () => {
      window.clearTimeout(timer);
      remainingRef.current = Math.max(800, remainingRef.current - (Date.now() - started));
    };
  }, [toast, paused]);

  if (typeof document === "undefined") {
    return null;
  }
  return createPortal(
    <div className="undo-toast-region" role="status" aria-live="polite">
      {toast && (
        <div
          key={toast.id}
          className="undo-toast"
          onPointerEnter={() => setPaused(true)}
          onPointerLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
          <span className="undo-toast-text">{toast.message}</span>
          {toast.undo && (
            <button
              type="button"
              className="undo-toast-action"
              onClick={() => {
                const undo = toast.undo;
                dismissUndoToast();
                setPaused(false);
                undo?.();
              }}
            >
              撤销
            </button>
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}
