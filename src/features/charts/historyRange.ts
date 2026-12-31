import type { MetricRangeMeta } from "@/types/komari";
import { HOUR_MS, SECOND_MS, msToWholeMinutes } from "@/utils/time";

function finitePositive(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function historyChartRangeSeconds(
  meta: MetricRangeMeta | null | undefined,
): [number, number] | null {
  if (!finitePositive(meta?.rangeStartMs) || !finitePositive(meta?.rangeEndMs)) {
    return null;
  }
  const start = (meta?.rangeStartMs ?? 0) / SECOND_MS;
  const end = (meta?.rangeEndMs ?? 0) / SECOND_MS;
  return end > start ? [start, end] : null;
}

function formatDuration(ms: number) {
  const hours = ms / HOUR_MS;
  if (hours >= 24) {
    const days = hours / 24;
    return `${Number(days.toFixed(1))} 天`;
  }
  if (hours >= 1) {
    return `${Number(hours.toFixed(1))} 小时`;
  }
  const minutes = msToWholeMinutes(ms);
  return `${minutes} 分钟`;
}

export function historyCoverageLabel(
  meta: MetricRangeMeta | null | undefined,
  actualStartSeconds: number | null | undefined,
  actualEndSeconds: number | null | undefined,
) {
  const range = historyChartRangeSeconds(meta);
  if (!range || !finitePositive(actualStartSeconds) || !finitePositive(actualEndSeconds)) {
    return null;
  }
  if ((actualEndSeconds ?? 0) < (actualStartSeconds ?? 0)) {
    return null;
  }

  const requestedMs = (range[1] - range[0]) * SECOND_MS;
  const intervalMs = Math.max(0, meta?.intervalSeconds ?? 0) * SECOND_MS;
  const actualMs = Math.min(
    requestedMs,
    Math.max(intervalMs, ((actualEndSeconds ?? 0) - (actualStartSeconds ?? 0)) * SECOND_MS + intervalMs),
  );
  const ratio = requestedMs > 0 ? actualMs / requestedMs : 0;
  // 历史图表覆盖率口径与昨日阈值统一为 0.95：无明确区分依据，
  // 这里只用于实例详情页 LoadChart/PingChart 的历史图（保留期内的实际覆盖时长）。
  return ratio >= 0.95
    ? `覆盖完整 ${formatDuration(requestedMs)}`
    : `实际覆盖 ${formatDuration(actualMs)} / ${formatDuration(requestedMs)}`;
}
