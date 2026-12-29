import { formatTrafficRateLabel } from "@/utils/format";
import { getDetailChartTheme, readCssColorHex } from "./chartShared";

export type LoadAxisKind = "percent" | "network" | "count";

// 按指标分色，与首页卡片的指标配色一致（含用户在“配色”里改过的颜色、单色指标模式）：
// CPU / 内存+Swap / 磁盘 读 --progress-*，网络读流量方向色（下行 / 上行）；
// 连接数、进程首页没有对应指标，用详情页色板里的青 / 天蓝 / 琥珀。CSS 变量读不到时退回色板。
export type LoadChartColors = Record<
  "cpu" | "memory" | "disk" | "network" | "connections" | "process",
  string[]
>;

export function buildLoadColors(isDark: boolean): LoadChartColors {
  const [indigo, teal, amber, , violet, sky] = getDetailChartTheme(isDark).series;
  const css = (name: string, fallback: string) => readCssColorHex(name, fallback);
  return {
    cpu: [css("--progress-cpu", indigo)],
    memory: [css("--progress-memory", violet), css("--progress-swap", indigo)],
    disk: [css("--progress-disk", amber)],
    network: [css("--traffic-down", teal), css("--traffic-up", indigo)],
    connections: [teal, sky],
    process: [amber],
  };
}
const SERIES_LABELS: Record<string, string> = {
  cpu: "CPU",
  ram: "内存",
  swap: "Swap",
  disk: "磁盘",
  netIn: "下行",
  netOut: "上行",
  connections: "TCP",
  udp: "UDP",
  process: "进程",
};
export function getSeriesLabel(key: string) {
  return SERIES_LABELS[key] ?? key;
}

export function formatTooltipValue(key: string, value: number | null | undefined, unit: string) {
  if (value == null || !Number.isFinite(value)) {
    return "—";
  }
  if (key === "netIn" || key === "netOut") {
    return formatTrafficRateLabel(value);
  }
  if (unit === "%") {
    return `${value.toFixed(2)}%`;
  }
  if (key === "process" || key === "connections" || key === "udp") {
    return `${Math.round(value)}`;
  }
  return value.toFixed(2);
}

function formatPercentAxisValue(value: number, min: number, max: number) {
  const span = Math.abs(max - min);
  if (span < 0.5) {
    return `${value.toFixed(2)}%`;
  }
  if (span < 5) {
    return `${value.toFixed(1)}%`;
  }
  return `${Math.round(value)}%`;
}

function formatNetworkAxisValue(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return "";
  }
  return formatTrafficRateLabel(value);
}

function formatCountAxisValue(value: number, min: number, max: number) {
  const span = Math.abs(max - min);
  if (span < 10) {
    return value.toFixed(1);
  }
  return `${Math.round(value)}`;
}

/** 纵轴刻度文字：百分比按量程取小数位，网络为速率，其余为计数；非百分比的 0 不显示。 */
export function formatAxisTicks(kind: LoadAxisKind, ticks: number[], min: number, max: number) {
  return ticks.map((value) => {
    if (kind === "percent") {
      return formatPercentAxisValue(value, min, max);
    }
    if (value === 0) {
      return "";
    }
    return kind === "network"
      ? formatNetworkAxisValue(value)
      : formatCountAxisValue(value, min, max);
  });
}
