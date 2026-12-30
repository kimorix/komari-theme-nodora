import * as React from "react";
import type { RefObject } from "react";
import { computePopoverPosition } from "@/utils/popoverPosition";

const POPOVER_WIDTH = 272;
const POPOVER_GAP = 8;
const VIEWPORT_PADDING = 8;
/** 触发按钮移动超过这个距离才算“页面真的滚走了”，弹层随之关闭。 */
const ANCHOR_MOVE_TOLERANCE = 24;

interface AnchorRefs {
  open: boolean;
  triggerRef: RefObject<HTMLElement | null>;
  popoverRef: RefObject<HTMLElement | null>;
}

/** 底部悬浮 Tab 栏占住视口底部：下边界取栏顶，避免弹层钻到栏下面被遮住。 */
function resolveBottomLimit() {
  const viewportLimit = window.innerHeight - VIEWPORT_PADDING;
  const barTop = document
    .querySelector(".floating-controls-row, .floating-controls-expand")
    ?.getBoundingClientRect().top;
  return barTop !== undefined && barTop > 0
    ? Math.min(viewportLimit, barTop - POPOVER_GAP)
    : viewportLimit;
}

/** 定位：优先弹出在触发按钮下方，空间不足时翻到上方；左右按视口边缘收敛。 */
export function usePopoverPosition({
  open,
  triggerRef,
  popoverRef,
  contentKey,
}: AnchorRefs & {
  /** 内容变化（影响弹层高度）时重新定位。 */
  contentKey: string;
}) {
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);

  React.useLayoutEffect(() => {
    const trigger = triggerRef.current;
    if (!open || !trigger) {
      setPosition(null);
      return;
    }
    const update = () => {
      setPosition(
        computePopoverPosition({
          rect: trigger.getBoundingClientRect(),
          width: popoverRef.current?.offsetWidth || POPOVER_WIDTH,
          height: popoverRef.current?.offsetHeight ?? 0,
          gap: POPOVER_GAP,
          viewportPadding: VIEWPORT_PADDING,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          bottomLimit: resolveBottomLimit(),
        }),
      );
    };
    update();
    const frame = window.requestAnimationFrame(update);
    return () => window.cancelAnimationFrame(frame);
  }, [open, contentKey, triggerRef, popoverRef]);

  return position;
}

/** 打开期间：点击外部 / Esc / 页面滚走 / 视口变宽时关闭，避免弹层残留或位置过期。 */
export function usePopoverDismiss({
  open,
  triggerRef,
  popoverRef,
  onDismiss,
  onEscapeInside,
}: AnchorRefs & {
  onDismiss: () => void;
  /** 焦点在弹层内时按 Esc 关闭：用来把焦点还给触发按钮。 */
  onEscapeInside: () => void;
}) {
  React.useEffect(() => {
    if (!open) {
      return;
    }
    const isInside = (target: EventTarget | null) =>
      target instanceof Node &&
      Boolean(triggerRef.current?.contains(target) || popoverRef.current?.contains(target));

    const handlePointerDown = (event: PointerEvent) => {
      if (!isInside(event.target)) {
        onDismiss();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      const focusInside = popoverRef.current?.contains(document.activeElement);
      onDismiss();
      if (focusInside) {
        onEscapeInside();
      }
    };

    // iOS Safari 地址栏伸缩会触发 resize/scroll，弹层内部或分栏列表滚动也会冒出 scroll；
    // 这些都不该关弹层。只有触发按钮真的移走或宽度变化才关闭。
    const anchor = triggerRef.current?.getBoundingClientRect();
    const startWidth = window.innerWidth;
    const hasAnchorMoved = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!anchor || !rect || window.innerWidth !== startWidth) {
        return true;
      }
      return (
        Math.abs(rect.top - anchor.top) > ANCHOR_MOVE_TOLERANCE ||
        Math.abs(rect.left - anchor.left) > ANCHOR_MOVE_TOLERANCE
      );
    };
    const handleViewportChange = (event: Event) => {
      const scrolledInsidePopover =
        event.target instanceof Node && popoverRef.current?.contains(event.target);
      if (!scrolledInsidePopover && hasAnchorMoved()) {
        onDismiss();
      }
    };

    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, { capture: true, passive: true });
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, { capture: true });
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onDismiss, onEscapeInside, open, popoverRef, triggerRef]);
}
