import type uPlot from "uplot";
import { createTimeAxisFormatter } from "./chartTime";
import { getDetailChartTheme } from "./chartColors";

export type SizelessOptions = Omit<uPlot.Options, "width" | "height">;

interface TooltipHooks {
  onInit: (u: uPlot) => void;
  onDestroy: (u: uPlot) => void;
  onSetCursor: (u: uPlot) => void;
}

interface DetailChartOptions {
  /** 图表的无障碍名称。 */
  ariaLabel: string;
  isDark: boolean;
  rangeHours: number;
  xRange?: [number, number] | null;
  yScale: uPlot.Scale;
  padding: uPlot.Padding;
  timeAxisSize: number;
  valueAxisSize: number;
  formatValueAxis: (self: uPlot, splits: number[]) => string[];
  series: uPlot.Series[];
  tooltip: TooltipHooks;
}

/**
 * 详情页图表共用的 uPlot 配置（网格、坐标轴、光标、提示）。
 * 不含尺寸：width/height 由调用方在另一个 memo 里加上，resize 时只改这两个 key，
 * uplot-react 就会调 setSize() 而不是重建整个图表。
 */
export function buildDetailChartOptions({
  ariaLabel,
  isDark,
  rangeHours,
  xRange,
  yScale,
  padding,
  timeAxisSize,
  valueAxisSize,
  formatValueAxis,
  series,
  tooltip,
}: DetailChartOptions): SizelessOptions {
  const { grid, text, font } = getDetailChartTheme(isDark);
  const axisBase = { stroke: text, font, ticks: { show: false }, gap: 6 };
  return {
    padding,
    cursor: {
      drag: { x: true, y: false },
      points: { size: 7, width: 2, fill: isDark ? "#161a21" : "#ffffff" },
    },
    legend: { show: false },
    scales: {
      x: xRange ? { time: true, auto: false, range: () => xRange } : { time: true },
      y: yScale,
    },
    axes: [
      {
        ...axisBase,
        grid: { show: false },
        size: timeAxisSize,
        values: createTimeAxisFormatter(rangeHours),
      },
      {
        ...axisBase,
        grid: { stroke: grid, width: 1 },
        size: valueAxisSize,
        values: formatValueAxis,
      },
    ],
    series: [{ label: "time" }, ...series],
    hooks: {
      init: [
        (u) => {
          u.root.setAttribute("role", "img");
          u.root.setAttribute("aria-label", ariaLabel);
        },
        tooltip.onInit,
      ],
      destroy: [tooltip.onDestroy],
      setCursor: [tooltip.onSetCursor],
    },
  };
}
