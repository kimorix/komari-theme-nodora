import type { ChartTooltipState } from "./chartTooltip";
import { InstancePanel } from "@/components/layout/InstancePanel";
import "@/features/charts/styles/chart-tooltip.css";

export function ChartTooltip({ tooltip }: { tooltip: ChartTooltipState }) {
  if (!tooltip.show) {
    return null;
  }
  return (
    <div
      aria-hidden="true"
      className="instance-chart-tooltip"
      style={{ left: tooltip.left, top: tooltip.top }}
    >
      <div className="instance-chart-tooltip-time">{tooltip.time}</div>
      {tooltip.rows.map((row, index) => (
        <div key={`${index}-${row.label}`} className="instance-chart-tooltip-row">
          <span
            aria-hidden="true"
            className="instance-chart-tooltip-dot"
            style={{ background: row.color }}
          />
          <span>{row.label}</span>
          <strong>{row.value}</strong>
        </div>
      ))}
    </div>
  );
}

export function SwitchToggle({
  label,
  active,
  onToggle,
  title,
}: {
  label: string;
  active: boolean;
  onToggle: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      className="instance-toggle-button instance-switch-button"
      data-active={active ? "true" : "false"}
      onClick={onToggle}
      aria-pressed={active}
      title={title}
    >
      <span className="instance-switch-copy">{label}</span>
      <span className="instance-switch-track" aria-hidden>
        <span className="instance-switch-thumb" />
      </span>
      <span className="instance-switch-state">{active ? "开启" : "关闭"}</span>
    </button>
  );
}

interface ChartLoadErrorProps {
  title: string;
  message: string;
  isFetching: boolean;
  onRetry: () => Promise<unknown>;
}

/** 图表首次加载失败、没有任何可画数据时的面板。 */
export function ChartLoadError({ title, message, isFetching, onRetry }: ChartLoadErrorProps) {
  return (
    <InstancePanel title={title}>
      <div className="instance-empty">
        <span>{message}</span>
        <button
          type="button"
          className="instance-toggle-button"
          onClick={() => void onRetry()}
          disabled={isFetching}
          aria-busy={isFetching}
        >
          {isFetching ? "重试中" : "重试"}
        </button>
      </div>
    </InstancePanel>
  );
}
