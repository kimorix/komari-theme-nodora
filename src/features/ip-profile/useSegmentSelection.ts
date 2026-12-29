import * as React from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent, RefObject } from "react";
import { moveSegmentCell } from "./segmentNavigation";

function hostAt(event: MouseEvent | PointerEvent): number | null {
  const host = (event.target as HTMLElement).dataset.host;
  return host == null ? null : Number(host);
}

/** 划过选中按帧节流：一帧内多次移动只提交最后一格。 */
function useThrottledPick(onPick: (host: number) => void) {
  const frameRef = React.useRef(0);
  const pendingRef = React.useRef<number | null>(null);

  // 方向键移动、点按、指针移出前都要先取消：旧的划过值不得再经 rAF 回调覆盖新的选中格。
  const cancel = React.useCallback(() => {
    window.cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
    pendingRef.current = null;
  }, []);
  React.useEffect(() => cancel, [cancel]);

  const schedule = (host: number) => {
    pendingRef.current = host;
    frameRef.current ||= window.requestAnimationFrame(() => {
      const next = pendingRef.current;
      cancel();
      if (next != null) {
        onPick(next);
      }
    });
  };
  return { schedule, cancel };
}

/**
 * 网格的当前格（描边、播报）与打开详情的格子。
 * 鼠标划过、触屏点按、方向键三条路径共用；浮层关闭后焦点回到被点开的格子。
 */
export function useSegmentSelection(selfHost: number, gridRef: RefObject<HTMLElement | null>) {
  const [active, setActive] = React.useState(selfHost);
  const [openHost, setOpenHost] = React.useState<number | null>(null);
  /** 键盘导航后鼠标移出网格，不把当前格拉回本机。 */
  const usedKeyboardRef = React.useRef(false);
  const lastOpenHostRef = React.useRef<number | null>(null);
  const throttledPick = useThrottledPick(setActive);

  const close = React.useCallback(() => setOpenHost(null), []);

  React.useEffect(() => {
    if (openHost != null) {
      lastOpenHostRef.current = openHost;
      return;
    }
    const host = lastOpenHostRef.current;
    lastOpenHostRef.current = null;
    if (host != null) {
      gridRef.current?.querySelector<HTMLElement>(`[data-host="${host}"]`)?.focus();
    }
  }, [gridRef, openHost]);

  /** 没开时打开；开着时点别的格子直接切换、点当前格子关掉。 */
  const toggle = (host: number) => {
    setActive(host);
    setOpenHost((current) => (current === host ? null : host));
  };

  const onPointerOver = (event: PointerEvent) => {
    usedKeyboardRef.current = false;
    // 触屏在网格上滑动滚动时会连续触发 pointerover：不改选中格，描边不乱跳。
    const host = event.pointerType === "touch" ? null : hostAt(event);
    if (host != null) {
      throttledPick.schedule(host);
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    usedKeyboardRef.current = false;
    throttledPick.cancel();
    const host = hostAt(event);
    if (host != null) {
      setActive(host);
    }
  };

  const onPointerLeave = (event: PointerEvent) => {
    throttledPick.cancel();
    // 鼠标移出网格回到本机；触屏点选的格子保持住，方便看清。
    if (event.pointerType === "mouse" && !usedKeyboardRef.current) {
      setActive(selfHost);
    }
  };

  const onClick = (event: MouseEvent) => {
    const host = hostAt(event);
    if (host != null) {
      toggle(host);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    usedKeyboardRef.current = true;
    throttledPick.cancel();
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggle(active);
      return;
    }
    const next = moveSegmentCell(active, event.key);
    if (next == null) {
      return;
    }
    event.preventDefault();
    setActive(next);
    // 浮层开着时跟着换到新格子。
    setOpenHost((current) => (current == null ? null : next));
  };

  return {
    active,
    openHost,
    close,
    gridHandlers: { onPointerOver, onPointerDown, onPointerLeave, onClick, onKeyDown },
  };
}
