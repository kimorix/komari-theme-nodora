import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type uPlot from "uplot";
import {
  buildChartTooltipHooks,
  EMPTY_CHART_TOOLTIP,
  type ChartTooltipState,
} from "./chartTooltip";
import { buildDetailChartOptions, type SizelessOptions } from "./detailChartOptions";
import { resolvePingYRange, type PingChartMetric } from "./pingChartSeries";
import type { PingLine } from "./usePingChartData";

function formatTooltipValue(metric: PingChartMetric, value: number | null | undefined) {
  if (value == null) {
    return "—";
  }
  return metric === "loss" ? `${value.toFixed(1)}%` : `${value.toFixed(1)} ms`;
}

function formatAxisValue(metric: PingChartMetric, value: number) {
  if (metric === "loss") {
    return `${Number(value.toFixed(1))}%`;
  }
  return value === 0 ? "" : `${Math.round(value)} ms`;
}

/** 数值大的线路排前面，没有读数的排最后。 */
function byValueDesc(a: { raw: number | null }, b: { raw: number | null }) {
  return (b.raw ?? Number.NEGATIVE_INFINITY) - (a.raw ?? Number.NEGATIVE_INFINITY) || 0;
}

interface PingChartOptionsInput {
  chart: uPlot.AlignedData | null;
  metric: PingChartMetric;
  lines: PingLine[];
  hiddenTasks: ReadonlySet<number>;
  hours: number;
  isDark: boolean;
  connectNulls: boolean;
  xRange: [number, number] | null;
}

export function usePingChartOptions({
  chart,
  metric,
  lines,
  hiddenTasks,
  hours,
  isDark,
  connectNulls,
  xRange,
}: PingChartOptionsInput) {
  const chartRef = useRef<uPlot.AlignedData>([[]]);
  const [tooltip, setTooltip] = useState<ChartTooltipState>(EMPTY_CHART_TOOLTIP);
  useLayoutEffect(() => {
    if (chart) {
      chartRef.current = chart;
    }
  }, [chart]);

  const baseOptions = useMemo<SizelessOptions | null>(() => {
    if (!chart) {
      return null;
    }
    // 数据列与线路同序，第 0 列是时间。
    const visibleLines = lines
      .map((line, index) => ({ ...line, column: index + 1 }))
      .filter((line) => !hiddenTasks.has(line.id));
    const yRange = resolvePingYRange(
      metric,
      visibleLines.map((line) => chart[line.column]),
    );
    return buildDetailChartOptions({
      ariaLabel: `Ping ${metric === "loss" ? "丢包率" : "延迟"}历史图表，共 ${lines.length} 条线路`,
      isDark,
      rangeHours: hours,
      xRange,
      yScale: { auto: false, range: yRange },
      padding: [12, 8, 6, 0],
      timeAxisSize: 28,
      valueAxisSize: 52,
      formatValueAxis: (_self, splits) => splits.map((value) => formatAxisValue(metric, value)),
      series: lines.map((line) => ({
        label: line.label,
        stroke: line.color,
        width: 1.75,
        spanGaps: connectNulls,
        show: !hiddenTasks.has(line.id),
        points: { show: false },
      })),
      tooltip: buildChartTooltipHooks({
        dataRef: chartRef,
        rangeHours: hours,
        estimatedWidth: 196,
        setTooltip,
        buildRows: (idx) =>
          visibleLines
            .map(({ label, color, column }) => ({
              label,
              color,
              raw: chartRef.current[column]?.[idx] ?? null,
            }))
            .sort(byValueDesc)
            .map(({ label, color, raw }) => ({
              label,
              color,
              value: formatTooltipValue(metric, raw),
            })),
      }),
    });
  }, [chart, connectNulls, hiddenTasks, hours, isDark, lines, metric, xRange]);

  return { baseOptions, tooltip };
}
