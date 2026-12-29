import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { REDUCED_MOTION_QUERY, supportsFineHover } from "@/utils/mediaQuery";
import { moveCanvasStripIndex } from "./canvasStripKeyboard";
import { clamp, clamp01 } from "@/utils/hsl";
import { CANVAS_COLOR_FALLBACKS } from "./canvasColorFallbacks";

interface CanvasStripInteraction {
  hoverIndex: number | null;
  hoverProgress: number;
}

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

type WidthListener = (width: number) => void;
type VisibilityListener = (visible: boolean) => void;

const observedWidths = new Map<Element, WidthListener>();
const fallbackResizeListeners = new Set<() => void>();
let sharedResizeObserver: ResizeObserver | null = null;
let fallbackResizeListening = false;
const observedVisibility = new Map<Element, VisibilityListener>();
let sharedIntersectionObserver: IntersectionObserver | null = null;

function normalizeWidth(width: number) {
  return Number.isFinite(width) && width > 0 ? Math.round(width * 100) / 100 : 0;
}

function subscribeToWidth(element: HTMLElement, listener: WidthListener) {
  if (typeof ResizeObserver !== "undefined") {
    sharedResizeObserver ??= new ResizeObserver((entries) => {
      for (const entry of entries) {
        observedWidths.get(entry.target)?.(normalizeWidth(entry.contentRect.width));
      }
    });
    observedWidths.set(element, listener);
    sharedResizeObserver.observe(element);

    return () => {
      observedWidths.delete(element);
      sharedResizeObserver?.unobserve(element);
      if (observedWidths.size === 0) {
        sharedResizeObserver?.disconnect();
        sharedResizeObserver = null;
      }
    };
  }

  const update = () => listener(normalizeWidth(element.getBoundingClientRect().width));
  fallbackResizeListeners.add(update);
  if (!fallbackResizeListening) {
    fallbackResizeListening = true;
    window.addEventListener("resize", notifyFallbackResizeListeners);
  }

  return () => {
    fallbackResizeListeners.delete(update);
    if (fallbackResizeListeners.size === 0 && fallbackResizeListening) {
      fallbackResizeListening = false;
      window.removeEventListener("resize", notifyFallbackResizeListeners);
    }
  };
}

function notifyFallbackResizeListeners() {
  for (const listener of fallbackResizeListeners) {
    listener();
  }
}

function subscribeToVisibility(element: HTMLElement, listener: VisibilityListener) {
  if (typeof IntersectionObserver === "undefined") {
    listener(true);
    return () => undefined;
  }

  sharedIntersectionObserver ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        observedVisibility.get(entry.target)?.(entry.isIntersecting);
      }
    },
    { rootMargin: "160px 0px" },
  );
  observedVisibility.set(element, listener);
  sharedIntersectionObserver.observe(element);

  return () => {
    observedVisibility.delete(element);
    sharedIntersectionObserver?.unobserve(element);
    if (observedVisibility.size === 0) {
      sharedIntersectionObserver?.disconnect();
      sharedIntersectionObserver = null;
    }
  };
}

// 缓存 CSS 变量与最终 Canvas 合法色值，避免每张卡片每个柱子重绘都触发正则与 Canvas C++ 绑定校验。
const cssColorCache = new Map<string, string>();
const resolvedCanvasColorCache = new Map<string, string>();
let cssColorCacheKey: string | null = null;
let colorValidationContext: CanvasRenderingContext2D | null | undefined;

function extractCssVarName(color: string): string | null {
  return color.match(/^var\((--[^),\s]+)/)?.[1] ?? null;
}

function fallbackCanvasColor(varName: string | null): string {
  if (!varName) {
    return "#000000";
  }
  const appearance = document.documentElement.dataset.appearance === "dark" ? "dark" : "light";
  return CANVAS_COLOR_FALLBACKS[appearance][
    varName as keyof (typeof CANVAS_COLOR_FALLBACKS)["light"]
  ] ?? "#000000";
}

// 自定义配色不改变 appearance，需要显式失效。
export function clearCssColorCache() {
  cssColorCache.clear();
  resolvedCanvasColorCache.clear();
  cssColorCacheKey = null;
}

