import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { clsx } from "clsx";
import { lockBodyScroll } from "@/utils/scrollLock";
import "@/features/nodes/toolbar/styles/view-style.css";
import "@/features/nodes/toolbar/styles/view-style-previews.css";
import "@/features/nodes/toolbar/styles/view-style-sheet.css";
import type { ViewStyleSwitch } from "@/features/nodes/hooks/useViewStyleSwitch";
import { ViewStylePanel } from "./ViewStylePanel";

const HISTORY_FLAG = "nodoraCardStyleSheet";
const CLOSE_ANIMATION_MS = 200;

/**
 * 手机端“视图与卡片风格”底部抽屉（DESIGN.md §4.5）：内容与桌面弹层是同一个 ViewStylePanel，
 * 只是装在模态抽屉里。打开时压一条历史记录，系统返回键 / 遮罩 / × / 完成 / Esc 都走同一条关闭路径；
 * 焦点圈在抽屉内，关闭后还给布局按钮。
 */
export function MobileCardStyleSheet({
  open,
  onClose,
  ctl,
}: {
  open: boolean;
  onClose: () => void;
  ctl: ViewStyleSwitch;
}) {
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
        ...panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]):not([tabindex="-1"]), a[href], [tabindex="0"]',
        ),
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
      document.querySelector<HTMLElement>(".lp-layout-trigger")?.focus({ preventScroll: true });
    };
  }, [open, requestClose]);

  if (!rendered || typeof document === "undefined") {
    return null;
  }
  return createPortal(
    <div className={clsx("m-style-sheet", open ? "is-open" : "is-closing")}>
      <div className="m-style-sheet-scrim" aria-hidden onClick={requestClose} />
      <div
        ref={panelRef}
        className="m-style-sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <span className="m-style-sheet-grabber" aria-hidden />
        <div className="m-style-sheet-head">
          <div>
            <h2 className="m-style-sheet-title" id={titleId}>
              视图与卡片风格
            </h2>
            <p className="m-style-sheet-sub">选视图会直接切换首页；风格只作用于选中的视图。</p>
          </div>
          <button type="button" className="m-style-sheet-close" aria-label="关闭" onClick={requestClose}>
            <X size={18} strokeWidth={2.4} />
          </button>
        </div>
        <ViewStylePanel
          ctl={ctl}
          variant="sheet"
          footer={
            <button type="button" className="m-style-sheet-done" onClick={requestClose}>
              完成
            </button>
          }
        />
      </div>
    </div>,
    document.body,
  );
}
