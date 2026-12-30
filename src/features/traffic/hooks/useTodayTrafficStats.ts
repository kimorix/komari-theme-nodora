// 今日流量查询：没有 Provider、没有激活注册表。
// 「今日」只是展示值，挂载即查、卸载即停是 TanStack Query 本身的语义，
// 不需要再手写一套“谁在用”的开关：同一个节点的多个调用方共用同一查询键，
// React Query 自动去重；最后一个订阅方卸载后查询停止轮询、缓存按 gcTime 保留。
// 需要“只在某时查”（如弹层只在打开时查），调用方把 enabled 传进来即可。
import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import { useMinuteClock } from "@/hooks/useClock";
import type { LoadRecord } from "@/types/komari";
import { fetchBatchedLoadRecords } from "./loadRecordsBatch";
import {
  getTodayTrafficRecordRangeHours,
  getTodayTrafficRefreshInterval,
} from "./todayTrafficQueryPolicy";
import {
  getTodayTrafficMetrics,
  MetricApiUnavailableError,
  warnDegradedOnce,
} from "@/services/api";
import {
  buildTodayTrafficMetricSamples,
  buildTodayTrafficRecordSamples,
  localDayStartMs,
  summarizeTodayTrafficMetrics,
  summarizeTodayTrafficRecords,
  type TodayTrafficSample,
  type TodayTrafficStat,
} from "@/features/traffic/model/trafficStats";

const OPTIONAL_METRIC_TIMEOUT_MS = 6_000;
const FALLBACK_REQUEST_TIMEOUT_MS = 8_000;
// 今日流量查询模式："full" 全量含采样点，"summary" 仅汇总行。
const TODAY_TRAFFIC_QUERY_MODE_FULL = "full" as const;
const TODAY_TRAFFIC_QUERY_MODE_SUMMARY = "summary" as const;
type TodayTrafficQueryMode =
  | typeof TODAY_TRAFFIC_QUERY_MODE_FULL
  | typeof TODAY_TRAFFIC_QUERY_MODE_SUMMARY;

interface TodayTrafficStatsResponse {
  rows: TodayTrafficStat[];
  samplesByUuid: Record<string, TodayTrafficSample[]>;
  rangeStartMs: number;
  rangeEndMs: number;
  intervalSeconds?: number;
  source: "metrics" | "records";
}

/** 单个节点的今日流量视图：与昨日钩子同一形状，没有 available / setActive。 */
export interface NodeTodayTrafficView {
  stat: TodayTrafficStat | null;
  source: TodayTrafficStatsResponse["source"] | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  dataUpdatedAt: number;
  refetch: () => Promise<unknown>;
}

/**
 * 取单个节点的今日流量统计。挂载即订阅查询、卸载即停止轮询，
 * 与昨日钩子 `useNodeYesterdayTraffic(uuid, enabled)` 同一用法。
 * enabled 为 false 时不发请求（卡片用主题开关、弹层用打开状态传进来）。
 */
export function useNodeTodayTraffic(
  uuid: string,
  enabled = true,
): NodeTodayTrafficView {
  const now = useMinuteClock();
  const query = useQuery(
    getTodayTrafficQueryOptions(
      [uuid],
      now,
      TODAY_TRAFFIC_QUERY_MODE_SUMMARY,
      enabled,
    ),
  );
  return {
    stat: query.data?.rows[0] ?? null,
    source: query.data?.source,
    isPending: query.isPending,
    isError: query.isError,
    isFetching: query.isFetching,
    dataUpdatedAt: query.dataUpdatedAt,
    refetch: query.refetch,
  };
}

export function throwIfSignalAborted(signal: AbortSignal): void {
  if (!signal.aborted) {
    return;
  }
  const reason = "reason" in signal ? signal.reason : undefined;
  if (reason !== undefined) {
    throw reason;
  }
  throw new DOMException("Aborted", "AbortError");
}

