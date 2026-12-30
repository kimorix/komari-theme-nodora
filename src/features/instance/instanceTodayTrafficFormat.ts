import { formatTrafficDirs } from "@/utils/format";
import type { TodayTrafficStat } from "@/features/traffic/model/trafficStats";

export function formatTodayTrafficValue(
  stat: TodayTrafficStat | undefined,
  pending: boolean,
  isError: boolean,
): string {
  if (isError && !stat) {
    return "今日流量加载失败";
  }
  if (pending && !stat) {
    return "—";
  }
  if (isError) {
    if (!stat || !stat.hasSamples) {
      return "今日暂无采样（更新失败）";
    }
    return `${formatTrafficDirs(stat.trafficUp, stat.trafficDown)}（更新失败）`;
  }
  if (!stat || !stat.hasSamples) {
    return "今日暂无采样";
  }
  return formatTrafficDirs(stat.trafficUp, stat.trafficDown);
}
