import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { clamp } from "@/utils/numbers";
import { pad2 } from "@/utils/format";
import type uPlot from "uplot";

// 共享的图表配色。LoadChart 按指标 (cpu/memory/…) 取色，PingChart 按 task 循环取色；
// 两者都取自这一处单一来源，避免 hex 值在两个图表间漂移。
export const CHART_PALETTE = {
  cpu: "#5d88ff",
  memory: "#a35cf5",
  disk: "#f1873d",
  success: "#61c08f",
  warning: "#d4a54a",
} as const;

// 备用定性色板（仅缺少总数时用）；正常走下面的 OKLCH 生成。
const CHART_SERIES_COLORS = [
  "#4878d0", // 蓝
  "#ee854a", // 橙
  "#6acc64", // 绿
  "#d65f5f", // 红
  "#956cb4", // 紫
  "#8c613c", // 棕
  "#dc7ec0", // 粉
  "#4aa7a0", // 青
  "#c7b446", // 芥黄
  "#82c6e2", // 浅蓝
] as const;

let oklchSupported: boolean | null = null;
function supportsOklch(): boolean {
  if (oklchSupported === null) {
    oklchSupported =
      typeof window !== "undefined" &&
      typeof window.CSS !== "undefined" &&
      typeof window.CSS.supports === "function" &&
      window.CSS.supports("color", "oklch(0.7 0.2 120 / 0.85)");
  }
  return oklchSupported;
}

function colorForSeries(index: number, total?: number): string {
  // 没有总数时（防御性调用）退回精选板。
  if (typeof total !== "number" || total <= 0) {
    return CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length];
  }
  // 色相按总数均分，用 OKLCH 渲染：固定明度让每条线一样亮、中等彩度不刺眼、0.85 透明度让密集区
  // 混色不互相盖死；不支持则降级 HSL。
  const hue = Math.round((index * 360) / total);
  return supportsOklch()
    ? `oklch(0.7 0.2 ${hue} / 0.95)`
    : `hsl(${hue}, 50%, 60%)`;
}

// uPlot 图表的坐标轴网格/文字颜色。单一来源，避免 LoadChart 和 PingChart 在 dark/light 字面量上漂移。
export function getAxisColors(isDark: boolean): { grid: string; text: string } {
  return {
    grid: isDark ? "rgba(255,255,255,0.065)" : "rgba(0,0,0,0.08)",
    text: isDark ? "#a5a5aa" : "#52525b",
  };
}

// ---- 详情页图表主题（v1.5 详情页重设计）----
// 统一靛蓝强调色系：主序列永远是品牌靛蓝（与 --accent-500 一致），第二序列用青绿对比，
// 其余按「靛蓝 → 青 → 琥珀 → 玫红 → 紫 → 天蓝」依次取色。网格只保留横线且极淡，
// 让数据线本身成为视觉焦点。流量页等其它图表仍用上面的 CHART_PALETTE / getAxisColors。
const DETAIL_SERIES_LIGHT = ["#5b6cf9", "#14b8a6", "#e8a33d", "#e45b8f", "#8b5cf6", "#0ea5e9", "#65a30d", "#f97316"] as const;
const DETAIL_SERIES_DARK = ["#7c8cff", "#2dd4bf", "#f2b85b", "#f47ba6", "#a78bfa", "#38bdf8", "#a3d94a", "#fb923c"] as const;

interface DetailChartTheme {
  grid: string;
  text: string;
  font: string;
  series: readonly string[];
}

export function getDetailChartTheme(isDark: boolean): DetailChartTheme {
  return {
    grid: isDark ? "rgba(255,255,255,0.05)" : "rgba(15,23,42,0.055)",
    text: isDark ? "#727c8d" : "#8a94a6",
    font: '500 11px "Inter Variable", Inter, system-ui, sans-serif',
    series: isDark ? DETAIL_SERIES_DARK : DETAIL_SERIES_LIGHT,
  };
}