export async function loadRecordFallback(
  uuids: string[],
  startMs: number,
  endMs: number,
  signal: AbortSignal,
  mode: TodayTrafficQueryMode,
  onRecords?: (uuid: string, records: LoadRecord[]) => void,
): Promise<Pick<TodayTrafficStatsResponse, "rows" | "samplesByUuid">> {
  throwIfSignalAborted(signal);
  const rows: TodayTrafficStat[] = [];
  const samplesByUuid: Record<string, TodayTrafficSample[]> = {};
  const rangeHours = getTodayTrafficRecordRangeHours(startMs, endMs);
  let failureCount = 0;
  let firstFailure: unknown = null;
  const batched = await fetchBatchedLoadRecords(uuids, rangeHours, {
    signal,
    timeout: FALLBACK_REQUEST_TIMEOUT_MS,
    onBatchSettled: () => throwIfSignalAborted(signal),
  });
  for (const { uuid, result } of batched) {
    // 单节点失败按空数据占位,不拖垮整页;全军覆没才让整页进入错误态。
    if (result.status === "rejected") {
      failureCount += 1;
      firstFailure ??= result.reason;
      rows.push(summarizeTodayTrafficRecords(uuid, [], startMs, endMs));
      if (mode === TODAY_TRAFFIC_QUERY_MODE_FULL) {
        samplesByUuid[uuid] = [];
      }
      continue;
    }
    onRecords?.(uuid, result.value.records);
    rows.push(summarizeTodayTrafficRecords(uuid, result.value.records, startMs, endMs));
    if (mode === TODAY_TRAFFIC_QUERY_MODE_FULL) {
      samplesByUuid[uuid] = buildTodayTrafficRecordSamples(result.value.records, startMs, endMs);
    }
  }
  if (failureCount > 0 && failureCount === uuids.length) {
    throw firstFailure instanceof Error
      ? firstFailure
      : new Error("today traffic fallback failed for all nodes");
  }
  return { rows, samplesByUuid };
}

export function getTodayTrafficQueryOptions(
  uuids: string[],
  now: number,
  mode: TodayTrafficQueryMode,
  enabled = true,
) {
  const stableUuids = [...new Set(uuids)].sort();
  const startMs = localDayStartMs(now);
  const uuidSignature = stableUuids.join(",");

  return queryOptions({
    queryKey: ["traffic-stats", "today", startMs, mode, uuidSignature],
    queryFn: async ({ signal }): Promise<TodayTrafficStatsResponse> => {
      const endMs = Date.now();
      try {
        const data = await getTodayTrafficMetrics(stableUuids, startMs, endMs, {
          signal,
          timeout: OPTIONAL_METRIC_TIMEOUT_MS,
        });
        return {
          rows: summarizeTodayTrafficMetrics(data.series, stableUuids),
          samplesByUuid:
            mode === TODAY_TRAFFIC_QUERY_MODE_FULL
              ? Object.fromEntries(
                  stableUuids.map((uuid) => [
                    uuid,
                    buildTodayTrafficMetricSamples(data.series, uuid),
                  ]),
                )
              : {},
          rangeStartMs: data.rangeStartMs,
          rangeEndMs: data.rangeEndMs,
          intervalSeconds: data.intervalSeconds,
          source: "metrics",
        };
      } catch (error) {
        if (signal.aborted) {
          throw error;
        }
        warnDegradedOnce(
          "today-traffic",
          error instanceof MetricApiUnavailableError
            ? "检测到旧版后端,今日流量已使用逐节点 records 统计"
            : "今日流量 metrics 查询异常,已回退逐节点 records 统计",
        );
        const fallback = await loadRecordFallback(
          stableUuids,
          startMs,
          endMs,
          signal,
          mode,
        );
        return {
          ...fallback,
          rangeStartMs: startMs,
          rangeEndMs: endMs,
          source: "records",
        };
      }
    },
    enabled: enabled && stableUuids.length > 0,
    staleTime: 60_000,
    refetchInterval: (query) =>
      getTodayTrafficRefreshInterval(
        query.state.data?.source,
        query.state.error != null,
      ),
    refetchOnWindowFocus: "always",
    retry: 1,
  });
}

export function useTodayTrafficStats(
  uuids: string[],
  now: number,
  mode: TodayTrafficQueryMode = TODAY_TRAFFIC_QUERY_MODE_FULL,
) {
  return useQuery(getTodayTrafficQueryOptions(uuids, now, mode));
}

export function preloadTodayTrafficStats(
  queryClient: QueryClient,
  uuids: string[],
  now = Date.now(),
) {
  if (uuids.length === 0) {
    return Promise.resolve();
  }
  return queryClient.prefetchQuery(
    getTodayTrafficQueryOptions(uuids, now, TODAY_TRAFFIC_QUERY_MODE_FULL),
  );
}
