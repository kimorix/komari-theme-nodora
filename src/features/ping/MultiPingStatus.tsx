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

type MultiPingStatusDensity = "large" | "compact";
type MultiPingMetric = "latency" | "loss";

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

function formatMetric(value: number, metric: MultiPingMetric): string {
  return metric === "latency" ? String(Math.round(value)) : value.toFixed(1);
}

const LOADING_TEXT = { full: "加载中", short: "..." } as const;
const ERROR_TEXT = { full: "加载失败", short: "!" } as const;

/** 还没有数值时写什么；加载与失败要和“确实没有样本”区分开。 */
function describeMissing(
  loadState: HomepagePingDisplayLine["loadState"],
  style: "full" | "short",
  emptyText: string,
): string {
  if (loadState === "pending") {
    return LOADING_TEXT[style];
  }
  return loadState === "error" ? ERROR_TEXT[style] : emptyText;
}

function describeLine(line: HomepagePingDisplayLine): string {
  if (line.isAssigned === false) {
    return `${line.taskName} · 后台未绑定该服务器`;
  }
  const latency =
    line.lastValue == null
      ? describeMissing(line.loadState, "full", "无样本")
      : `${formatMetric(line.lastValue, "latency")}ms`;
  const loss =
    line.loss == null
      ? describeMissing(line.loadState, "full", "—")
      : `${formatMetric(line.loss, "loss")}%`;
  const stale = line.loadState === "error" && (line.lastValue != null || line.loss != null);
  const staleNote = stale ? " · 刷新失败，显示上次数据" : "";
  return `${line.taskName} · 延迟 ${latency} · 丢包 ${loss}${staleNote}`;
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
