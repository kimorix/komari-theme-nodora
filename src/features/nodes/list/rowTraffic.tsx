import type { ReactNode } from "react";
import { TrafficCompareBadge } from "@/features/traffic/TrafficCompareBadge";
import type { TodayTrafficStat } from "@/features/traffic/model/trafficStats";
import { formatBytes } from "@/utils/format";
import type { RowTraffic } from "@/features/traffic/hooks/useDailyTraffic";

const NO_DATA = "—";

interface DirectionTotals {
  up: string;
  down: string;
  total: string;
}

const NO_TOTALS: DirectionTotals = { up: NO_DATA, down: NO_DATA, total: NO_DATA };

function totalsOf(stat: TodayTrafficStat | null): DirectionTotals {
  return stat
    ? {
        up: formatBytes(stat.trafficUp),
        down: formatBytes(stat.trafficDown),
        total: formatBytes(stat.trafficUp + stat.trafficDown),
      }
    : NO_TOTALS;
}

function sampled(stat: TodayTrafficStat | null | undefined): TodayTrafficStat | null {
  return stat?.hasSamples ? stat : null;
}

interface RowTrafficView {
  today: DirectionTotals;
  yesterday: DirectionTotals;
  yesterdayReady: boolean;
  /** 昨日采样覆盖不足一整天。 */
  incomplete: boolean;
  /** 较昨日的涨跌；任一天没有采样就不比。 */
  compare: ReactNode;
}

/** 一行里今日 / 昨日流量的显示内容；没有采样显示 —，不显示 0。 */
export function rowTrafficView({ today, yesterday }: RowTraffic): RowTrafficView {
  const todayStat = sampled(today);
  const yesterdayStat = sampled(yesterday?.stat);
  const incomplete = yesterdayStat != null && yesterday?.incomplete === true;
  return {
    today: totalsOf(todayStat),
    yesterday: totalsOf(yesterdayStat),
    yesterdayReady: yesterdayStat != null,
    incomplete,
    compare: todayStat && yesterdayStat && (
      <TrafficCompareBadge
        today={todayStat.trafficUp + todayStat.trafficDown}
        yesterday={yesterdayStat.trafficUp + yesterdayStat.trafficDown}
        incomplete={incomplete}
      />
    ),
  };
}
