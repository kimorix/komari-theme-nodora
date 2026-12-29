import * as React from "react";
import type { CSSProperties, ReactNode } from "react";
import UplotReact from "uplot-react";
import type uPlot from "uplot";
import { ChartTooltip } from "./ChartParts";
import {
  buildChartTooltipHooks,
  EMPTY_CHART_TOOLTIP,
  type ChartTooltipState,
} from "./chartTooltip";
import { detailAreaFill } from "./chartColors";
import { useResponsiveChartSize } from "./useResponsiveChartSize";
import { buildDetailChartOptions } from "./detailChartOptions";
import {
  formatAxisTicks,
  formatTooltipValue,
  getSeriesLabel,
  type LoadAxisKind,
} from "./loadChartFormat";
import { metricData, type ChartPoint } from "./loadChartModel";

const DEFAULT_AXIS_SIZE = 44;

/** 六张负载卡片共用的绘图设置。 */
export interface LoadPlotSettings {
  uuid: string;
  points: ChartPoint[];
  isDark: boolean;
  rangeHours: number;
  spanGaps: boolean;
  xRange: [number, number] | null;
}

interface LoadMetricCardProps {
  icon: ReactNode;
  title: string;
  value: ReactNode;
  note: ReactNode;
  keys: readonly string[];
  colors: string[];
  unit?: string;
  axisKind: LoadAxisKind;
  axisSize?: number;
  plot: LoadPlotSettings;
}

export const LoadMetricCard = React.memo(function LoadMetricCard({
  icon,
  title,
  value,
  note,
  keys,
  colors,
  unit = "",
  axisKind,
  axisSize = DEFAULT_AXIS_SIZE,
  plot,
}: LoadMetricCardProps) {
  const { uuid, points, isDark, rangeHours, spanGaps, xRange } = plot;
  const { w, h, ref: chartSizeRef } = useResponsiveChartSize("grid");
  const dataRef = React.useRef<uPlot.AlignedData>([[]]);
  const [tooltip, setTooltip] = React.useState<ChartTooltipState>(EMPTY_CHART_TOOLTIP);
  const data = React.useMemo(() => metricData(points, keys), [points, keys]);
  React.useLayoutEffect(() => {
    dataRef.current = data;
  }, [data]);

  const baseOptions = React.useMemo(
    () =>
      buildDetailChartOptions({
        ariaLabel: title,
        isDark,
        rangeHours,
        xRange,
        yScale: { auto: true },
        padding: [10, 6, 4, 0],
        timeAxisSize: rangeHours >= 72 ? 30 : 26,
        valueAxisSize: axisSize,
        formatValueAxis: (self, splits) =>
          formatAxisTicks(
            axisKind,
            splits,
            Number(self.scales.y.min ?? 0),
            Number(self.scales.y.max ?? 0),
          ),
        // 第一条为主序列（实线 + 面积），其余为对照（虚线）。
        series: keys.map((key, index) => {
          const color = colors[index] ?? colors[0];
          return {
            label: key,
            stroke: color,
            fill: index === 0 ? detailAreaFill(color) : undefined,
            width: index === 0 ? 1.75 : 1.5,
            dash: index === 0 ? undefined : [4, 3],
            spanGaps,
            points: { show: false },
          };
        }),
        tooltip: buildChartTooltipHooks({
          dataRef,
          rangeHours,
          estimatedWidth: 176,
          setTooltip,
          buildRows: (idx) =>
            keys.map((key, index) => ({
              label: getSeriesLabel(key),
              value: formatTooltipValue(key, dataRef.current[index + 1]?.[idx], unit),
              color: colors[index] ?? colors[0],
            })),
        }),
      }),
    [axisKind, axisSize, colors, isDark, keys, rangeHours, spanGaps, title, unit, xRange],
  );
  const options = React.useMemo<uPlot.Options>(
    () => ({ ...baseOptions, width: w, height: h }),
    [baseOptions, w, h],
  );

  return (
    <div
      className="instance-chart-card"
      style={{ "--chart-accent": colors[0] } as CSSProperties}
    >
      <header className="instance-chart-card-head">
        <div className="instance-chart-card-title">
          {icon}
          <span>{title}</span>
          {keys.length > 1 && (
            <span className="instance-chart-card-legend" aria-hidden>
              {keys.map((key, index) => (
                <span key={key}>
                  <i style={{ background: colors[index] ?? colors[0] }} />
                  {getSeriesLabel(key)}
                </span>
              ))}
            </span>
          )}
        </div>
        <div className="instance-chart-card-value tabular">{value}</div>
        <div className="instance-chart-card-note tabular">{note}</div>
      </header>
      <div ref={chartSizeRef} className="instance-uplot-wrap">
        <UplotReact
          key={`${uuid}-${rangeHours}`}
          options={options}
          data={data}
          resetScales={rangeHours === 0}
        />
        <ChartTooltip tooltip={tooltip} />
      </div>
    </div>
  );
});
