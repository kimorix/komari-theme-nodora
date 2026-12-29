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
