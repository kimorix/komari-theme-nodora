import * as React from "react";
import { createPortal } from "react-dom";
import { dismissUndoToast, useUndoToast } from "@/features/nodes/hooks/undoToastStore";
import "@/features/nodes/toolbar/styles/undo-toast.css";

const TOAST_DURATION_MS = 4_000;

/** 全局唯一的“已切换 · 撤销”提示；悬停或键盘聚焦时暂停计时。 */
export function UndoToastHost() {
  const toast = useUndoToast();
  const [paused, setPaused] = React.useState(false);
  const remainingRef = React.useRef(TOAST_DURATION_MS);
  const idRef = React.useRef<number | null>(null);

  if (toast && idRef.current !== toast.id) {
    idRef.current = toast.id;
    remainingRef.current = TOAST_DURATION_MS;
  }

  React.useEffect(() => {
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
