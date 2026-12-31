import { useDailyTrafficLookup, type RowTraffic } from "@/features/traffic/hooks/useDailyTraffic";
import { yesterdayUsage, type YesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { formatBytes } from "@/utils/format";

export interface DailyUsage {
  todayLabel: string | null;
  yesterday: YesterdayUsage | null;
}

export function formatDailyUsage({ today, yesterday }: RowTraffic): DailyUsage {
  return {
    todayLabel: today?.hasSamples ? formatBytes(today.trafficUp + today.trafficDown) : null,
    yesterday: yesterday ? yesterdayUsage(yesterday) : null,
  };
}

/** 卡片只读取首页已加载的统计，关闭展示时不把缓存值带回卡片。 */
export function useDailyUsage(uuid: string, enabled: boolean): DailyUsage | null {
  const trafficOf = useDailyTrafficLookup();
  return enabled ? formatDailyUsage(trafficOf(uuid)) : null;
}
