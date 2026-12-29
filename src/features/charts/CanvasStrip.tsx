import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import {
  currentDpr,
  normalizeWidth,
  subscribeToDpr,
  subscribeToVisibility,
  subscribeToWidth,
} from "./canvasObservers";
import { useStripInteraction, type CanvasStripInteraction } from "./useStripInteraction";

interface CanvasStripProps {
  className?: string;
  height: number;
  redrawKey?: string | number;
  draw: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    interaction: CanvasStripInteraction,
  ) => void;
  getHoverIndex?: (offsetX: number, width: number) => number | null;
  onHoverIndex?: (index: number | null) => void;
  /** 键盘可达的格子数；与 accessibleLabel 一起传才开启键盘操作（默认不开，
   * 只有大卡的延迟/丢包条传，列表与多任务页的同款条不进 Tab 顺序）。 */
  itemCount?: number;
  /** 键盘/读屏用的基础标签，如“延迟历史”。 */
  accessibleLabel?: string;
  /** 第 index 格的读数文本，如“10:00 - 10:05 · 23 ms”；返回 null 时该格无读数文本。 */
  getAccessibleText?: (index: number) => string | null;
}

/** 画布当前的 CSS 宽度与是否在视口附近（离屏时不绘制）。 */
function useCanvasViewport(canvasRef: RefObject<HTMLCanvasElement | null>) {
  const [width, setWidth] = useState(0);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const unsubscribeWidth = subscribeToWidth(canvas, setWidth);
    const unsubscribeVisibility = subscribeToVisibility(canvas, setVisible);
    // 仅旧浏览器的 observer 回退需要主动测量；现代浏览器的首帧不被同步布局读取阻塞。
    if (typeof ResizeObserver === "undefined") {
      setWidth(normalizeWidth(canvas.getBoundingClientRect().width));
    }
    return () => {
      unsubscribeWidth();
      unsubscribeVisibility();
    };
  }, [canvasRef]);

  return { width, visible };
}

/** 按缩放比准备位图与坐标系；重设尺寸会清空状态并重新分配位图，尺寸不变时跳过。 */
function prepareContext(canvas: HTMLCanvasElement, width: number, height: number, dpr: number) {
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelWidth) {
    canvas.width = pixelWidth;
  }
  if (canvas.height !== pixelHeight) {
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
  }
  return ctx;
}

export function CanvasStrip({
  className,
  height,
  redrawKey,
  draw,
  getHoverIndex,
  onHoverIndex,
  itemCount = 0,
  accessibleLabel,
  getAccessibleText,
}: CanvasStripProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { width, visible } = useCanvasViewport(canvasRef);
  const dpr = useSyncExternalStore(subscribeToDpr, currentDpr, () => 1);
  const keyboardEnabled = itemCount > 0 && accessibleLabel != null;
  const { interaction, activeIndex, pointerHandlers, keyboardHandlers } = useStripInteraction({
    width,
    keyboardCount: keyboardEnabled ? itemCount : 0,
    getHoverIndex,
    onHoverIndex,
  });

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible || width <= 0) {
      return;
    }
    const ctx = prepareContext(canvas, width, height, dpr);
    if (ctx) {
      draw(ctx, width, height, interaction);
    }
  }, [dpr, draw, height, interaction, redrawKey, visible, width]);

  const canvasProps = { ref: canvasRef, className, style: { width: "100%", height } };
  if (!keyboardEnabled) {
    return <canvas {...canvasProps} {...pointerHandlers} aria-hidden />;
  }

  // 读数文本同时进 aria-label 与 aria-live，读屏用户方向键移动时能听到逐格数值。
  const activeText = activeIndex != null ? (getAccessibleText?.(activeIndex) ?? "") : "";
  const reading = activeText ? `，${activeText}` : "";
  return (
    <>
      <canvas
        {...canvasProps}
        {...pointerHandlers}
        {...keyboardHandlers}
        tabIndex={0}
        role="group"
        aria-label={`${accessibleLabel}${reading}，使用左右方向键查看`}
      />
      <span className="sr-only" aria-live="polite">
        {activeText}
      </span>
    </>
  );
}
