// 所有 CanvasStrip 共享的尺寸 / 可见性 / 缩放比监听，避免每张卡片各建一个观察器。

type WidthListener = (width: number) => void;
type VisibilityListener = (visible: boolean) => void;

const observedWidths = new Map<Element, WidthListener>();
const fallbackResizeListeners = new Set<() => void>();
let sharedResizeObserver: ResizeObserver | null = null;
let fallbackResizeListening = false;
const observedVisibility = new Map<Element, VisibilityListener>();
let sharedIntersectionObserver: IntersectionObserver | null = null;

export function normalizeWidth(width: number) {
  return Number.isFinite(width) && width > 0 ? Math.round(width * 100) / 100 : 0;
}

export function subscribeToWidth(element: HTMLElement, listener: WidthListener) {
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

export function subscribeToVisibility(element: HTMLElement, listener: VisibilityListener) {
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

// 拖到不同缩放比的显示器时 DPR 会在 CSS 宽度不变的情况下变化,位图必须按新 DPR 重建,
// 否则整条发虚。matchMedia 的 resolution 查询只在离开当前值时触发一次,变化后要重新
// 绑定新值的查询;所有 CanvasStrip 共享一个监听。
const dprListeners = new Set<() => void>();
let dprQuery: MediaQueryList | null = null;

export function currentDpr() {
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

export function subscribeToDpr(listener: () => void) {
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