function resolveCssColor(color: string): string {
  const varName = extractCssVarName(color);
  if (!varName) {
    return color;
  }

  const appearance = document.documentElement.dataset.appearance ?? "";
  if (appearance !== cssColorCacheKey) {
    cssColorCacheKey = appearance;
    cssColorCache.clear();
    resolvedCanvasColorCache.clear();
  }

  const cached = cssColorCache.get(varName);
  if (cached !== undefined) {
    return cached || color;
  }

  const resolved = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  // 首帧空值不缓存，样式就绪后可重新解析。
  if (resolved) {
    cssColorCache.set(varName, resolved);
  }
  return resolved || color;
}

// canvas 的颜色解析器不认 color-mix()/calc()(如深色 --progress-bg 随 --dark-depth 混色),
// 借 DOM 的 color 属性让 CSS 引擎算成 rgb。键含替换后的变量值,深度/配色一变即天然失效。
let cssEngineProbe: HTMLElement | null = null;
const cssEngineColorCache = new Map<string, string | null>();

function resolveWithCssEngine(value: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  const cached = cssEngineColorCache.get(value);
  if (cached !== undefined) {
    return cached;
  }
  if (!cssEngineProbe) {
    cssEngineProbe = document.createElement("span");
    cssEngineProbe.style.display = "none";
    document.documentElement.appendChild(cssEngineProbe);
  }
  cssEngineProbe.style.color = "";
  cssEngineProbe.style.color = value;
  const resolved = cssEngineProbe.style.color
    ? getComputedStyle(cssEngineProbe).color.trim() || null
    : null;
  cssEngineColorCache.set(value, resolved);
  return resolved;
}

function canUseCanvasColor(color: string): boolean {
  if (typeof document === "undefined") {
    return true;
  }
  try {
    if (colorValidationContext === undefined) {
      colorValidationContext = document.createElement("canvas").getContext("2d");
    }
    const ctx = colorValidationContext;
    if (!ctx) {
      return true;
    }

    ctx.fillStyle = "#000001";
    ctx.fillStyle = color;
    if (ctx.fillStyle !== "#000001") {
      return true;
    }

    ctx.fillStyle = "#000002";
    ctx.fillStyle = color;
    return ctx.fillStyle !== "#000002";
  } catch {
    return false;
  }
}

function parseHexColor(color: string): { r: number; g: number; b: number } | null {
  const value = color.trim();
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(value);
  if (short) {
    return {
      r: parseInt(`${short[1]}${short[1]}`, 16),
      g: parseInt(`${short[2]}${short[2]}`, 16),
      b: parseInt(`${short[3]}${short[3]}`, 16),
    };
  }
  const full = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value);
  if (full) {
    return {
      r: parseInt(full[1], 16),
      g: parseInt(full[2], 16),
      b: parseInt(full[3], 16),
    };
  }
  return null;
}

// Canvas 兼容旧 WebKit：用通道插值代替 color-mix()。
export function mixSrgbTowardWhite(baseColor: string, baseWeight: number): string {
  const rgb = parseHexColor(baseColor);
  if (!rgb) {
    return baseColor;
  }
  const w = clamp01(baseWeight);
  const channel = (value: number) => Math.round(value * w + 255 * (1 - w));
  return `rgb(${channel(rgb.r)}, ${channel(rgb.g)}, ${channel(rgb.b)})`;
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const sat = clamp01(s / 100);
  const lig = clamp01(l / 100);
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const hp = ((((h % 360) + 360) % 360)) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) {
    [r, g, b] = [c, x, 0];
  }
  else if (hp < 2) {
    [r, g, b] = [x, c, 0];
  }
  else if (hp < 3) {
    [r, g, b] = [0, c, x];
  }
  else if (hp < 4) {
    [r, g, b] = [0, x, c];
  }
  else if (hp < 5) {
    [r, g, b] = [x, 0, c];
  }
  else {
    [r, g, b] = [c, 0, x];
  }
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

