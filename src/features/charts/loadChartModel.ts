import type uPlot from "uplot";
import type { LoadRecord, NodeMetrics } from "@/types/komari";
import { formatBytes, formatTrafficRateLabel } from "@/utils/format";
import { downsampleAligned } from "./downsample";
import { resolveLoadRecordTotals, type LoadRecordTotalFallbacks } from "@/services/metrics/loadMetrics";
import { fillMissingMetricPoints } from "./metricPoints";
import { interpolateMetricGaps } from "./seriesSmoothing";

/** 4 小时以内按 1 点/像素的密度画，更长的区间允许更多点。 */
const LOAD_HISTORY_SAMPLE_LIMIT = 360;
const LOAD_HISTORY_RENDER_LIMIT = 720;
const SHORT_RANGE_HOURS = 4;
/** 进入实时模式时先用最近的历史点铺底，避免图是空的。 */
const REALTIME_HISTORY_SEED_LIMIT = 120;
export const REALTIME_SAMPLE_LIMIT = 600;

const LOAD_POINT_KEYS = [
  "cpu",
  "ram",
  "swap",
  "disk",
  "netIn",
  "netOut",
  "connections",
  "udp",
  "process",
] as const;

export interface ChartPoint {
  time: number;
  [key: string]: number | null;
}

/** 带绘图时间（秒）的负载记录，按时间升序。 */
export interface TimedLoadRecord {
  record: LoadRecord;
  time: number;
}

/** 卡片头部展示的当前读数；来源是实时节点或最后一条历史记录。 */
export interface LoadSnapshot {
  ramUsed: number;
  ramTotal: number;
  swapUsed: number;
  swapTotal: number;
  diskUsed: number;
  diskTotal: number;
  netDown: number;
  netUp: number;
  trafficDown: number;
  trafficUp: number;
  tcp: number;
  udp: number;
  process: number;
  /** 实时有 1/5/15 分钟三个负载值，历史记录只有一个。 */
  loads: number[];
}

/** 总量为 0 表示该指标不存在（如无 Swap），填 null 让 uPlot 不画线，而不是画一条假的 0%。 */
function usagePercent(used: number, total: number) {
  return total > 0 ? (used / total) * 100 : null;
}

export function metricData(points: ChartPoint[], keys: readonly string[]): uPlot.AlignedData {
  const times = points.map((point) => point.time);
  return [
    times,
    ...keys.map((key) => points.map((point) => point[key] ?? null)),
  ] as uPlot.AlignedData;
}

export function pointFromNode(node: NodeMetrics): ChartPoint {
  return {
    time: node.updatedAt > 0 ? node.updatedAt / 1000 : Date.now() / 1000,
    cpu: node.cpuPct,
    ram: usagePercent(node.ramUsed, node.ramTotal),
    swap: usagePercent(node.swapUsed, node.swapTotal),
    disk: usagePercent(node.diskUsed, node.diskTotal),
    netIn: node.netDown,
    netOut: node.netUp,
    connections: node.connectionsTcp,
    udp: node.connectionsUdp,
    process: node.process,
  };
}

function pointFromRecord(
  { record, time }: TimedLoadRecord,
  totalFallbacks: LoadRecordTotalFallbacks,
): ChartPoint {
  const totals = resolveLoadRecordTotals(record, totalFallbacks);
  return {
    time,
    cpu: record.cpu,
    ram: usagePercent(record.ram, totals.ramTotal),
    swap: usagePercent(record.swap, totals.swapTotal),
    disk: usagePercent(record.disk, totals.diskTotal),
    netIn: record.net_in,
    netOut: record.net_out,
    connections: record.connections,
    udp: record.connections_udp,
    process: record.process,
  };
}

export function getHistoryRenderLimit(hours: number) {
  return hours <= SHORT_RANGE_HOURS ? LOAD_HISTORY_SAMPLE_LIMIT : LOAD_HISTORY_RENDER_LIMIT;
}

