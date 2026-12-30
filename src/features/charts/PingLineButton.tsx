import type { CSSProperties } from "react";
import { latencyHeatColor } from "@/features/nodes/model/metricTone";
import type { PingLine } from "./usePingChartData";

const LOSS_BAD_PERCENT = 5;
const LOSS_WARN_PERCENT = 1;

function formatNumber(value: number | null, digits: number, unit = "") {
  return value == null ? "—" : `${value.toFixed(digits)}${unit}`;
}

function lossTone(loss: number) {
  if (loss >= LOSS_BAD_PERCENT) {
    return "bad";
  }
  return loss >= LOSS_WARN_PERCENT ? "warn" : "ok";
}

function describeLine({ label, interval, stats }: PingLine, visible: boolean) {
  return [
    label,
    `当前 ${formatNumber(stats.latest, 1, " ms")} | 均值 ${formatNumber(stats.avg, 1, " ms")} | 丢包 ${stats.loss.toFixed(1)}%`,
    `p99 ${formatNumber(stats.p99, 0, " ms")} | 抖动 ${formatNumber(stats.volatility, 2)}`,
    `min ${formatNumber(stats.min, 0, " ms")} | max ${formatNumber(stats.max, 0, " ms")} | 样本 ${stats.total} | 间隔 ${interval}s`,
    visible ? "点击隐藏该线路" : "点击显示该线路",
  ].join("\n");
}

interface PingLineButtonProps {
  line: PingLine;
  visible: boolean;
  onToggle: (taskId: number) => void;
}

/** 图例兼开关：显示一条线路的读数，点击显隐该线路。 */
export function PingLineButton({ line, visible, onToggle }: PingLineButtonProps) {
  const { stats } = line;
  const latestColor = stats.latest == null ? "var(--text-tertiary)" : latencyHeatColor(stats.latest);
  return (
    <button
      type="button"
      className="instance-ping-task"
      data-visible={visible ? "true" : "false"}
      aria-pressed={visible}
      onClick={() => onToggle(line.id)}
      style={{ "--line-color": line.color } as CSSProperties}
      title={describeLine(line, visible)}
    >
      <span className="instance-ping-task-head">
        <span className="instance-ping-task-dot" aria-hidden />
        <span className="instance-ping-task-name">{line.label}</span>
      </span>
      <span className="instance-ping-task-metrics">
        <span className="instance-ping-task-primary tabular">
          <i aria-hidden style={{ background: latestColor }} />
          {formatNumber(stats.latest, 1)}
          <small>ms</small>
        </span>
        <span className="instance-ping-task-avg tabular">均 {formatNumber(stats.avg, 1)}</span>
        <span className="instance-ping-task-loss tabular" data-tone={lossTone(stats.loss)}>
          丢包 {stats.loss.toFixed(1)}%
        </span>
      </span>
    </button>
  );
}
