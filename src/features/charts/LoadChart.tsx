import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  Network,
  RefreshCw,
  Workflow,
} from "lucide-react";
import { InstanceChartLoading, InstancePanel } from "@/components/layout/InstancePanel";
import { useMetricColorsVersion } from "@/features/nodes/hooks/appliedPalette";
import { usePreferences } from "@/hooks/usePreferences";
import { ChartLoadError, SwitchToggle } from "./ChartParts";
import { buildLoadColors, type LoadChartColors } from "./loadChartFormat";
import { describeSnapshot } from "./loadChartModel";
import { LoadMetricCard, type LoadPlotSettings } from "./LoadMetricCard";
import { useLoadChartData } from "./useLoadChartData";

const TITLE = "负载图表";
const ICON_PROPS = { size: 14, strokeWidth: 1.9 };
const NETWORK_AXIS_SIZE = 70;

const CPU_KEYS = ["cpu"];
const MEMORY_KEYS = ["ram", "swap"];
const DISK_KEYS = ["disk"];
const NETWORK_KEYS = ["netIn", "netOut"];
const CONNECTION_KEYS = ["connections", "udp"];
const PROCESS_KEYS = ["process"];

function useLoadColors(isDark: boolean): LoadChartColors {
  const metricColorsVersion = useMetricColorsVersion();
  const [colors, setColors] = React.useState(() => buildLoadColors(isDark));
  // 明暗切换时 data-appearance 在提交后才更新，下一帧再读 CSS 变量才是新主题的值。
  React.useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const next = buildLoadColors(isDark);
      setColors((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isDark, metricColorsVersion]);
  return colors;
}

interface LoadChartProps {
  uuid: string;
  /** 历史区间小时数；0 表示实时。 */
  hours: number;
  active?: boolean;
}

export function LoadChart({ uuid, hours, active = true }: LoadChartProps) {
  const {
    isError,
    isFetching,
    isLoading,
    refetch,
    points,
    xRange,
    cpuPct,
    snapshot,
    sampleSummary,
    coverage,
  } = useLoadChartData(uuid, hours, active);
  const isDark = usePreferences().resolvedAppearance === "dark";
  const colors = useLoadColors(isDark);
  const [connectNulls, setConnectNulls] = React.useState(false);
  const plot = React.useMemo<LoadPlotSettings>(
    () => ({ uuid, points, isDark, rangeHours: hours, spanGaps: connectNulls, xRange }),
    [connectNulls, hours, isDark, points, uuid, xRange],
  );

  if (isLoading) {
    return <InstanceChartLoading title={TITLE} />;
  }
  if (points.length === 0) {
    return isError ? (
      <ChartLoadError
        title={TITLE}
        message="负载历史加载失败"
        isFetching={isFetching}
        onRetry={refetch}
      />
    ) : (
      <InstancePanel title={TITLE}>
        <div className="instance-empty">暂无负载历史数据</div>
      </InstancePanel>
    );
  }

  const reading = describeSnapshot(snapshot);

  return (
    <InstancePanel
      title={TITLE}
      aside={
        <div className="instance-chart-headmeta">
          <div className="instance-chart-meta" aria-label="图表数据范围">
            <span title={coverage.title}>
              <strong>{coverage.text}</strong>
            </span>
            <span>
              采样 <strong>{sampleSummary}</strong>
            </span>
          </div>
          <SwitchToggle
            label="断点连线"
            active={connectNulls}
            onToggle={() => setConnectNulls((value) => !value)}
          />
          <button
            type="button"
            className="instance-toggle-button"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-busy={isFetching}
          >
            <RefreshCw size={13} aria-hidden />
            {isFetching ? "刷新中" : "刷新"}
          </button>
        </div>
      }
      className="instance-chart-panel"
    >
      <div className="instance-chart-grid">
        <LoadMetricCard
          icon={<Cpu {...ICON_PROPS} />}
          title="CPU"
          value={`${cpuPct.toFixed(2)}%`}
          note="使用率"
          keys={CPU_KEYS}
          colors={colors.cpu}
          unit="%"
          axisKind="percent"
          plot={plot}
        />
        <LoadMetricCard
          icon={<MemoryStick {...ICON_PROPS} />}
          title="内存"
          value={reading.memory}
          note={reading.swap}
          keys={MEMORY_KEYS}
          colors={colors.memory}
          unit="%"
          axisKind="percent"
          plot={plot}
        />
        <LoadMetricCard
          icon={<HardDrive {...ICON_PROPS} />}
          title="磁盘"
          value={reading.disk}
          note="已用空间"
          keys={DISK_KEYS}
          colors={colors.disk}
          unit="%"
          axisKind="percent"
          plot={plot}
        />
        <LoadMetricCard
          icon={<Network {...ICON_PROPS} />}
          title="网络"
          value={reading.network}
          note={
            <span className="instance-overview-multi">
              <span className="inline-flex items-center gap-1">
                <ArrowDown size={11} />
                {reading.trafficDown}
              </span>
              <span className="inline-flex items-center gap-1">
                <ArrowUp size={11} />
                {reading.trafficUp}
              </span>
            </span>
          }
          keys={NETWORK_KEYS}
          colors={colors.network}
          axisKind="network"
          axisSize={NETWORK_AXIS_SIZE}
          plot={plot}
        />
        <LoadMetricCard
          icon={<Workflow {...ICON_PROPS} />}
          title="连接数"
          value={reading.connections}
          note="连接"
          keys={CONNECTION_KEYS}
          colors={colors.connections}
          axisKind="count"
          plot={plot}
        />
        <LoadMetricCard
          icon={<Gauge {...ICON_PROPS} />}
          title="进程"
          value={reading.process}
          note={reading.load}
          keys={PROCESS_KEYS}
          colors={colors.process}
          axisKind="count"
          plot={plot}
        />
      </div>
    </InstancePanel>
  );
}