/** 第 index 条线路 / 序列的颜色：靛蓝打头，超出色板后用 OKLCH 均分色相兜底。 */
export function detailSeriesColor(index: number, isDark: boolean): string {
  const palette = isDark ? DETAIL_SERIES_DARK : DETAIL_SERIES_LIGHT;
  if (index < palette.length) {
    return palette[index];
  }
  return colorForSeries(index, index + 1);
}

let colorProbe: CanvasRenderingContext2D | null | undefined;

/**
 * 读 <html> 上某个 CSS 变量当前生效的颜色并归一成 #rrggbb（uPlot/canvas 需要实色字符串，
 * 面积渐变也只认 hex）。变量缺失或解析不了时用 fallback。
 */
export function readCssColorHex(cssVar: string, fallback: string): string {
  if (typeof document === "undefined") {
    return fallback;
  }
  const raw = getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
  if (!raw) {
    return fallback;
  }
  if (/^#[0-9a-f]{6}$/i.test(raw)) {
    return raw.toLowerCase();
  }
  try {
    if (colorProbe === undefined) {
      colorProbe = document.createElement("canvas").getContext("2d");
    }
    if (!colorProbe) {
      return fallback;
    }
    colorProbe.fillStyle = "#000000";
    colorProbe.fillStyle = raw;
    const normalized = String(colorProbe.fillStyle);
    return /^#[0-9a-f]{6}$/i.test(normalized) ? normalized.toLowerCase() : fallback;
  } catch {
    return fallback;
  }
}

function withAlpha(hex: string, alpha: number) {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) {
    return hex;
  }
  const value = parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

/** uPlot 面积填充：自上而下由 `alpha` 渐隐到 0，比整块平涂更轻。 */
export function detailAreaFill(color: string, alpha = 0.16) {
  return (u: uPlot) => {
    const { top, height } = u.bbox;
    if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) {
      return withAlpha(color, alpha * 0.5);
    }
    const gradient = u.ctx.createLinearGradient(0, top, 0, top + height);
    gradient.addColorStop(0, withAlpha(color, alpha));
    gradient.addColorStop(1, withAlpha(color, 0));
    return gradient;
  };
}

// uPlot 图表 (LoadChart / PingChart) 共享的悬停 tooltip 状态结构。
export interface ChartTooltipState {
  show: boolean;
  left: number;
  top: number;
  rows: Array<{ label: string; value: string; color: string }>;
  time: string;
}

export const EMPTY_CHART_TOOLTIP: ChartTooltipState = {
  show: false,
  left: 0,
  top: 0,
  rows: [],
  time: "",
};

export interface TimeRangeOption {
  label: string;
  value: number;
}

// load 和 ping 共用同一套历史区间预设；唯一区别是是否在前面加 "实时" 选项，这由
// buildHistoryRangeOptions 的 includeRealtime 标志处理，而非改预设列表本身。
const TIME_RANGE_OPTIONS: TimeRangeOption[] = [
  { label: "1 小时", value: 1 },
  { label: "4 小时", value: 4 },
  { label: "1 天", value: 24 },
  { label: "7 天", value: 168 },
  { label: "30 天", value: 720 },
];

// Ping 详情只保留高分辨率仍有观察价值的四档。metric store 虽可保留更久，
// 但 30/90 天会退化到小时级 rollup，不再放进详情页快捷范围。
const PING_TIME_RANGE_OPTIONS: TimeRangeOption[] = TIME_RANGE_OPTIONS.filter(
  (option) => option.value <= 168,
);

