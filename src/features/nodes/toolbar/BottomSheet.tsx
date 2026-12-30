import * as React from "react";
import type { PropsWithChildren, RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { clsx } from "clsx";
import { lockBodyScroll } from "@/utils/scrollLock";
import "@/features/nodes/toolbar/styles/bottom-sheet.css";

const HISTORY_FLAG = "nodoraBottomSheet";
const CLOSE_ANIMATION_MS = 200;
const FOCUSABLE =
  'button:not([disabled]):not([tabindex="-1"]), a[href], input:not([disabled]), [tabindex="0"]';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** 打开抽屉的按钮，关闭后焦点还给它。 */
  triggerRef: RefObject<HTMLElement | null>;
}

/**
 * 窄屏底部模态抽屉。打开时压一条历史记录，系统返回键 / 遮罩 / × / 完成 / Esc 都走同一条关闭路径；
 * 焦点圈在抽屉内，关闭后还给触发按钮。
 */
export function BottomSheet({
  open,
  onClose,
  title,
  triggerRef,
  children,
}: PropsWithChildren<BottomSheetProps>) {
  const [rendered, setRendered] = React.useState(open);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const pushedRef = React.useRef(false);
  const titleId = React.useId();

  if (open && !rendered) {
    setRendered(true);
  }

  const requestClose = React.useCallback(() => {
    if (pushedRef.current) {
      window.history.back();
      return;
    }
    onClose();
  }, [onClose]);

  React.useEffect(() => {
    if (!open) {
      return undefined;
    }
    if (!pushedRef.current) {
      const base = (window.history.state ?? {}) as Record<string, unknown>;
      window.history.pushState({ ...base, [HISTORY_FLAG]: true }, "");
      pushedRef.current = true;
    }
    const onPopState = () => {
      pushedRef.current = false;
      onClose();
    };
    window.addEventListener("popstate", onPopState);
    const unlock = lockBodyScroll();
    return () => {
      window.removeEventListener("popstate", onPopState);
      unlock();
    };
  }, [open, onClose]);

  // 卸载（视口变宽回到桌面）时撤掉残留的历史记录。
  React.useEffect(
    () => () => {
      if (pushedRef.current) {
        pushedRef.current = false;
        window.history.back();
      }
    },
    [],
  );

  React.useEffect(() => {
    if (open || !rendered) {
      return undefined;
    }
    const timer = window.setTimeout(() => setRendered(false), CLOSE_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  React.useEffect(() => {
    if (!open) {
      return undefined;
    }
    const trigger = triggerRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) {
        return;
      }
      const focusables = [
        ...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE),
      ];
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!panelRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      trigger?.focus({ preventScroll: true });
    };
  }, [open, requestClose, triggerRef]);

  if (!rendered || typeof document === "undefined") {
    return null;
  }
  return createPortal(
    <div className={clsx("sheet", open ? "is-open" : "is-closing")}>
      <div className="sheet-scrim" aria-hidden onClick={requestClose} />
      <div
        ref={panelRef}
        className="sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <span className="sheet-grabber" aria-hidden />
        <div className="sheet-head">
          <h2 className="sheet-title" id={titleId}>
            {title}
          </h2>
          <button
            type="button"
            className="sheet-close"
            aria-label="关闭"
            autoFocus
            onClick={requestClose}
          >
            <X size={18} strokeWidth={2.4} />
          </button>
        </div>
        {children}
        <button type="button" className="sheet-done" onClick={requestClose}>
          完成
        </button>
      </div>
    </div>,
    document.body,
  );
}
