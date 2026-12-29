import { formatBytes } from "@/utils/format";
import type { TodayTrafficStat } from "@/utils/trafficStats";

export interface YesterdayUsage {
  label: string;
  incomplete: boolean;
}

/** 没有采样就不显示昨日，避免把“没数据”读成“没流量”。 */
export function yesterdayUsage({
  stat,
  incomplete,
}: {
  stat: TodayTrafficStat | null;
  incomplete: boolean;
}): YesterdayUsage | null {
  if (!stat?.hasSamples) {
    return null;
  }
  return { label: formatBytes(stat.trafficUp + stat.trafficDown), incomplete };
}
