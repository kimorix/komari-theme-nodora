import * as React from "react";
import UplotReact from "uplot-react";
import type uPlot from "uplot";
import { Eye, EyeOff, RefreshCw } from "lucide-react";
import { InstanceChartLoading, InstancePanel } from "@/components/layout/InstancePanel";
import { usePreferences } from "@/hooks/usePreferences";
import { ChartLoadError, ChartTooltip, SwitchToggle } from "./ChartParts";
import { useResponsiveChartSize } from "./useResponsiveChartSize";
import type { PingChartMetric } from "./pingChartSeries";
import { PingLineButton } from "./PingLineButton";
import { usePingChartData, type PingLine } from "./usePingChartData";
import { usePingChartOptions } from "./usePingChartOptions";

const TITLE = "Ping 图表";

const METRIC_OPTIONS: ReadonlyArray<{ value: PingChartMetric; label: string }> = [
  { value: "latency", label: "延迟" },
  { value: "loss", label: "丢包率" },
];

/** 用户手动隐藏的线路；换节点清空，线路消失时自动剔除。 */
function useHiddenTasks(uuid: string, lines: PingLine[]) {
  const [hiddenTasks, setHiddenTasks] = React.useState<ReadonlySet<number>>(new Set());

  React.useEffect(() => {
    setHiddenTasks(new Set());
  }, [uuid]);

  React.useEffect(() => {
    const validIds = new Set(lines.map((line) => line.id));
    setHiddenTasks((prev) => {
      const next = new Set([...prev].filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [lines]);

  const toggleTask = (taskId: number) => {
    setHiddenTasks((prev) => {
      const next = new Set(prev);
      if (!next.delete(taskId)) {
        next.add(taskId);
      }
      return next;
    });
  };
  const toggleAll = () => {
    setHiddenTasks((prev) => (prev.size === 0 ? new Set(lines.map((line) => line.id)) : new Set()));
  };

  return { hiddenTasks, toggleTask, toggleAll };
}

function refreshLabel(isFetching: boolean, isError: boolean) {
  if (isFetching) {
    return "刷新中";
  }
  return isError ? "刷新失败，重试" : "刷新";
}

interface PingChartProps {
  uuid: string;
  hours: number;
  active?: boolean;
}

export function PingChart({ uuid, hours, active = true }: PingChartProps) {
  const isDark = usePreferences().resolvedAppearance === "dark";
  const [metric, setMetric] = React.useState<PingChartMetric>("latency");
  const [connectNulls, setConnectNulls] = React.useState(false);
  const [cutPeak, setCutPeak] = React.useState(false);
  const {
    isError,
    isFetching,
    isLoading,
    refetch,
    hasRecords,
    lines,
    chart,
    xRange,
    coverageLabel,
  } = usePingChartData({ uuid, hours, active, isDark, metric, cutPeak });
  const { hiddenTasks, toggleTask, toggleAll } = useHiddenTasks(uuid, lines);
  const { baseOptions, tooltip } = usePingChartOptions({
    chart,
    metric,
    lines,
    hiddenTasks,
    hours,
    isDark,
    connectNulls,
    xRange,
  });
  const { w, h, ref: chartSizeRef } = useResponsiveChartSize("wide");
  const options = React.useMemo<uPlot.Options | null>(
    () => (baseOptions ? { ...baseOptions, width: w, height: h } : null),
    [baseOptions, w, h],
  );

  if (isLoading) {
    return <InstanceChartLoading title={TITLE} />;
  }
  if (!hasRecords) {
    return isError ? (
      <ChartLoadError
        title={TITLE}
        message="延迟历史加载失败"
        isFetching={isFetching}
        onRetry={refetch}
      />
    ) : (
      <InstancePanel title={TITLE}>
        <div className="instance-empty">暂无延迟记录</div>
      </InstancePanel>
    );
  }

  const nothingHidden = hiddenTasks.size === 0;
  const ToggleAllIcon = nothingHidden ? EyeOff : Eye;
  const canPlot = chart && options && hiddenTasks.size < lines.length;

  return (
    <InstancePanel title={TITLE} description={coverageLabel ?? undefined}>
      <div className="instance-ping-toolbar">
        <div
          className="instance-segmented is-segment instance-ping-metric-switch"
          role="group"
          aria-label="Ping 图表指标"
        >
          {METRIC_OPTIONS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              data-active={metric === value ? "true" : "false"}
              aria-pressed={metric === value}
              onClick={() => setMetric(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {metric === "latency" && (
          <SwitchToggle
            label="削峰平滑"
            active={cutPeak}
            onToggle={() => setCutPeak((value) => !value)}
            title="对尖峰值做轻度平滑，仅影响图线显示"
          />
        )}
        <SwitchToggle
          label="断点连线"
          active={connectNulls}
          onToggle={() => setConnectNulls((value) => !value)}
          title="关闭：如实显示中断/丢包断点；开启：跨过所有空缺连成完整曲线（更好看，但看不出掉线）。注：偶尔漏一两次采样的小空缺始终自动桥接，不受此开关影响。"
        />
        <button type="button" className="instance-toggle-button" onClick={toggleAll}>
          <ToggleAllIcon size={13} aria-hidden />
          {nothingHidden ? "隐藏全部" : "显示全部"}
        </button>
        <button
          type="button"
          className="instance-toggle-button"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-busy={isFetching}
        >
          <RefreshCw size={13} aria-hidden />
          {refreshLabel(isFetching, isError)}
        </button>
      </div>

      <div className="instance-ping-tasks">
        {lines.map((line) => (
          <PingLineButton
            key={line.id}
            line={line}
            visible={!hiddenTasks.has(line.id)}
            onToggle={toggleTask}
          />
        ))}
      </div>

      <div ref={chartSizeRef} className="instance-uplot-wrap is-large">
        {canPlot ? (
          <>
            <UplotReact
              key={`${uuid}-${hours}-${metric}-${cutPeak ? "smooth" : "raw"}-${connectNulls ? "span" : "gap"}`}
              options={options}
              data={chart}
            />
            <ChartTooltip tooltip={tooltip} />
          </>
        ) : (
          <div className="instance-empty">当前已隐藏全部线路，点击上方按钮可恢复显示</div>
        )}
      </div>
    </InstancePanel>
  );
}
