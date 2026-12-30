import * as React from "react";

const GRID_CHART_DEFAULT = { w: 320, h: 132 };

const GRID_CHART_HEIGHT = 132;

const WIDE_CHART_GUTTER = 96;

const WIDE_CHART_HEIGHT = 340;

const WIDE_CHART_TABLET_HEIGHT = 300;

const WIDE_CHART_MOBILE_HEIGHT = 260;

const CHART_WIDTH_STEP = 8;

function wideChartHeight(viewportWidth: number) {
  if (viewportWidth < 720) {
    return WIDE_CHART_MOBILE_HEIGHT;
  }
  return viewportWidth < 1024 ? WIDE_CHART_TABLET_HEIGHT : WIDE_CHART_HEIGHT;
}

function gridChartHeight(viewportWidth: number) {
  return viewportWidth < 768 ? 136 : GRID_CHART_HEIGHT;
}

function computeChartSize(
  mode: "grid" | "wide",
  viewportWidth: number,
  containerWidth = 0,
): { w: number; h: number } {
  const isWide = mode === "wide";
  const fallbackWidth = isWide ? viewportWidth - WIDE_CHART_GUTTER : GRID_CHART_DEFAULT.w;
  const width = containerWidth > 0 ? containerWidth : fallbackWidth;
  return {
    w: Math.max(1, Math.floor(width / CHART_WIDTH_STEP) * CHART_WIDTH_STEP),
    h: isWide ? wideChartHeight(viewportWidth) : gridChartHeight(viewportWidth),
  };
}

export function useResponsiveChartSize(mode: "grid" | "wide") {
  const [size, setSize] = React.useState(
    mode === "grid"
      ? GRID_CHART_DEFAULT
      : { w: 1280, h: WIDE_CHART_HEIGHT },
  );
  const nodeRef = React.useRef<HTMLDivElement | null>(null);
  const frameRef = React.useRef<number | null>(null);
  const observerRef = React.useRef<ResizeObserver | null>(null);

  const apply = React.useCallback(() => {
    const next = computeChartSize(mode, window.innerWidth, nodeRef.current?.clientWidth);
    setSize((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
  }, [mode]);

  const scheduleApply = React.useCallback(() => {
    if (frameRef.current != null) {
      return;
    }
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      apply();
    });
  }, [apply]);

  const observeNode = React.useCallback(
    (node: HTMLDivElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (node && typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(scheduleApply);
        observer.observe(node);
        observerRef.current = observer;
      }
    },
    [scheduleApply],
  );

  const ref = React.useCallback(
    (node: HTMLDivElement | null) => {
      nodeRef.current = node;
      observeNode(node);
      if (node) {
        apply();
      }
    },
    [apply, observeNode],
  );

  React.useEffect(() => {
    observeNode(nodeRef.current);
    apply();
    window.addEventListener("resize", scheduleApply);
    return () => {
      window.removeEventListener("resize", scheduleApply);
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (frameRef.current != null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [apply, observeNode, scheduleApply]);

  return { ...size, ref };
}
