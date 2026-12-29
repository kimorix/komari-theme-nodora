import { memo, useState } from "react";
import { clsx } from "clsx";
import { useMetricColorsVersion } from "@/features/nodes/hooks/useMetricColors";
import { usePreferences } from "@/hooks/usePreferences";
import type { HomepagePingDisplayLine } from "@/types/komari";
import { latencyInk, lossInk } from "@/features/nodes/model/metricTone";
import { HealthBucketTooltip } from "./HealthBucketTooltip";
import { LatencyBars } from "./LatencyBars";
import { QualityBars } from "./QualityBars";
import { formatHealthBucketTooltip } from "./pingBucketText";

type MultiPingStatusDensity = "large" | "compact";
type MultiPingMetric = "latency" | "loss";

const MultiPingMetricRow = memo(function MultiPingMetricRow({
  line,
  metric,
  density,
  redrawKey,
  columnHead = false,
}: {
  line: HomepagePingDisplayLine;
  metric: MultiPingMetric;
  density: MultiPingStatusDensity;
  redrawKey: string;
  /** 丢包列第一行左侧写一个“丢包”列名（审查 #9），其余行仍只放数值，宽度不变。 */
  columnHead?: boolean;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  // 数值是文字，用状态墨色（DESIGN.md §2）；柱子颜色由 buckets 自己算，不受影响。
  const latencyColor = latencyInk(line.lastValue);
  const lossColor = lossInk(line.loss);
  const isLoading = line.loadState === "pending";
  const isError = line.loadState === "error";
  const isUnassigned = line.isAssigned === false;
  const staleError = isError && (line.lastValue != null || line.loss != null);
  const latencyLabel =
    isUnassigned
      ? "后台未绑定"
      : isLoading && line.lastValue == null
      ? "加载中"
      : isError && line.lastValue == null
        ? "加载失败"
        : line.lastValue == null
          ? "无样本"
          : `${Math.round(line.lastValue)}ms`;
  const lossLabel =
    isUnassigned
      ? "后台未绑定"
      : isLoading && line.loss == null
      ? "加载中"
      : isError && line.loss == null
        ? "加载失败"
        : line.loss == null
          ? "—"
          : `${line.loss.toFixed(1)}%`;
  const hoveredBucket =
    hoveredIndex == null ? null : (line.buckets[hoveredIndex] ?? null);
  const tooltip = hoveredBucket
    ? formatHealthBucketTooltip(hoveredBucket, metric)
    : null;
  const chartHeight = density === "compact" ? 9 : 11;
  const value = metric === "latency" ? line.lastValue : line.loss;
  const valueColor = metric === "latency" ? latencyColor : lossColor;
  const unit = metric === "latency" ? "ms" : "%";
  const waiting = isLoading && value == null;
  const displayValue =
    waiting
      ? "..."
      : isError && value == null
        ? "!"
        : value == null
          ? "—"
          : metric === "latency"
            ? Math.round(value)
            : value.toFixed(1);
  return (
    <div
      className="multi-ping-metric-row"
      data-load-state={line.loadState ?? "ready"}
      data-assigned={line.isAssigned ? "true" : "false"}
      title={
        isUnassigned
          ? `${line.taskName} · 后台未绑定该服务器`
          : `${line.taskName} · 延迟 ${latencyLabel} · 丢包 ${lossLabel}${
              staleError ? " · 刷新失败，显示上次数据" : ""
            }`
      }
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
            {isUnassigned && <span className="multi-ping-unassigned">未绑定</span>}
          </span>
        )}
        <strong
          className="multi-ping-value tabular"
          style={{
            color: value == null ? "var(--text-tertiary)" : valueColor,
          }}
        >
          {displayValue}
          {value != null && <small>{unit}</small>}
        </strong>
      </div>
      <span className="multi-ping-buckets">
        {metric === "latency" ? (
          <LatencyBars
            buckets={line.buckets}
            redrawKey={redrawKey}
            height={chartHeight}
            onHoverIndex={setHoveredIndex}
          />
        ) : (
          <QualityBars
            buckets={line.buckets}
            redrawKey={redrawKey}
            height={chartHeight}
            onHoverIndex={setHoveredIndex}
          />
        )}
        <HealthBucketTooltip
          text={tooltip}
          index={hoveredIndex}
          count={line.buckets.length}
        />
      </span>
    </div>
  );
});

const MultiPingMetricColumn = memo(function MultiPingMetricColumn({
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

export const MultiPingStatus = memo(function MultiPingStatus({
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
