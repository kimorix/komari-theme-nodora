import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useMinuteClock } from "@/hooks/useClock";
import { localDayStartMs, type TodayTrafficStat } from "@/features/traffic/model/trafficStats";
import {
  yesterdaySamePeriodWindow,
  yesterdayWindow,
} from "@/features/traffic/model/samePeriodCompare";
import type { WindowTrafficResult } from "@/features/traffic/model/yesterdayCoverage";
import {
  fetchYesterdayBatch,
  type YesterdayRange,
  type YesterdayTrafficBatchResponse,
  fetchWindowStat,
  fetchYesterdaySamePeriodBatch,
  isSamePeriodWindowUsable,
  samePeriodUnavailableDays,
} from "./yesterdayTrafficLoader";

// 昨日窗口已经结束，数值基本不再变化：批量结果缓存更久，只做低频复查（应对午夜后后端补写）。
const YESTERDAY_BATCH_STALE_MS = 5 * 60_000;
const YESTERDAY_BATCH_REFRESH_MS = 15 * 60_000;
const YESTERDAY_BATCH_KEY = "yesterday-batch";
// 批量昨日查询共用缓存策略：两路 useQuery 同 stale/复查节奏，失败只重试 1 次。
const YESTERDAY_BATCH_QUERY_OPTIONS = {
  staleTime: YESTERDAY_BATCH_STALE_MS,
  refetchInterval: YESTERDAY_BATCH_REFRESH_MS,
  retry: 1,
} as const;
// 流量查询键首段：今日/昨日查询共用 "traffic-stats" 命名空间。
const TRAFFIC_STATS_KEY_SEGMENT = "traffic-stats" as const;

function useYesterdayRange(): YesterdayRange {
  const nowMs = useMinuteClock();
  return { ...yesterdayWindow(localDayStartMs(nowMs)), nowMs };
}

export interface YesterdayTrafficView {
  stat: TodayTrafficStat | null;
  source: "metrics" | "records" | "snapshot" | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  dataUpdatedAt: number;
  incomplete: boolean;
  refetch: () => Promise<unknown>;
}

/**
 * 多节点昨日流量：一次 metrics 批量查询（与今日同口径），旧后端回退逐节点 records（并发 8）。
 * 按“昨日 0 点 + 节点集合”缓存；单节点 useNodeYesterdayTraffic 会先从这里取已有结果。
 */
export function useYesterdayTrafficStats(uuids: readonly string[], enabled = true) {
  const range = useYesterdayRange();
  const stableUuids = [...new Set(uuids)].sort();
  const signature = stableUuids.join(",");
  return useQuery({
    queryKey: [TRAFFIC_STATS_KEY_SEGMENT, YESTERDAY_BATCH_KEY, range.startMs, signature],
    queryFn: ({ signal }) => fetchYesterdayBatch(stableUuids, range, signal),
    enabled: enabled && stableUuids.length > 0,
    ...YESTERDAY_BATCH_QUERY_OPTIONS,
  });
}

/** 从任一已缓存的批量昨日查询里找该节点的结果，供单节点查询做 initialData。 */
function findCachedYesterdayTraffic(
  queryClient: QueryClient,
  uuid: string,
  startMs: number,
): { result: WindowTrafficResult; updatedAt: number } | undefined {
  const entries = queryClient.getQueriesData<YesterdayTrafficBatchResponse>({
    queryKey: [TRAFFIC_STATS_KEY_SEGMENT, YESTERDAY_BATCH_KEY, startMs],
  });
  for (const [key, data] of entries) {
    const result = data?.byUuid[uuid];
    if (!result) {
      continue;
    }
    return { result, updatedAt: queryClient.getQueryState(key)?.dataUpdatedAt ?? 0 };
  }
  return undefined;
}

/** 弹层打开时才查昨天；窗口按本地 0 点算，与今日同一算法。 */
export function useNodeYesterdayTraffic(uuid: string, enabled: boolean): YesterdayTrafficView {
  const range = useYesterdayRange();
  const { startMs } = range;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [TRAFFIC_STATS_KEY_SEGMENT, "yesterday", startMs, uuid],
    queryFn: ({ signal }) => fetchWindowStat(uuid, range, signal),
    // 流量页/列表已批量查过昨日时直接复用，弹层与详情页不再单独发请求（仍按 staleTime 复查）。
    initialData: () => findCachedYesterdayTraffic(queryClient, uuid, startMs)?.result,
    initialDataUpdatedAt: () => findCachedYesterdayTraffic(queryClient, uuid, startMs)?.updatedAt,
    enabled: enabled && uuid.length > 0,
    // 昨日窗口已结束：低频复查即可，聚焦时也只在过期后才重查。
    ...YESTERDAY_BATCH_QUERY_OPTIONS,
  });
  return {
    stat: query.data?.stat ?? null,
    source: query.data?.source,
    isPending: query.isPending,
    isError: query.isError,
    isFetching: query.isFetching,
    dataUpdatedAt: query.dataUpdatedAt,
    incomplete: query.data?.incomplete ?? false,
    refetch: query.refetch,
  };
}

// ── 昨日同时段（流量详情页“较昨日”口径）──
// 窗口终点按 5 分钟对齐（与采样桶同粒度），同一个 5 分钟内复用结果，不每分钟重查。
const SAME_PERIOD_STEP_MS = 5 * 60_000;
const SAME_PERIOD_KEY = "yesterday-same-period";
/** 昨日 00:00 → 昨日同一钟点（按 5 分钟对齐）的批量流量；拿不到时 data.byUuid 为空。 */
export function useYesterdaySamePeriodStats(uuids: readonly string[], nowMs: number, enabled = true) {
  const aligned = Math.floor(nowMs / SAME_PERIOD_STEP_MS) * SAME_PERIOD_STEP_MS;
  const { startMs, endMs } = yesterdaySamePeriodWindow(aligned);
  const stableUuids = [...new Set(uuids)].sort();
  const signature = stableUuids.join(",");
  return useQuery({
    queryKey: [TRAFFIC_STATS_KEY_SEGMENT, SAME_PERIOD_KEY, startMs, endMs, signature],
    queryFn: ({ signal }) => fetchYesterdaySamePeriodBatch(stableUuids, startMs, endMs, signal),
    enabled:
      enabled &&
      stableUuids.length > 0 &&
      isSamePeriodWindowUsable(startMs, endMs) &&
      !samePeriodUnavailableDays.has(startMs),
    staleTime: SAME_PERIOD_STEP_MS,
    retry: 0,
    // 换到下一个 5 分钟窗口时先沿用上一份，避免口径在“实测/折算”之间闪一下。
    placeholderData: (previous) => (previous?.startMs === startMs ? previous : undefined),
  });
}