function formatRangeLabel(hours: number) {
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} 天`;
  }

  return `${hours} 小时`;
}

function buildHistoryRangeOptions(
  presets: TimeRangeOption[],
  maxHours: number | null | undefined,
  includeRealtime: boolean,
) {
  const options = includeRealtime ? [{ label: "实时", value: 0 }] : [];
  if (!Number.isFinite(maxHours) || !maxHours || maxHours <= 0) {
    return [...options, ...presets];
  }

  const safeMaxHours = Math.floor(maxHours);
  const resolved = presets.filter((option) => option.value <= safeMaxHours);
  const hasExactMatch = resolved.some((option) => option.value === safeMaxHours);
  const largestPreset = presets[presets.length - 1]?.value ?? 0;

  // 保留时间大于前端最长快捷档时，不再把它动态追加成 90 天等超长按钮。
  // 小于最长档的非标准保留时间仍会显示，避免让用户选到后端已清理的数据范围。
  if (safeMaxHours > 0 && safeMaxHours < largestPreset && !hasExactMatch) {
    resolved.push({
      label: formatRangeLabel(safeMaxHours),
      value: safeMaxHours,
    });
  }

  return [...options, ...resolved];
}

export function buildLoadTimeRangeOptions(maxHours: number | null | undefined) {
  return buildHistoryRangeOptions(TIME_RANGE_OPTIONS, maxHours, true);
}

export function buildPingTimeRangeOptions(maxHours: number | null | undefined) {
  if (!Number.isFinite(maxHours) || !maxHours || maxHours <= 0) {
    return [...PING_TIME_RANGE_OPTIONS];
  }
  const safeMaxHours = Math.floor(maxHours);
  if (safeMaxHours < 1) {
    // 保留期不足 1 小时：直接 filter 会得空列表，Instance 的默认 4h 随之越界、
    // RangeSelector 一个按钮也没有却仍以 4h 请求超出保留期的数据。
    // 仍给一个最小可用档（1 小时），保证列表非空、默认值落在列表内。
    return [{ label: "1 小时", value: 1 }];
  }
  return PING_TIME_RANGE_OPTIONS.filter((option) => option.value <= safeMaxHours);
}

const GRID_CHART_DEFAULT = { w: 320, h: 132 };
const GRID_CHART_HEIGHT = 132;
const WIDE_CHART_GUTTER = 96;
const WIDE_CHART_HEIGHT = 340;
const WIDE_CHART_TABLET_HEIGHT = 300;
const WIDE_CHART_MOBILE_HEIGHT = 260;
const CHART_WIDTH_STEP = 8;

export function toChartSeconds(value: string | number): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return 0;
    }
    return value > 1_000_000_000_000 ? value / 1000 : value;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed / 1000;
}


function getDateParts(timestampSeconds: number) {
  const date = new Date(timestampSeconds * 1000);
  return {
    year: date.getFullYear(),
    month: pad2(date.getMonth() + 1),
    day: pad2(date.getDate()),
    hour: pad2(date.getHours()),
    minute: pad2(date.getMinutes()),
    second: pad2(date.getSeconds()),
  };
}

function formatAxisTime(timestampSeconds: number, rangeHours: number) {
  const parts = getDateParts(timestampSeconds);
  if (rangeHours >= 72) {
    return `${parts.month}/${parts.day}`;
  }
  return `${parts.hour}:${parts.minute}`;
}

export function createTimeAxisFormatter(rangeHours: number) {
  return (_self: uPlot, splits: number[]): string[] =>
    splits.map((value) => formatAxisTime(value, rangeHours));
}

function formatTooltipTime(timestampSeconds: number, rangeHours = 0): string {
  const parts = getDateParts(timestampSeconds);
  if (rangeHours >= 24) {
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
  }
  return `${parts.hour}:${parts.minute}:${parts.second}`;
}

export function formatChartCoverageTime(timestampSeconds: number): string {
  const parts = getDateParts(timestampSeconds);
  return `${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`;
}

function getChartTooltipPosition({
  containerWidth,
  containerHeight,
  anchorX,
  anchorY,
  rowCount,
  estimatedWidth = 188,
}: {
  containerWidth: number;
  containerHeight: number;
  anchorX: number;
  anchorY: number;
  rowCount: number;
  estimatedWidth?: number;
}) {
  const margin = 10;
  const offsetX = 18;
  const offsetY = 16;
  const estimatedHeight = 34 + rowCount * 22;
  const maxLeft = Math.max(margin, containerWidth - estimatedWidth - margin);
  const maxTop = Math.max(margin, containerHeight - estimatedHeight - margin);

  let left =
    anchorX + estimatedWidth + offsetX <= containerWidth - margin
      ? anchorX + offsetX
      : anchorX - estimatedWidth - offsetX;
  left = clamp(left, margin, maxLeft);

  let top = anchorY - estimatedHeight - offsetY;
  if (top < margin) {
    top = anchorY + offsetY;
  }
  top = clamp(top, margin, maxTop);

  return { left, top };
}

export function buildChartTooltipHooks({
  dataRef,
  rangeHours,
  estimatedWidth,
  setTooltip,
  buildRows,
}: {
  dataRef: { readonly current: uPlot.AlignedData };
  rangeHours: number;
  estimatedWidth: number;
  setTooltip: Dispatch<SetStateAction<ChartTooltipState>>;
  buildRows: (idx: number) => ChartTooltipState["rows"];
}): {
  onInit: (u: uPlot) => void;
  onDestroy: (u: uPlot) => void;
  onSetCursor: (u: uPlot) => void;
} {
  let frame: number | null = null;
  let view: Window | null = null;
  const cancelScheduled = () => {
    if (frame != null) {
      view?.cancelAnimationFrame(frame);
    }
    frame = null;
  };
  const hide = () => {
    cancelScheduled();
    setTooltip((prev) => (prev.show ? { ...prev, show: false } : prev));
  };
  const update = (u: uPlot) => {
    frame = null;
    const idx = u.cursor.idx;
    if (idx == null || idx < 0) {
      hide();
      return;
    }
    const timestamp = dataRef.current[0]?.[idx];
    if (typeof timestamp !== "number") {
      hide();
      return;
    }
    const bbox = u.root.getBoundingClientRect();
    const anchorX = u.over.offsetLeft + u.valToPos(timestamp, "x");
    const anchorY =
      u.over.offsetTop +
      (typeof u.cursor.top === "number" ? u.cursor.top : u.over.clientHeight * 0.5);
    const rows = buildRows(idx);
    const position = getChartTooltipPosition({
      containerWidth: bbox.width,
      containerHeight: bbox.height,
      anchorX,
      anchorY,
      rowCount: rows.length,
      estimatedWidth,
    });
    setTooltip({
      show: true,
      left: position.left,
      top: position.top,
      rows,
      time: formatTooltipTime(timestamp, rangeHours),
    });
  };
  return {
    onInit: (u) => {
      view = u.root.ownerDocument.defaultView;
      u.root.addEventListener("mouseleave", hide);
    },
    onDestroy: (u) => {
      cancelScheduled();
      u.root.removeEventListener("mouseleave", hide);
      view = null;
    },
    onSetCursor: (u) => {
      if (!view) {
        view = u.root.ownerDocument.defaultView;
      }
      if (frame != null) {
        return;
      }
      frame = view?.requestAnimationFrame(() => update(u)) ?? null;
      if (frame == null) {
        update(u);
      }
    },
  };
}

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
  const [size, setSize] = useState(
    mode === "grid"
      ? GRID_CHART_DEFAULT
      : { w: 1280, h: WIDE_CHART_HEIGHT },
  );
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);

  const apply = useCallback(() => {
    const next = computeChartSize(mode, window.innerWidth, nodeRef.current?.clientWidth);
    setSize((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
  }, [mode]);

  const scheduleApply = useCallback(() => {
    if (frameRef.current != null) {
      return;
    }
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      apply();
    });
  }, [apply]);

  const observeNode = useCallback(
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

  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      nodeRef.current = node;
      observeNode(node);
      if (node) {
        apply();
      }
    },
    [apply, observeNode],
  );

  useEffect(() => {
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
