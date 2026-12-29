import { isPositiveNumber } from "@/utils/numbers";

export type TimedMetricPoint = {
  time: number;
  // null = 真实断点 (丢包或检测到的中断)——切断线条。
  // undefined = 该 task 在这个对齐 anchor 上根本没有采样 (anchor 是另一个 task 建的)——
  // 须跨过、不当作断点。区分这两者，uPlot 才能跨越 off-phase 列画连续线，同时在真实空缺处断开。
  [key: string]: number | null | undefined;
};

export function median(values: number[]) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

// `spanMissing` 决定缺失的 task key 填成什么。false (默认) 填 `null`——把缺采样当真实断点，
// 适用于 LoadChart 的 fillMissingMetricPoints 这类单序列填充。true 填 `undefined`，让 off-phase
// anchor (另一个 task 建的列) 保持可跨越而非切断每条线。(用布尔而非填充值，因为给有默认值的参数
// 传 `undefined` 只会再次触发默认值。)
export function normalizePoints(points: TimedMetricPoint[], spanMissing = false) {
  if (points.length === 0) {
    return { points: [] as TimedMetricPoint[], keys: [] as string[] };
  }

  const keys = [...new Set(points.flatMap((point) => Object.keys(point)))].filter(
    (key) => key !== "time",
  );

  const fillValue = spanMissing ? undefined : null;
  const base = Object.fromEntries(keys.map((key) => [key, fillValue] as const));
  const deduped = new Map<number, TimedMetricPoint>();

  // 对同一时间戳的点做合并 (而非覆盖)，这样落在已有 anchor 上的某 task 哨兵 null
  // 不会丢掉该 anchor 上其他 task 的值。
  for (const point of [...points].sort((a, b) => a.time - b.time)) {
    const prev = deduped.get(point.time);
    deduped.set(point.time, prev ? { ...prev, ...point } : { ...base, ...point });
  }

  return {
    points: [...deduped.values()].sort((a, b) => a.time - b.time),
    keys,
  };
}

export function detectTypicalIntervalSeconds(
  times: number[],
  fallbackSeconds = 60,
) {
  if (times.length < 2) {
    return fallbackSeconds;
  }
  const unique = Array.from(new Set(times)).sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let index = 1; index < unique.length; index += 1) {
    const gap = unique[index] - unique[index - 1];
    if (gap > 0) {
      gaps.push(gap);
    }
  }
  return gaps.length > 0 ? median(gaps) : fallbackSeconds;
}

interface FillOptions {
  intervalSeconds?: number;
  matchToleranceSeconds?: number;
}

/** 按升序逐个取用采样点的游标。 */
function createPointCursor(points: TimedMetricPoint[]) {
  let index = 0;
  return {
    /** 取出早于 `time` 的下一个点；没有则返回 null。 */
    takeBefore(time: number): TimedMetricPoint | null {
      const point = points[index];
      if (!point || point.time >= time) {
        return null;
      }
      index += 1;
      return point;
    },
    /** 取出与 `time` 相差在 `tolerance` 内的点；没有则返回 null。 */
    takeNear(time: number, tolerance: number): TimedMetricPoint | null {
      const point = points[index];
      if (!point || Math.abs(point.time - time) > tolerance) {
        return null;
      }
      index += 1;
      return point;
    },
  };
}

/** 按固定间隔补齐采样网格：网格上没有采样的位置填 null（真实断点）。 */
export function fillMissingMetricPoints(points: TimedMetricPoint[], options: FillOptions = {}) {
  const { points: sortedPoints, keys } = normalizePoints(points);
  if (sortedPoints.length < 2) {
    return sortedPoints;
  }
  const intervalSeconds =
    options.intervalSeconds ?? detectTypicalIntervalSeconds(sortedPoints.map((point) => point.time));
  if (!isPositiveNumber(intervalSeconds)) {
    return sortedPoints;
  }

  const tolerance = options.matchToleranceSeconds ?? intervalSeconds / 2;
  const base = Object.fromEntries(keys.map((key) => [key, null] as const));
  const filled: TimedMetricPoint[] = [];
  const appendUnmatched = (point: TimedMetricPoint) => {
    const previous = filled[filled.length - 1];
    if (!previous || point.time > previous.time) {
      filled.push({ ...base, ...point });
    } else if (point.time === previous.time) {
      filled[filled.length - 1] = { ...previous, ...point };
    }
  };
  const cursor = createPointCursor(sortedPoints);
  const appendAllBefore = (time: number) => {
    for (let point = cursor.takeBefore(time); point; point = cursor.takeBefore(time)) {
      appendUnmatched(point);
    }
  };

  const last = sortedPoints[sortedPoints.length - 1];
  for (let current = sortedPoints[0].time; current <= last.time; current += intervalSeconds) {
    appendAllBefore(current - tolerance);
    const matched = cursor.takeNear(current, tolerance);
    // 内部采样吸附到网格时间，但保留最新采样自己的时间戳——否则不在网格上的末点会被前移
    // 半个 interval，导致图表右边缘和覆盖范围标签都偏移。
    filled.push({ ...base, ...matched, time: matched === last ? last.time : current });
  }
  appendAllBefore(Number.POSITIVE_INFINITY);
  return filled;
}