// 走与 Ping 图同一套时间分桶保峰降采样：抽点式降采样会随机丢掉桶内尖峰，
// 而负载/网速的瞬时突刺正是最需要保留的信息。
function downsamplePoints(points: ChartPoint[], limit: number): ChartPoint[] {
  if (points.length <= limit) {
    return points;
  }
  const times = points.map((point) => point.time);
  const perKey = LOAD_POINT_KEYS.map((key) => points.map((point) => point[key]));
  const reduced = downsampleAligned(times, perKey, limit, true);
  return reduced.times.map((time, index) => ({
    ...Object.fromEntries(
      LOAD_POINT_KEYS.map((key, keyIndex) => [key, reduced.perTask[keyIndex][index] ?? null]),
    ),
    time,
  }));
}

export function buildHistoryPoints(
  records: TimedLoadRecord[],
  hours: number,
  totalFallbacks: LoadRecordTotalFallbacks,
): ChartPoint[] {
  const raw = records.map((item) => pointFromRecord(item, totalFallbacks));
  const filled = fillMissingMetricPoints(downsamplePoints(raw, getHistoryRenderLimit(hours)));
  return interpolateMetricGaps(filled, [...LOAD_POINT_KEYS]) as ChartPoint[];
}

/** 实时曲线：历史点铺底，再接上本页收到的实时采样；1 秒内的重复点只留后一个。 */
export function mergeRealtimePoints(history: ChartPoint[], realtime: ChartPoint[]): ChartPoint[] {
  return [...history.slice(-REALTIME_HISTORY_SEED_LIMIT), ...realtime]
    .sort((a, b) => a.time - b.time)
    .filter((point, index, all) => {
      const next = all[index + 1];
      return !next || Math.abs(next.time - point.time) >= 1;
    })
    .slice(-REALTIME_SAMPLE_LIMIT);
}

export function snapshotFromNode(node: NodeMetrics): LoadSnapshot {
  return {
    ramUsed: node.ramUsed,
    ramTotal: node.ramTotal,
    swapUsed: node.swapUsed,
    swapTotal: node.swapTotal,
    diskUsed: node.diskUsed,
    diskTotal: node.diskTotal,
    netDown: node.netDown,
    netUp: node.netUp,
    trafficDown: node.trafficDown,
    trafficUp: node.trafficUp,
    tcp: node.connectionsTcp,
    udp: node.connectionsUdp,
    process: node.process,
    loads: [node.load1, node.load5, node.load15],
  };
}

export function snapshotFromRecord(
  record: LoadRecord,
  totalFallbacks: LoadRecordTotalFallbacks,
): LoadSnapshot {
  return {
    ramUsed: record.ram,
    swapUsed: record.swap,
    diskUsed: record.disk,
    ...resolveLoadRecordTotals(record, totalFallbacks),
    netDown: record.net_in ?? 0,
    netUp: record.net_out ?? 0,
    trafficDown: record.net_total_down ?? 0,
    trafficUp: record.net_total_up ?? 0,
    tcp: Math.round(record.connections ?? 0),
    udp: Math.round(record.connections_udp ?? 0),
    process: Math.round(record.process ?? 0),
    loads: [record.load ?? 0],
  };
}

const NO_READING = "—";

/** 卡片头部的读数文字；没有任何采样时全部显示 —。 */
export function describeSnapshot(snapshot: LoadSnapshot | null) {
  if (!snapshot) {
    return {
      memory: NO_READING,
      swap: "Swap 无",
      disk: NO_READING,
      network: NO_READING,
      trafficDown: NO_READING,
      trafficUp: NO_READING,
      connections: NO_READING,
      process: NO_READING,
      load: NO_READING,
    };
  }
  const pair = (used: number, total: number) => `${formatBytes(used)} / ${formatBytes(total)}`;
  return {
    memory: pair(snapshot.ramUsed, snapshot.ramTotal),
    swap: snapshot.swapTotal > 0 ? `Swap ${pair(snapshot.swapUsed, snapshot.swapTotal)}` : "Swap 无",
    disk: pair(snapshot.diskUsed, snapshot.diskTotal),
    network: `${formatTrafficRateLabel(snapshot.netDown)} / ${formatTrafficRateLabel(snapshot.netUp)}`,
    trafficDown: formatBytes(snapshot.trafficDown),
    trafficUp: formatBytes(snapshot.trafficUp),
    connections: `TCP ${snapshot.tcp} / UDP ${snapshot.udp}`,
    process: String(snapshot.process),
    load: `负载 ${snapshot.loads.map((load) => load.toFixed(2)).join(" | ")}`,
  };
}
