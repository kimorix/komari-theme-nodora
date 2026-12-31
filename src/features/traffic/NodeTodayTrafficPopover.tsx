import * as React from "react";
import type { FocusEvent, PropsWithChildren } from "react";
import { createPortal } from "react-dom";
import { BarChart3 } from "lucide-react";
import { useNodeTodayTraffic } from "@/features/traffic/hooks/useTodayTrafficStats";
import { useNodeYesterdayTraffic } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { useFineHover } from "@/hooks/useMediaQuery";
import { TrafficPopoverBody } from "./TrafficPopoverBody";
import { usePopoverDismiss, usePopoverPosition } from "./hooks/useAnchoredPopover";
import {
  consumeTriggerFocusSuppression,
  INITIAL_NODE_TODAY_TRAFFIC_POPOVER_STATE,
  isNodeTodayTrafficPopoverOpen,
  nodeTodayTrafficPopoverReducer,
} from "./nodeTodayTrafficPopoverState";

const HOVER_CLOSE_DELAY_MS = 160;

interface NodeTodayTrafficPopoverProps {
  uuid: string;
  size?: number;
  /** 按钮的读屏名称。 */
  label?: string;
  className?: string;
}

/**
 * 卡片上的「流量统计」入口：桌面悬浮、触屏点按，都通过 portal 渲染到
 * document.body，避免被卡片的 overflow:hidden 裁剪。
 * 首页读数使用整批数据，只有打开弹层才订阅单节点查询。
 * 默认是一个柱状图标；传 children 时用现成的读数当按钮。
 */
