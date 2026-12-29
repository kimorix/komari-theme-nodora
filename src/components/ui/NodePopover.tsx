import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import { computePopoverPosition } from "@/utils/popoverPosition";

/**
 * 点击打开的小弹窗(实时最忙、极限窄卡的路线弹窗、设置面板的下拉共用)。
 * 与今日流量弹窗同形式、同关闭规则:点触发元素开关,点外部 / Esc / 滚动 / 缩放关闭;
 * 优先弹在触发元素下方,空间不足翻到上方,左右按视口边缘收敛。
 * 刻意只做点击打开,不做桌面悬浮打开:悬浮是今日流量弹窗的专属交互,这里不需要。
 * 注意:打开后内容高度视为不变(地点行加载后变高时,总览卡在页面顶部、下方空间充足,不影响)。
 */

const VIEWPORT_PADDING = 8;
const TRIGGER_GAP = 8;

interface NodePopoverProps {
  trigger: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  label: string;
  width?: number;
  /** 弹层附加类名。 */
  className?: string;
  /** 触发元素外层附加类名(路线图标用它做窄卡显隐开关)。 */
  triggerClassName?: string;
  onOpenChange?: (open: boolean) => void;
}

export function NodePopover({
  trigger,
  children,
  label,
  width = 272,
  className,
  triggerClassName,
  onOpenChange,
}: NodePopoverProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();

  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((prev) => !prev), []);

  // 触发按钮暴露展开状态：aria-expanded / aria-haspopup / aria-controls 挂在真正的
  // 按钮上（触发器以 ReactNode 传进来，这里 clone 一份补属性），读屏用户知道弹窗已开。
  const triggerWithState = isValidElement<{
    "aria-expanded"?: boolean;
    "aria-haspopup"?: "dialog";
    "aria-controls"?: string;
  }>(trigger)
    ? cloneElement(trigger, {
        "aria-expanded": open,
        "aria-haspopup": "dialog",
        "aria-controls": popoverId,
      })
    : trigger;

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const triggerEl = triggerRef.current;
    const popoverEl = popoverRef.current;
    if (!triggerEl || !popoverEl) {
      return;
    }
    const rect = triggerEl.getBoundingClientRect();
    const height = popoverEl.offsetHeight;
    const popoverWidth = Math.min(width, window.innerWidth - VIEWPORT_PADDING * 2);
    setPosition(
      computePopoverPosition({
        rect,
        width: popoverWidth,
        height,
        gap: TRIGGER_GAP,
        viewportPadding: VIEWPORT_PADDING,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      }),
    );
  }, [open, width]);

  useEffect(() => {
    if (!open) {
      return;
    }
    // 打开时把焦点移入弹窗：读屏用户立刻知道弹窗已开，键盘用户不用 Tab 穿越整页。
    popoverRef.current?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (triggerRef.current?.contains(target)) {
        return;
      }
      if (popoverRef.current?.contains(target)) {
        return;
      }
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        // Esc 关闭时焦点回触发按钮，不掉到 body。
        triggerRef.current
          ?.querySelector<HTMLElement>("button, a[href], [tabindex]")
          ?.focus({ preventScroll: true });
      }
    };
    const onViewportChange = (event: Event) => {
      // 下拉列表自身的滚动不关闭(滚动源在弹层内);页面滚动 / 窗口缩放才关闭。
      // resize 事件的 target 是 window(不是 Node),contains(window) 会抛 TypeError,
      // 所以只对 scroll 事件做弹层内判断,resize 直接关闭。
      if (
        event.type === "scroll" &&
        popoverRef.current?.contains(event.target as Node | null)
      ) {
        return;
      }
      close();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [open, close]);

  return (
    <>
      <span
        ref={triggerRef}
        className={clsx("node-mini-popover-trigger", triggerClassName, open && "is-open")}
        onClick={toggle}
      >
        {triggerWithState}
      </span>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            id={popoverId}
            role="dialog"
            aria-label={label}
            tabIndex={-1}
            className={clsx("node-mini-popover", className)}
            style={{
              width: Math.min(width, window.innerWidth - VIEWPORT_PADDING * 2),
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
              visibility: position ? "visible" : "hidden",
            }}
          >
            {typeof children === "function" ? children(close) : children}
          </div>,
          document.body,
        )}
    </>
  );
}
