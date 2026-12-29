import { clamp, isFiniteNumber, isPositiveNumber } from "@/utils/numbers";
import {
  detectTypicalIntervalSeconds,
  normalizePoints,
  type TimedMetricPoint,
} from "./metricPoints";

// 每个检测到的 gap 最多插入的 null 标记点数上限，避免长时间中断把对齐数组撑成上千个点。
const MAX_SENTINELS_PER_GAP = 6;

// 空缺超过「桥接阈值」才算真实中断、插 null 断点；更小的空缺留给 uPlot 跨过，避免漏采把线切碎。
// 阈值：周期 × 6，再钳到 [2min, 30min]。
const GAP_BREAK_INTERVAL_MULTIPLIER = 6;
const GAP_BREAK_MIN_SECONDS = 120; // 下限 2min：短周期任务偶尔抖动不至于一漏就断
const GAP_BREAK_MAX_SECONDS = 1800; // 上限 30min：再长的洞一定断，不画跨越超长空缺的假线

// 在升序 `times` 上二分查找与 `target` 相差在 `tolerance` 内的下标，没有则返回 -1。
// 用于把断点 null 合并到已有的他 task anchor 上，而不是新建一个近重复列。
function findPointNearTime(times: number[], target: number, tolerance: number) {
  let low = 0;
  let high = times.length - 1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const value = times[mid];
    if (Math.abs(value - target) <= tolerance) {
      return mid;
    }
    if (value < target) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return -1;
}

interface GapSentinelOptions {
  intervals?: Map<string, number>;
  defaultInterval?: number;
  matchToleranceRatio?: number;
}

/** 一段空缺里应当有采样、却没有的时刻；有数量上限，避免长时间中断把点数撑爆。 */
function listExpectedTimes(from: number, to: number, interval: number, tolerance: number) {
  const expected: number[] = [];
  for (
    let time = from + interval;
    time < to - tolerance && expected.length < MAX_SENTINELS_PER_GAP;
    time += interval
  ) {
    expected.push(time);
  }
  return expected;
}

/** 单个 task 的全部真实中断里，需要标成断开的时刻。 */
function listBreakTimes(validTimes: number[], interval: number, tolerance: number) {
  const breakThreshold = clamp(
    interval * GAP_BREAK_INTERVAL_MULTIPLIER,
    GAP_BREAK_MIN_SECONDS,
    GAP_BREAK_MAX_SECONDS,
  );
  return validTimes.slice(1).flatMap((current, index) => {
    const previous = validTimes[index];
    return current - previous > breakThreshold
      ? listExpectedTimes(previous, current, interval, tolerance)
      : [];
  });
}

/** 在真实中断处插入 null 断点，让 uPlot 断线；小空缺保持可跨越。 */
export function insertMetricGapSentinels(
  points: TimedMetricPoint[],
  options: GapSentinelOptions = {},
) {
  const { points: sortedPoints, keys } = normalizePoints(points, true);
  if (sortedPoints.length < 2) {
    return sortedPoints;
  }

  const existingTimes = sortedPoints.map((point) => point.time);
  const defaultInterval = options.defaultInterval ?? detectTypicalIntervalSeconds(existingTimes);
  const toleranceRatio = options.matchToleranceRatio ?? 0.25;
  const sentinels = new Map<number, TimedMetricPoint>();

  // 把 task 在 `time` 标为断开：此处已有别的 task 的 anchor 就把 null 设到它上面
  // （不新建近重复列）；否则加哨兵——合并而非覆盖，多个 task 同时中断也都能保留。
  const markBroken = (key: string, time: number, tolerance: number) => {
    const nearIndex = findPointNearTime(existingTimes, time, tolerance);
    if (nearIndex >= 0) {
      sortedPoints[nearIndex][key] = null;
      return;
    }
    const sentinel = sentinels.get(time) ?? { time };
    sentinel[key] = null;
    sentinels.set(time, sentinel);
  };

  for (const key of keys) {
    const validTimes = sortedPoints
      .filter((point) => isFiniteNumber(point[key]))
      .map((point) => point.time);
    const configured = options.intervals?.get(key);
    const interval = isPositiveNumber(configured)
      ? configured
      : detectTypicalIntervalSeconds(validTimes, defaultInterval);
    if (!isPositiveNumber(interval)) {
      continue;
    }
    const tolerance = Math.max(1, interval * toleranceRatio);
    listBreakTimes(validTimes, interval, tolerance).forEach((time) =>
      markBroken(key, time, tolerance),
    );
  }

  return sentinels.size === 0
    ? sortedPoints
    : normalizePoints([...sortedPoints, ...sentinels.values()], true).points;
}
