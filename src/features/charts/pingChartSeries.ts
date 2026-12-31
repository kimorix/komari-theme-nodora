import type uPlot from "uplot";
import type { PingRecord, PingRecordsResponse, PingTask } from "@/types/komari";
import { DEFAULT_PING_INTERVAL_SECONDS } from "@/services/metrics/pingMetrics";
import { clamp, isFiniteNumber, isPositiveNumber } from "@/utils/numbers";
import { downsampleAligned, downsampleWeightedAligned } from "./downsample";
import { insertMetricGapSentinels } from "./gapSentinels";
import { detectTypicalIntervalSeconds, type TimedMetricPoint } from "./metricPoints";
import { alignPingChartRecords } from "./pingChartData";
import { cutPeakValues, smoothByCount } from "./seriesSmoothing";

/** 长区间图表必须优先使用后端聚合间隔，而不是原始 Ping 任务周期。 */
export function resolvePingChartInterval(
  metricIntervalSeconds: number | null | undefined,
  taskIntervalSeconds: number | null | undefined,
  fallbackSeconds = DEFAULT_PING_INTERVAL_SECONDS,
) {
  for (const value of [metricIntervalSeconds, taskIntervalSeconds, fallbackSeconds]) {
    if (isPositiveNumber(value)) {
      return value;
    }
  }
  return DEFAULT_PING_INTERVAL_SECONDS;
}

export type PingChartMetric = "latency" | "loss";

const MAX_RENDER_POINTS = 160;
/** 削峰模式的平滑窗口；如实模式不平滑。 */
const PEAK_CUT_SMOOTH_POINTS = 13;
const GAP_MATCH_TOLERANCE_RATIO = 0.25;
/** 不同线路的采样落在这个时间差内时，对齐到同一个横坐标（秒）。 */
const ALIGN_TOLERANCE_MIN_SECONDS = 0.8;
const ALIGN_TOLERANCE_MAX_SECONDS = 6;

/** 带绘图时间（秒）的 Ping 记录，按时间升序。 */
export interface TimedPingRecord {
  record: PingRecord;
  time: number;
}

/** 各任务配置的最短探测间隔；都没配置时为 null。 */
export function shortestTaskInterval(tasks: PingTask[]): number | null {
  const intervals = tasks.map((task) => task.interval).filter(isPositiveNumber);
  return intervals.length > 0 ? Math.min(...intervals) : null;
}

/** 把多条线路的采样对齐到共同时间轴，并算出每条线路用于判断断点的采样间隔。 */
export function alignPingSeries(
  records: TimedPingRecord[],
  tasks: PingTask[],
  intervalSeconds: PingRecordsResponse["intervalSeconds"],
) {
  const fallbackInterval = resolvePingChartInterval(
    intervalSeconds,
    shortestTaskInterval(tasks),
    detectTypicalIntervalSeconds(records.map(({ time }) => time)),
  );
  const taskKeys = tasks.map((task) => String(task.id));
  const tolerance = clamp(
    fallbackInterval * GAP_MATCH_TOLERANCE_RATIO,
    ALIGN_TOLERANCE_MIN_SECONDS,
    ALIGN_TOLERANCE_MAX_SECONDS,
  );
  return {
    ...alignPingChartRecords(records, new Set(taskKeys), tolerance),
    taskKeys,
    gapOptions: {
      intervals: new Map(
        tasks.map((task) => [
          String(task.id),
          resolvePingChartInterval(intervalSeconds, task.interval, fallbackInterval),
        ]),
      ),
      defaultInterval: fallbackInterval,
      matchToleranceRatio: GAP_MATCH_TOLERANCE_RATIO,
    },
  };
}

type AlignedPingSeries = ReturnType<typeof alignPingSeries>;

/** 按线路取出各列；undefined 表示错相采样，null 表示真实断点。 */
function toColumns(points: TimedMetricPoint[], taskKeys: string[]) {
  return taskKeys.map((taskKey) => points.map((point) => point[taskKey]));
}

export function buildLatencyData(
  { latencyPoints, taskKeys, gapOptions }: AlignedPingSeries,
  cutPeak: boolean,
): uPlot.AlignedData {
  const source = cutPeak ? cutPeakValues(latencyPoints, taskKeys) : latencyPoints;
  const points = insertMetricGapSentinels(source, gapOptions);
  const times = points.map((point) => point.time);
  const reduced = downsampleAligned(
    times,
    toColumns(points, taskKeys),
    MAX_RENDER_POINTS,
    !cutPeak,
  );
  const columns = cutPeak
    ? smoothByCount(reduced.perTask, PEAK_CUT_SMOOTH_POINTS)
    : reduced.perTask;
  return [reduced.times, ...columns] as uPlot.AlignedData;
}

export function buildLossData({
  lossPoints,
  lossWeightMap,
  taskKeys,
  gapOptions,
}: AlignedPingSeries): uPlot.AlignedData {
  const points = insertMetricGapSentinels(lossPoints, gapOptions);
  const weights = taskKeys.map((taskKey) =>
    points.map((point) => lossWeightMap.get(point.time)?.[taskKey]),
  );
  const reduced = downsampleWeightedAligned(
    points.map((point) => point.time),
    toColumns(points, taskKeys),
    weights,
    MAX_RENDER_POINTS,
  );
  return [reduced.times, ...reduced.perTask] as uPlot.AlignedData;
}

/** 丢包率纵轴上限的档位：取能装下最大值的最小一档。 */
const LOSS_AXIS_STEPS = [5, 10, 25, 50, 100];
const LATENCY_AXIS_EMPTY: [number, number] = [0, 100];
const LATENCY_AXIS_MIN_PAD_MS = 5;

/** 按可见线路的数值范围定纵轴。 */
export function resolvePingYRange(
  metric: PingChartMetric,
  visibleSeries: uPlot.AlignedData[number][],
): [number, number] {
  const values = visibleSeries
    .flatMap((series) => Array.from(series))
    .filter((value): value is number => isFiniteNumber(value) && value >= 0);
  const max = Math.max(0, ...values);
  if (metric === "loss") {
    return [0, LOSS_AXIS_STEPS.find((step) => max <= step) ?? 100];
  }
  if (values.length === 0) {
    return LATENCY_AXIS_EMPTY;
  }
  const min = Math.min(...values);
  const proportionalPad = min === max ? min * 0.1 : (max - min) * 0.12;
  const pad = Math.max(LATENCY_AXIS_MIN_PAD_MS, proportionalPad);
  return [Math.max(0, min - pad), max + pad];
}
