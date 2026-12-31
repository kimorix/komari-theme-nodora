// 巡检判定用的“持续一段时间”的读数：CPU 近 5 分钟平均、各线路近 10 分钟丢包。
import { resolvePingSampleCounts } from "@/services/metrics/pingMetrics";
import type { HomepagePingLine } from "@/types/komari";
import { MINUTE_MS } from "@/utils/time";

/** CPU 看最近这么久的平均值，短时冲高不算。 */
export const CPU_WINDOW_MS = 5 * MINUTE_MS;
/** 采样至少覆盖这么久才下结论；刚上线的节点先不判。 */
const CPU_MIN_COVERAGE_MS = 4 * MINUTE_MS;

/** 线路是否全断只看最近这么久。 */
const LINE_WINDOW_MS = 10 * MINUTE_MS;
/** 窗口里首尾采样至少隔这么久才下结论，避免凭一两个包就判断。 */
const LINE_MIN_SPAN_MS = 5 * MINUTE_MS;
/** 最新采样比这更旧，说明探测已经停了，不再判断。 */
const LINE_STALE_MS = 15 * MINUTE_MS;

export interface TimedPercent {
  timeMs: number;
  value: number;
}

/** 相邻采样的最小间隔；不足两个点时为 null。 */
function sampleIntervalMs(sorted: readonly TimedPercent[]): number | null {
  const gaps = sorted
    .slice(1)
    .map(({ timeMs }, index) => timeMs - sorted[index].timeMs)
    .filter((gap) => gap > 0);
  return gaps.length > 0 ? Math.min(...gaps) : null;
}

/** 截至 endMs 的近 5 分钟 CPU 平均占用；采样不够时为 null。 */
export function averageRecentCpu(samples: readonly TimedPercent[], endMs: number): number | null {
  const sorted = samples
    .filter(({ timeMs, value }) => Number.isFinite(timeMs) && Number.isFinite(value))
    .sort((left, right) => left.timeMs - right.timeMs);
  const intervalMs = sampleIntervalMs(sorted);
  if (intervalMs == null) {
    return null;
  }
  // 采样时刻是一格的起点：格子要落在窗口里，且已经基本走完，粗粒度的半格不拿来凑数。
  const recent = sorted
    .filter(
      ({ timeMs }) =>
        timeMs > endMs - CPU_WINDOW_MS - intervalMs && timeMs + intervalMs <= endMs + MINUTE_MS,
    )
    .slice(-Math.ceil(CPU_WINDOW_MS / intervalMs));
  if (recent.length * intervalMs < CPU_MIN_COVERAGE_MS) {
    return null;
  }
  return recent.reduce((sum, { value }) => sum + value, 0) / recent.length;
}

type LineSamples = Pick<HomepagePingLine, "isAssigned" | "samples">;

function lossSince(samples: LineSamples["samples"], fromMs: number): number | null {
  const recent = samples.filter(({ time }) => time >= fromMs);
  const times = recent.map(({ time }) => time);
  if (recent.length === 0 || Math.max(...times) - Math.min(...times) < LINE_MIN_SPAN_MS) {
    return null;
  }
  const counts = recent.map((sample) =>
    resolvePingSampleCounts({ ...sample, loss: sample.loss ?? undefined }),
  );
  const total = counts.reduce((sum, count) => sum + count.total, 0);
  const lost = counts.reduce((sum, count) => sum + count.lost, 0);
  return (lost / total) * 100;
}

/**
 * 每条已绑定线路近 10 分钟的丢包率；采样不够的为 null。
 * 窗口从各线路里最新的一次采样往回算，某条线路停止探测时不会拿它的旧数据凑数。
 */
export function recentLineLosses(lines: readonly LineSamples[], now: number): (number | null)[] {
  const assigned = lines.filter((line) => line.isAssigned);
  const newest = Math.max(0, ...assigned.flatMap((line) => line.samples.map(({ time }) => time)));
  if (now - newest > LINE_STALE_MS) {
    return assigned.map(() => null);
  }
  return assigned.map((line) => lossSince(line.samples, newest - LINE_WINDOW_MS));
}
