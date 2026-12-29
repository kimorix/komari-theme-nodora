import * as React from "react";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { useTodayTrafficStats } from "@/features/traffic/hooks/useTodayTrafficStats";
import {
  useYesterdaySamePeriodStats,
  useYesterdayTrafficStats,
} from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { describeCompareBasis } from "@/features/traffic/model/samePeriodCompare";
import type { TodayTrafficSample } from "@/features/traffic/model/trafficStats";
import type { YesterdayStatus } from "@/features/traffic/model/yesterdayStatus";
import {
  summarizeYesterday,
  type YesterdaySummary,
} from "@/features/traffic/model/yesterdaySummary";
import { useMinuteClock } from "@/hooks/useClock";
import {
  buildTrafficDetails,
  resolveYesterdayStatus,
  summarizeToday,
  type TodaySummary,
  type TrafficDetail,
} from "./trafficPageModel";

const NO_SAMPLES: TodayTrafficSample[] = [];

export interface TrafficPageData {
  now: number;
  /** 今日数据统计到的时刻。 */
  updatedAt: number;
  details: TrafficDetail[];
  today: TodaySummary;
  yesterday: YesterdaySummary;
  yesterdayStatus: YesterdayStatus;
  yesterdayPending: boolean;
  /** “较昨日”的对比口径说明（同时段实测 / 折算）。 */
  basisText: string;
  samplesOf: (uuid: string) => TodayTrafficSample[];
}

type TrafficPageStatus = "empty" | "pending" | "error" | "ready";

function statusOf(nodeCount: number, query: { isPending: boolean; isError: boolean }) {
  if (nodeCount === 0) {
    return "empty";
  }
  if (query.isPending) {
    return "pending";
  }
  return query.isError ? "error" : "ready";
}

/** 流量页的查询与汇总：今日、昨日全天、昨日同时段各一次批量请求。 */
export function useTrafficPage() {
  const now = useMinuteClock();
  const nodes = useVisibleNodes();
  const uuids = React.useMemo(() => nodes.map((node) => node.uuid), [nodes]);
  const todayQuery = useTodayTrafficStats(uuids, now);
  const yesterdayQuery = useYesterdayTrafficStats(uuids);
  // 拿不到昨日同时段时按昨日全天 × 时间进度折算，见 samePeriodCompare.ts。
  const samePeriodQuery = useYesterdaySamePeriodStats(uuids, now);
  const todayData = todayQuery.data;
  const yesterdayData = yesterdayQuery.data;
  const samePeriodData = samePeriodQuery.data;
  const updatedAt = todayData?.rangeEndMs ?? now;

  const details = React.useMemo(
    () =>
      buildTrafficDetails({
        nodes,
        today: todayData?.rows,
        yesterday: yesterdayData?.byUuid,
        yesterdayErrors: yesterdayData?.errors,
        samePeriod: samePeriodData?.byUuid,
        updatedAt,
      }),
    [
      nodes,
      samePeriodData?.byUuid,
      todayData?.rows,
      updatedAt,
      yesterdayData?.byUuid,
      yesterdayData?.errors,
    ],
  );
  const today = React.useMemo(() => summarizeToday(details), [details]);
  // 不完整的节点计入昨日总量、不进对比；对比用每个节点的同时段基线。
  const yesterday = React.useMemo(
    () =>
      summarizeYesterday(
        details.map((detail) => ({
          name: detail.node.name,
          today: detail.stat,
          yesterday: detail.yesterday,
          baseline: detail.baseline,
        })),
      ),
    [details],
  );

  const data: TrafficPageData = {
    now,
    updatedAt,
    details,
    today,
    yesterday,
    yesterdayStatus: resolveYesterdayStatus(yesterday, yesterdayQuery),
    yesterdayPending: yesterdayQuery.isPending,
    basisText: describeCompareBasis(yesterday.compareBasis ?? "prorated", updatedAt),
    samplesOf: (uuid) => todayData?.samplesByUuid[uuid] ?? NO_SAMPLES,
  };
  const status: TrafficPageStatus = statusOf(nodes.length, todayQuery);
  return {
    status,
    data,
    hasToday: todayData != null,
    isTodayFetching: todayQuery.isFetching,
    isFetching: todayQuery.isFetching || yesterdayQuery.isFetching,
    refetchAll: () => {
      void todayQuery.refetch();
      void yesterdayQuery.refetch();
      void samePeriodQuery.refetch();
    },
  };
}