// 统一解析并校验 Canvas 颜色，不支持时回退到主题色。
export function safeCanvasColor(color: string): string {
  const appearance =
    typeof document !== "undefined" ? (document.documentElement.dataset.appearance ?? "") : "";
  if (appearance !== cssColorCacheKey) {
    cssColorCacheKey = appearance;
    cssColorCache.clear();
    resolvedCanvasColorCache.clear();
  }
  const hit = resolvedCanvasColorCache.get(color);
  if (hit !== undefined) {
    return hit;
  }

  const varName = extractCssVarName(color);
  const raw = varName ? resolveCssColor(color) : color;
  // 首帧样式表未就绪时变量可能暂为空串，仅对空值/原样未解出的 var() 跳过缓存。
  const canMemoize = !varName || cssColorCache.has(varName);
  let value = raw.trim();
  let finalColor: string;
  if (!value || /^var\(/i.test(value)) {
    finalColor = fallbackCanvasColor(varName);
  } else {
    if (/color-mix\(|calc\(/i.test(value)) {
      const resolved = resolveWithCssEngine(value);
      if (!resolved) {
        finalColor = fallbackCanvasColor(varName);
        if (canMemoize) {
          resolvedCanvasColorCache.set(color, finalColor);
        }
        return finalColor;
      }
      value = resolved;
    }

    const hsl = /^hsla?\(([^)]+)\)$/i.exec(value);
    if (hsl) {
      const parts = hsl[1]
        .replace(/\//g, " ")
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((part) => parseFloat(part));
      if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
        const { r, g, b } = hslToRgb(parts[0], parts[1], parts[2]);
        finalColor = `rgb(${r}, ${g}, ${b})`;
        if (canMemoize) {
          resolvedCanvasColorCache.set(color, finalColor);
        }
        return finalColor;
      }
    }
    finalColor = canUseCanvasColor(value) ? value : fallbackCanvasColor(varName);
  }

  if (canMemoize) {
    resolvedCanvasColorCache.set(color, finalColor);
  }
  return finalColor;
}

export function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const safeRadius = clamp(radius, 0, Math.min(width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + safeRadius, y);
  ctx.lineTo(x + width - safeRadius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + safeRadius);
  ctx.lineTo(x + width, y + height - safeRadius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - safeRadius, y + height);
  ctx.lineTo(x + safeRadius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - safeRadius);
  ctx.lineTo(x, y + safeRadius);
  ctx.quadraticCurveTo(x, y, x + safeRadius, y);
  ctx.closePath();
  ctx.fill();
}

// 拖到不同缩放比的显示器时 DPR 会在 CSS 宽度不变的情况下变化,位图必须按新 DPR 重建,
// 否则整条发虚。matchMedia 的 resolution 查询只在离开当前值时触发一次,变化后要重新
// 绑定新值的查询;所有 CanvasStrip 共享一个监听。
const dprListeners = new Set<() => void>();
let dprQuery: MediaQueryList | null = null;

function currentDpr() {
  if (typeof window === "undefined") {
    return 1;
  }
  const value = window.devicePixelRatio;
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function handleDprChange() {
  dprQuery?.removeEventListener("change", handleDprChange);
  bindDprQuery();
  for (const listener of dprListeners) {
    listener();
  }
}

function bindDprQuery() {
  dprQuery = window.matchMedia(`(resolution: ${currentDpr()}dppx)`);
  dprQuery.addEventListener("change", handleDprChange);
}

function subscribeToDpr(listener: () => void) {
  dprListeners.add(listener);
  if (dprListeners.size === 1) {
    bindDprQuery();
  }
  return () => {
    dprListeners.delete(listener);
    if (dprListeners.size === 0) {
      dprQuery?.removeEventListener("change", handleDprChange);
      dprQuery = null;
    }
  };
}

export function CanvasStrip({
  className,
  height,
  redrawKey,
  draw,
  getHoverIndex,
  onHoverIndex,
  itemCount,
  accessibleLabel,
  getAccessibleText,
}: CanvasStripProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastHoverIndexRef = useRef<number | null>(null);
  // 点按钉住的柱子索引:触屏没有悬停,点一下把提示钉住、再点取消;钉住期间悬停不抢
  // 提示,桌面点按同样可用(点按是除悬停外的第二条读数路径,不是替代)。
  const pinnedIndexRef = useRef<number | null>(null);
  const hoverAnimationFrameRef = useRef<number | null>(null);
  const interactionRef = useRef<CanvasStripInteraction>({ hoverIndex: null, hoverProgress: 0 });
  const [interaction, setInteraction] = useState<CanvasStripInteraction>(interactionRef.current);
  const [width, setWidth] = useState(0);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");
  const dpr = useSyncExternalStore(subscribeToDpr, currentDpr, () => 1);

  // 键盘选中的格子（与 CompactNodeCard 的 HealthBars 同语义）：指针悬停时悬停优先，
  // 指针离开后回到键盘选中的格子；失焦时清掉。只在传了 itemCount + accessibleLabel 时启用。
  const keyboardEnabled = itemCount != null && itemCount > 0 && accessibleLabel != null;
  const [keyboardIndex, setKeyboardIndex] = useState<number | null>(null);
  // 格子数变少导致键盘选中越界时清掉，避免指到不存在的格子。
  useEffect(() => {
    if (keyboardIndex != null && itemCount != null && keyboardIndex >= itemCount) {
      setKeyboardIndex(null);
    }
  }, [itemCount, keyboardIndex]);

  const commitInteraction = (next: CanvasStripInteraction) => {
    interactionRef.current = next;
    setInteraction(next);
  };

  // 当前格：指针悬停优先，键盘选中兜底；读数文本同时进 aria-label 与 aria-live，
  // 读屏用户方向键移动时能听到逐格数值。
  const activeIndex = interaction.hoverIndex ?? keyboardIndex;
  const activeText =
    keyboardEnabled && activeIndex != null ? (getAccessibleText?.(activeIndex) ?? null) : null;
  const keyboardAriaLabel = keyboardEnabled
    ? `${accessibleLabel}${activeText ? `，${activeText}` : ""}，使用左右方向键查看`
    : undefined;

  const selectKeyboardIndex = (next: number) => {
    setKeyboardIndex(next);
    commitInteraction({ hoverIndex: next, hoverProgress: 1 });
    onHoverIndex?.(next);
  };

  const handleFocus = () => {
    if (!keyboardEnabled || keyboardIndex != null) {
      return;
    }
    // 与 CompactNodeCard 的 HealthBars 一致：细指针设备聚焦时默认选中最新一格；
    // 触屏没有悬停，不自动选中，留给方向键/点按。
    if (!supportsFineHover()) {
      return;
    }
    selectKeyboardIndex((itemCount ?? 1) - 1);
  };

  const handleBlur = () => {
    if (!keyboardEnabled) {
      return;
    }
    setKeyboardIndex(null);
    // 指针仍悬停/钉住时不抢提示；否则清掉键盘选中的提示。
    if (lastHoverIndexRef.current !== null || pinnedIndexRef.current !== null) {
      return;
    }
    commitInteraction({ hoverIndex: null, hoverProgress: 0 });
    onHoverIndex?.(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!keyboardEnabled || itemCount == null) {
      return;
    }
    const next = moveCanvasStripIndex(
      keyboardIndex ?? interaction.hoverIndex,
      event.key,
      itemCount,
    );
    if (next == null) {
      return;
    }
    event.preventDefault();
    selectKeyboardIndex(next);
  };

  const animateHover = (hoverIndex: number | null, target: 0 | 1) => {
    if (hoverAnimationFrameRef.current != null) {
      cancelAnimationFrame(hoverAnimationFrameRef.current);
      hoverAnimationFrameRef.current = null;
    }

    const current = interactionRef.current;
    // 横向扫过相邻柱时沿用当前强度，避免每跨一格都从 0 开始造成闪烁。
    const startProgress = current.hoverProgress;
    const start = performance.now();
    const duration = 150 * Math.abs(target - startProgress);
    const reduceMotion = window.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;

    if (reduceMotion || duration <= 0) {
      commitInteraction({ hoverIndex: target === 0 ? null : hoverIndex, hoverProgress: target });
      return;
    }

    commitInteraction({ hoverIndex, hoverProgress: startProgress });
    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      const hoverProgress = startProgress + (target - startProgress) * eased;
      const done = elapsed >= 1;
      commitInteraction({
        hoverIndex: done && target === 0 ? null : hoverIndex,
        hoverProgress: done ? target : hoverProgress,
      });
      hoverAnimationFrameRef.current = done ? null : requestAnimationFrame(tick);
    };
    hoverAnimationFrameRef.current = requestAnimationFrame(tick);
  };

  useEffect(
    () => () => {
      if (hoverAnimationFrameRef.current != null) {
        cancelAnimationFrame(hoverAnimationFrameRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const updateWidth = (nextWidth: number) => {
      setWidth((current) => (current === nextWidth ? current : nextWidth));
    };

    const unsubscribeWidth = subscribeToWidth(canvas, updateWidth);
    const unsubscribeVisibility = subscribeToVisibility(canvas, setVisible);
    // 仅旧浏览器的 observer 回退需要主动测量；现代浏览器的首帧不被同步布局读取阻塞。
    if (typeof ResizeObserver === "undefined") {
      updateWidth(normalizeWidth(canvas.getBoundingClientRect().width));
    }
    return () => {
      unsubscribeWidth();
      unsubscribeVisibility();
    };
  }, []);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible || width <= 0) {
      return;
    }

    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));

    // 重设 canvas 尺寸会清空状态并重新分配位图；数据重绘时尺寸通常没有变化。
    if (canvas.width !== pixelWidth) {
      canvas.width = pixelWidth;
    }
    if (canvas.height !== pixelHeight) {
      canvas.height = pixelHeight;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    draw(ctx, width, height, interaction);
  }, [dpr, draw, height, interaction, redrawKey, visible, width]);

  const handlePointerLeave = () => {
    if (pinnedIndexRef.current !== null) {
      return;
    }
    if (lastHoverIndexRef.current === null) {
      return;
    }
    const previous = lastHoverIndexRef.current;
    lastHoverIndexRef.current = null;
    // 键盘选中过格子时回到键盘选中的格子（与 Compact 的悬停优先、选中兜底一致），
    // 没选过才清掉提示。
    if (keyboardIndex != null) {
      commitInteraction({ hoverIndex: keyboardIndex, hoverProgress: 1 });
      onHoverIndex?.(keyboardIndex);
      return;
    }
    animateHover(previous, 0);
    onHoverIndex?.(null);
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!getHoverIndex || width <= 0) {
      return;
    }
    const index = getHoverIndex(event.nativeEvent.offsetX, width);
    if (index == null) {
      return;
    }
    if (pinnedIndexRef.current === index) {
      pinnedIndexRef.current = null;
      lastHoverIndexRef.current = null;
      animateHover(index, 0);
      onHoverIndex?.(null);
      return;
    }
    pinnedIndexRef.current = index;
    lastHoverIndexRef.current = index;
    commitInteraction({ hoverIndex: index, hoverProgress: 1 });
    onHoverIndex?.(index);
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (pinnedIndexRef.current !== null) {
      return;
    }
    if (!supportsFineHover(event.pointerType)) {
      if (lastHoverIndexRef.current !== null) {
        handlePointerLeave();
      }
      return;
    }
    if (!getHoverIndex || width <= 0) {
      return;
    }
    const next = getHoverIndex(event.nativeEvent.offsetX, width);
    if (next === lastHoverIndexRef.current) {
      return;
    }
    lastHoverIndexRef.current = next;
    animateHover(next, next == null ? 0 : 1);
    onHoverIndex?.(next);
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        className={className}
        style={{ width: "100%", height }}
        aria-hidden={keyboardEnabled ? undefined : true}
        tabIndex={keyboardEnabled ? 0 : undefined}
        role={keyboardEnabled ? "group" : undefined}
        aria-label={keyboardAriaLabel}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      />
      {keyboardEnabled && (
        <span className="sr-only" aria-live="polite">
          {activeText ?? ""}
        </span>
      )}
    </>
  );
}
