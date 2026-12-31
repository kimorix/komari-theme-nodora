import { SECOND_MS, normalizeEpochMs } from "@/utils/time";

type HistoryTimeValue = string | number;

function historyTimeMs(value: HistoryTimeValue) {
  if (typeof value === "number") {
    return normalizeEpochMs(value);
  }
  return Date.parse(value);
}

/** 从旧记录接口的时间戳推导典型采样周期，供覆盖率和断点判断补齐边缘区间。 */
export function inferHistoryIntervalSeconds(
  records: Array<{ time: HistoryTimeValue }>,
) {
  const times = Array.from(
    new Set(
      records
        .map((record) => historyTimeMs(record.time))
        .filter((time) => Number.isFinite(time) && time > 0),
    ),
  ).sort((left, right) => left - right);
  const intervals: number[] = [];
  for (let index = 1; index < times.length; index += 1) {
    const seconds = (times[index] - times[index - 1]) / SECOND_MS;
    if (seconds > 0) {
      intervals.push(seconds);
    }
  }
  if (intervals.length === 0) {
    return undefined;
  }
  intervals.sort((left, right) => left - right);
  return intervals[Math.floor(intervals.length / 2)];
}
