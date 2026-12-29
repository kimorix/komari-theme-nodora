import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { REDUCED_MOTION_QUERY, supportsFineHover } from "@/utils/mediaQuery";
import { moveCanvasStripIndex } from "./canvasStripKeyboard";

const HOVER_ANIMATION_MS = 150;

/** 当前高亮的格子及其动画进度（0–1），绘制函数据此画强调效果。 */
export interface CanvasStripInteraction {
  hoverIndex: number | null;
  hoverProgress: number;
}

const IDLE: CanvasStripInteraction = { hoverIndex: null, hoverProgress: 0 };

function easeOutCubic(progress: number) {
  return 1 - Math.pow(1 - progress, 3);
}

/** 高亮进度的淡入淡出动画。 */
function useHoverAnimation() {
  const [interaction, setInteraction] = useState<CanvasStripInteraction>(IDLE);
  const currentRef = useRef(interaction);
  const frameRef = useRef<number | null>(null);

  const commit = (next: CanvasStripInteraction) => {
    currentRef.current = next;
    setInteraction(next);
  };

  const cancel = () => {
    if (frameRef.current != null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  };

  const animate = (hoverIndex: number | null, target: 0 | 1) => {
    cancel();
    // 横向扫过相邻柱时沿用当前强度，避免每跨一格都从 0 开始造成闪烁。
    const startProgress = currentRef.current.hoverProgress;
    const start = performance.now();
    const duration = HOVER_ANIMATION_MS * Math.abs(target - startProgress);
    const finish = () =>
      commit({ hoverIndex: target === 0 ? null : hoverIndex, hoverProgress: target });
    const reduceMotion = window.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
    if (reduceMotion || duration <= 0) {
      finish();
      return;
    }

    commit({ hoverIndex, hoverProgress: startProgress });
    const tick = (now: number) => {
      const elapsed = (now - start) / duration;
      if (elapsed >= 1) {
        frameRef.current = null;
        finish();
        return;
      }
      const hoverProgress = startProgress + (target - startProgress) * easeOutCubic(elapsed);
      commit({ hoverIndex, hoverProgress });
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => cancel, []);

  return { interaction, commit, animate };
}

interface StripInteractionOptions {
  width: number;
  /** 键盘可达的格子数；0 表示不启用键盘操作。 */
  keyboardCount: number;
  getHoverIndex?: (offsetX: number, width: number) => number | null;
  onHoverIndex?: (index: number | null) => void;
}

/**
 * 历史条的读数交互：指针悬停、点按钉住、键盘逐格移动三条路径，悬停优先、键盘选中兜底。
 */
export function useStripInteraction({
  width,
  keyboardCount,
  getHoverIndex,
  onHoverIndex,
}: StripInteractionOptions) {
  const { interaction, commit, animate } = useHoverAnimation();
  const hoverIndexRef = useRef<number | null>(null);
  // 点按钉住的格子：触屏没有悬停，点一下把提示钉住、再点取消；钉住期间悬停不抢提示，
  // 桌面点按同样可用（点按是除悬停外的第二条读数路径，不是替代）。
  const pinnedIndexRef = useRef<number | null>(null);
  const [keyboardIndex, setKeyboardIndex] = useState<number | null>(null);

  // 格子数变少导致键盘选中越界时清掉，避免指到不存在的格子。
  useEffect(() => {
    if (keyboardIndex != null && keyboardIndex >= keyboardCount) {
      setKeyboardIndex(null);
    }
  }, [keyboardCount, keyboardIndex]);

  /** 立即高亮某格（不走动画）；null 清除高亮。 */
  const highlight = (index: number | null) => {
    commit(index == null ? IDLE : { hoverIndex: index, hoverProgress: 1 });
    onHoverIndex?.(index);
  };

  const fadeOut = (index: number) => {
    hoverIndexRef.current = null;
    animate(index, 0);
    onHoverIndex?.(null);
  };

  const selectKeyboardIndex = (index: number) => {
    setKeyboardIndex(index);
    highlight(index);
  };

  const onFocus = () => {
    // 细指针设备聚焦时默认选中最新一格；触屏没有悬停，不自动选中，留给方向键/点按。
    if (keyboardCount > 0 && keyboardIndex == null && supportsFineHover()) {
      selectKeyboardIndex(keyboardCount - 1);
    }
  };

  const onBlur = () => {
    if (keyboardCount === 0) {
      return;
    }
    setKeyboardIndex(null);
    // 指针仍悬停/钉住时不抢提示；否则清掉键盘选中的提示。
    if (hoverIndexRef.current === null && pinnedIndexRef.current === null) {
      highlight(null);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const current = keyboardIndex ?? interaction.hoverIndex;
    const next = moveCanvasStripIndex(current, event.key, keyboardCount);
    if (next != null) {
      event.preventDefault();
      selectKeyboardIndex(next);
    }
  };

  const onPointerLeave = () => {
    const previous = hoverIndexRef.current;
    if (pinnedIndexRef.current !== null || previous === null) {
      return;
    }
    // 键盘选中过格子时回到键盘选中的格子，没选过才清掉提示。
    if (keyboardIndex != null) {
      hoverIndexRef.current = null;
      highlight(keyboardIndex);
    } else {
      fadeOut(previous);
    }
  };

  const indexAtPointer = (event: PointerEvent) =>
    getHoverIndex && width > 0 ? getHoverIndex(event.nativeEvent.offsetX, width) : null;

  const onPointerDown = (event: PointerEvent) => {
    const index = indexAtPointer(event);
    if (index == null) {
      return;
    }
    if (pinnedIndexRef.current === index) {
      pinnedIndexRef.current = null;
      fadeOut(index);
      return;
    }
    pinnedIndexRef.current = index;
    hoverIndexRef.current = index;
    highlight(index);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (pinnedIndexRef.current !== null) {
      return;
    }
    if (!supportsFineHover(event.pointerType)) {
      onPointerLeave();
      return;
    }
    const next = indexAtPointer(event);
    if (next === hoverIndexRef.current) {
      return;
    }
    hoverIndexRef.current = next;
    animate(next, next == null ? 0 : 1);
    onHoverIndex?.(next);
  };

  return {
    interaction,
    activeIndex: interaction.hoverIndex ?? keyboardIndex,
    pointerHandlers: { onPointerDown, onPointerMove, onPointerLeave },
    keyboardHandlers: { onFocus, onBlur, onKeyDown },
  };
}
