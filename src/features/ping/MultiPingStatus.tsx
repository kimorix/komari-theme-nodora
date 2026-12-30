import * as React from "react";
import { clsx } from "clsx";
import { useMetricColorsVersion } from "@/features/nodes/hooks/appliedPalette";
import { usePreferences } from "@/hooks/usePreferences";
import type { HomepagePingDisplayLine } from "@/types/komari";
import { latencyInk, lossInk } from "@/features/nodes/model/metricTone";
import { HealthBucketTooltip } from "./HealthBucketTooltip";
import { LatencyBars } from "./LatencyBars";
import { QualityBars } from "./QualityBars";
import { formatHealthBucketTooltip } from "./pingBucketText";
import { describeLine, describeMissing, formatMetric, type MultiPingMetric } from "./pingLineText";

type MultiPingStatusDensity = "large" | "compact";

interface MetricView {
  value: number | null;
  color: string;
  unit: string;
  Bars: typeof LatencyBars;
}

function resolveMetricView(line: HomepagePingDisplayLine, metric: MultiPingMetric): MetricView {
  // 数值是文字，用状态墨色；柱子颜色由 buckets 自己算，不受影响。
  if (metric === "latency") {
    return {
      value: line.lastValue,
      color: latencyInk(line.lastValue),
      unit: "ms",
      Bars: LatencyBars,
    };
  }
  return { value: line.loss, color: lossInk(line.loss), unit: "%", Bars: QualityBars };
}

interface MultiPingMetricRowProps {
  line: HomepagePingDisplayLine;
  metric: MultiPingMetric;
  density: MultiPingStatusDensity;
  redrawKey: string;
  /** 丢包列第一行左侧写一个“丢包”列名，其余行仍只放数值，宽度不变。 */
  columnHead?: boolean;
}

const MultiPingMetricRow = React.memo(function MultiPingMetricRow({
  line,
  metric,
  density,
  redrawKey,
  columnHead = false,
}: MultiPingMetricRowProps) {
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);
  const { value, color, unit, Bars } = resolveMetricView(line, metric);
  const hoveredBucket = hoveredIndex == null ? undefined : line.buckets[hoveredIndex];
  return (
    <div
      className="multi-ping-metric-row"
      data-load-state={line.loadState ?? "ready"}
      data-assigned={line.isAssigned ? "true" : "false"}
      title={describeLine(line)}
    >
      <div
        className={clsx(
          "multi-ping-metric-head",
          metric === "loss" && !columnHead && "is-value-only",
        )}
      >
        {metric === "loss" && columnHead && (
          <span className="multi-ping-column-head" aria-hidden>
            丢包
          </span>
        )}
        {metric === "latency" && (
          <span className="multi-ping-name-wrap">
            <span className="multi-ping-name">{line.taskName}</span>
            {line.isAssigned === false && <span className="multi-ping-unassigned">未绑定</span>}
          </span>
        )}
        <strong
          className="multi-ping-value tabular"
          style={{ color: value == null ? "var(--text-tertiary)" : color }}
        >
          {value == null ? (
            describeMissing(line.loadState, "short", "—")
          ) : (
            <>
              {formatMetric(value, metric)}
              <small>{unit}</small>
            </>
          )}
        </strong>
      </div>
      <span className="multi-ping-buckets">
        <Bars
          buckets={line.buckets}
          redrawKey={redrawKey}
          height={density === "compact" ? 9 : 11}
          onHoverIndex={setHoveredIndex}
        />
        <HealthBucketTooltip
          text={hoveredBucket ? formatHealthBucketTooltip(hoveredBucket, metric) : null}
          index={hoveredIndex}
          count={line.buckets.length}
        />
      </span>
    </div>
  );
});

const MultiPingMetricColumn = React.memo(function MultiPingMetricColumn({
  lines,
  metric,
  density,
  redrawKey,
}: {
  lines: HomepagePingDisplayLine[];
  metric: MultiPingMetric;
  density: MultiPingStatusDensity;
  redrawKey: string;
}) {
  return (
    <div
      className="multi-ping-metric-column"
      aria-label={metric === "latency" ? "延迟" : "丢包"}
    >
      {lines.map((line, index) => (
        <MultiPingMetricRow
          key={line.taskId}
          line={line}
          metric={metric}
          density={density}
          redrawKey={redrawKey}
          columnHead={index === 0}
        />
      ))}
    </div>
  );
});

export const MultiPingStatus = React.memo(function MultiPingStatus({
  lines,
  density,
  className,
}: {
  lines: HomepagePingDisplayLine[];
  density: MultiPingStatusDensity;
  className?: string;
}) {
  const { resolvedAppearance } = usePreferences();
  const colorsVersion = useMetricColorsVersion();
  const redrawKey = `${resolvedAppearance}:${colorsVersion}`;

  return (
    <div
      className={clsx("multi-ping-status", `is-${density}`, className)}
      role="group"
      aria-label="三网延迟与丢包"
    >
      <div className="multi-ping-columns">
        <MultiPingMetricColumn
          lines={lines}
          metric="latency"
          density={density}
          redrawKey={redrawKey}
        />
        <MultiPingMetricColumn
          lines={lines}
          metric="loss"
          density={density}
          redrawKey={redrawKey}
        />
      </div>
    </div>
  );
});