export function NodeTodayTrafficPopover({
  uuid,
  size = 15,
  label = "流量统计",
  className = "node-traffic-trigger",
  children,
}: PropsWithChildren<NodeTodayTrafficPopoverProps>) {
  const fineHover = useFineHover();
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const popoverRef = React.useRef<HTMLDivElement>(null);
  const closeTimerRef = React.useRef<number | null>(null);
  const focusCheckFrameRef = React.useRef<number | null>(null);
  const focusPopoverOnOpenRef = React.useRef(false);
  const suppressNextTriggerFocusRef = React.useRef(false);
  const [state, dispatch] = React.useReducer(
    nodeTodayTrafficPopoverReducer,
    INITIAL_NODE_TODAY_TRAFFIC_POPOVER_STATE,
  );
  const open = isNodeTodayTrafficPopoverOpen(state);

  const cancelClose = React.useCallback(() => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const cancelFocusCheck = React.useCallback(() => {
    if (focusCheckFrameRef.current != null) {
      window.cancelAnimationFrame(focusCheckFrameRef.current);
      focusCheckFrameRef.current = null;
    }
  }, []);

  const scheduleClose = React.useCallback(() => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      dispatch({ type: "hover-close" });
    }, HOVER_CLOSE_DELAY_MS);
  }, [cancelClose]);

  const openOnHover = React.useCallback(() => {
    cancelClose();
    dispatch({ type: "hover-open" });
  }, [cancelClose]);

  const scheduleFocusCheck = React.useCallback(() => {
    cancelFocusCheck();
    focusCheckFrameRef.current = window.requestAnimationFrame(() => {
      focusCheckFrameRef.current = null;
      const active = document.activeElement;
      const stillInside =
        active != null &&
        (triggerRef.current?.contains(active) || popoverRef.current?.contains(active));
      dispatch({ type: stillInside ? "focus-enter" : "focus-leave" });
    });
  }, [cancelFocusCheck]);

  const handleTriggerFocus = React.useCallback((event: FocusEvent<HTMLButtonElement>) => {
    // Esc 恢复按钮焦点只保留可见焦点，不应再次打开刚关闭的弹层。
    if (consumeTriggerFocusSuppression(suppressNextTriggerFocusRef)) {
      return;
    }
    // 指针点击造成的 focus 不参与打开状态；键盘 focus 则把焦点主动送入 portal。
    if (!event.currentTarget.matches(":focus-visible")) {
      return;
    }
    cancelClose();
    focusPopoverOnOpenRef.current = true;
    dispatch({ type: "focus-enter" });
  }, [cancelClose]);

  const handlePopoverFocus = React.useCallback(() => {
    cancelClose();
    dispatch({ type: "focus-enter" });
  }, [cancelClose]);

  const handleClick = React.useCallback(() => {
    cancelClose();
    focusPopoverOnOpenRef.current = false;
    const closingPinnedPopover = state.pinned;
    dispatch({ type: "toggle-pin" });
    if (closingPinnedPopover) {
      triggerRef.current?.blur();
    }
  }, [cancelClose, state.pinned]);

  React.useEffect(
    () => () => {
      cancelClose();
      cancelFocusCheck();
    },
    [cancelClose, cancelFocusCheck],
  );

  React.useEffect(() => {
    if (!open || !focusPopoverOnOpenRef.current) {
      return;
    }
    focusPopoverOnOpenRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      popoverRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const handleDismiss = React.useCallback(() => {
    cancelClose();
    focusPopoverOnOpenRef.current = false;
    dispatch({ type: "close-all" });
  }, [cancelClose]);

  const restoreTriggerFocus = React.useCallback(() => {
    suppressNextTriggerFocusRef.current = true;
    window.requestAnimationFrame(() => {
      if (triggerRef.current) {
        triggerRef.current.focus();
      } else {
        suppressNextTriggerFocusRef.current = false;
      }
    });
  }, []);

  usePopoverDismiss({
    open,
    triggerRef,
    popoverRef,
    onDismiss: handleDismiss,
    onEscapeInside: restoreTriggerFocus,
  });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={handleClick}
        onPointerEnter={fineHover ? openOnHover : undefined}
        onPointerLeave={fineHover ? scheduleClose : undefined}
        onFocus={handleTriggerFocus}
        onBlur={scheduleFocusCheck}
      >
        {children ?? <BarChart3 size={size} strokeWidth={2.1} />}
      </button>
      {open &&
        createPortal(
          <TrafficPopoverPanel
            uuid={uuid}
            triggerRef={triggerRef}
            popoverRef={popoverRef}
            onFocusCapture={handlePopoverFocus}
            onBlurCapture={scheduleFocusCheck}
            onPointerEnter={fineHover ? openOnHover : undefined}
            onPointerLeave={fineHover ? scheduleClose : undefined}
          />,
          document.body,
        )}
    </>
  );
}

interface TrafficPopoverPanelProps extends Pick<
  React.HTMLAttributes<HTMLDivElement>,
  "onFocusCapture" | "onBlurCapture" | "onPointerEnter" | "onPointerLeave"
> {
  uuid: string;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  popoverRef: React.RefObject<HTMLDivElement | null>;
}

function TrafficPopoverPanel({
  uuid,
  triggerRef,
  popoverRef,
  ...handlers
}: TrafficPopoverPanelProps) {
  const traffic = useNodeTodayTraffic(uuid);
  const yesterday = useNodeYesterdayTraffic(uuid, true);
  // 两路数据的状态变化都会改变弹层高度，需要重新定位。
  const contentKey = [traffic, yesterday]
    .map((view) => [view.dataUpdatedAt, view.isError, view.isPending, view.stat != null].join())
    .join("|");
  const position = usePopoverPosition({ open: true, triggerRef, popoverRef, contentKey });

  return (
    <div
      ref={popoverRef}
      className="node-traffic-popover"
      role="dialog"
      aria-label="流量统计"
      tabIndex={-1}
      style={
        position
          ? { top: position.top, left: position.left }
          : { top: 0, left: 0, visibility: "hidden" }
      }
      {...handlers}
    >
      <TrafficPopoverBody traffic={traffic} yesterday={yesterday} />
    </div>
  );
}
