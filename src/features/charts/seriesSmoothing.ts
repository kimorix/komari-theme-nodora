import { clamp, isFiniteNumber } from "@/utils/numbers";
import type { AlignedSeries } from "./downsample";
import { median, type TimedMetricPoint } from "./metricPoints";

const INTERPOLATE_GAP_MULTIPLIER = 6;
const INTERPOLATE_MIN_CAP_SECONDS = 120;
const INTERPOLATE_MAX_CAP_SECONDS = 1_800;

interface InterpolateOptions {
  maxGapSeconds?: number;
  maxGapMultiplier?: number;
  minCapSeconds?: number;
  maxCapSeconds?: number;
}

function mean(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** 可插值的最大空缺：未指定时按典型采样间隔的倍数推算；推不出时返回 0（不插值）。 */
function resolveMaxGap(validTimes: number[], options: InterpolateOptions) {
  if (options.maxGapSeconds != null) {
    return options.maxGapSeconds;
  }
  const gaps = validTimes
    .slice(1)
    .map((time, index) => time - validTimes[index])
    .filter((gap) => gap > 0);
  if (gaps.length === 0) {
    return 0;
  }
  return clamp(
    median(gaps) * (options.maxGapMultiplier ?? INTERPOLATE_GAP_MULTIPLIER),
    options.minCapSeconds ?? INTERPOLATE_MIN_CAP_SECONDS,
    options.maxCapSeconds ?? INTERPOLATE_MAX_CAP_SECONDS,
  );
}

/** 在两个有效点之间按时间线性插值，就地写入。 */
function interpolateBetween(points: TimedMetricPoint[], key: string, start: number, end: number) {
  const startTime = points[start].time;
  const startValue = points[start][key] as number;
  const valueSpan = (points[end][key] as number) - startValue;
  const timeSpan = points[end].time - startTime;
  for (let index = start + 1; index < end; index += 1) {
    points[index][key] = startValue + (valueSpan * (points[index].time - startTime)) / timeSpan;
  }
}

export function interpolateMetricGaps(
  points: TimedMetricPoint[],
  keys: string[],
  options: InterpolateOptions = {},
) {
  if (points.length < 3 || keys.length === 0) {
    return points;
  }
  const out = points.map((point) => ({ ...point }));
  for (const key of keys) {
    const validIndices = [...out.keys()].filter((index) => isFiniteNumber(out[index][key]));
    const maxGap = resolveMaxGap(validIndices.map((index) => out[index].time), options);
    validIndices.slice(1).forEach((end, position) => {
      const start = validIndices[position];
      const gap = out[end].time - out[start].time;
      if (end - start > 1 && gap > 0 && gap <= maxGap) {
        interpolateBetween(out, key, start, end);
      }
    });
  }
  return out;
}

interface PeakCutOptions {
  /** 指数平滑系数。 */
  alpha: number;
  /** 判断尖峰时参考的邻居窗口（点数）。 */
  windowSize: number;
  /** 偏离邻居均值超过该比例即视为尖峰。 */
  spikeThreshold: number;
}

/** 邻居均值为 0 时没有相对比例可言，改用这个绝对值判断尖峰。 */
const ABSOLUTE_SPIKE_VALUE = 10;

function isSpike(value: number, neighbors: number[], spikeThreshold: number) {
  if (neighbors.length < 2) {
    return false;
  }
  const average = mean(neighbors);
  return average > 0
    ? Math.abs(value - average) / average > spikeThreshold
    : Math.abs(value) > ABSOLUTE_SPIKE_VALUE;
}

/** 去掉尖峰后的序列：尖峰位置为 null，其余原样。 */
function removeSpikes(values: AlignedSeries, { windowSize, spikeThreshold }: PeakCutOptions) {
  const half = Math.floor(windowSize / 2);
  const out = [...values];
  // 逐点就地处理：已移除的尖峰不再参与后面点的邻居均值。
  values.forEach((value, index) => {
    if (typeof value !== "number") {
      return;
    }
    const neighbors = [
      ...out.slice(Math.max(0, index - half), index),
      ...out.slice(index + 1, index + half + 1),
    ].filter(isFiniteNumber);
    if (isSpike(value, neighbors, spikeThreshold)) {
      out[index] = null;
    }
  });
  return out;
}

/** 指数平滑；移除的尖峰用平滑值补上，但原本就没值的位置（丢包/空缺）绝不回填，否则会渲染成假的延迟。 */
function smoothAndRefill(original: AlignedSeries, cleaned: AlignedSeries, alpha: number) {
  let ewma: number | null = null;
  return cleaned.map((value, index) => {
    if (isFiniteNumber(value)) {
      ewma = ewma == null ? value : alpha * value + (1 - alpha) * ewma;
      return ewma;
    }
    return ewma != null && isFiniteNumber(original[index]) ? ewma : value;
  });
}

export function cutPeakValues<T extends { [key: string]: number | null | undefined }>(
  data: T[],
  keys: string[],
  alpha = 0.1,
  windowSize = 15,
  spikeThreshold = 0.3,
): T[] {
  if (data.length === 0 || keys.length === 0) {
    return data;
  }
  const options = { alpha, windowSize, spikeThreshold };
  const smoothed = keys.map((key) => {
    const original = data.map((point) => point[key]);
    return [key, smoothAndRefill(original, removeSpikes(original, options), alpha)] as const;
  });
  return data.map((point, index) => ({
    ...point,
    ...Object.fromEntries(
      smoothed
        .filter(([key, values]) => key in point || values[index] !== undefined)
        .map(([key, values]) => [key, values[index]]),
    ),
  }));
}

// 按点数的滑动平均：每个数值点取前后各 floor(window/2) 个点取均值。降采样后各时段点数一致，
// 用固定点窗能让 1h/4h/1d 获得一致的平滑度（按时间窗会因每点时间跨度不同而力度不均）。
// null/undefined（断点/off-phase）原样保留。
export function smoothByCount(perTask: AlignedSeries[], windowPoints: number): AlignedSeries[] {
  if (windowPoints <= 1) {
    return perTask;
  }
  const half = Math.floor(windowPoints / 2);
  return perTask.map((series) =>
    series.map((value, index) =>
      isFiniteNumber(value)
        ? mean(series.slice(Math.max(0, index - half), index + half + 1).filter(isFiniteNumber))
        : value,
    ),
  );
}
