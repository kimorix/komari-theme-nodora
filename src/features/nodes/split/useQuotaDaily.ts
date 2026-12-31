// 分栏三种风格的摘要共用：今日 · 峰值 · 预计剩余。
import { useMinuteClock } from "@/hooks/useClock";
import { useDailyTrafficLookup } from "@/features/traffic/hooks/useDailyTraffic";
import {
  estimateRemainingTraffic,
  getTrafficCycleProgress,
} from "@/features/traffic/model/trafficForecast";
import { resolveQuotaDaily, type QuotaDailyView } from "@/features/nodes/model/styledViews";
import type { StyledCardModel } from "@/features/nodes/hooks/useStyledCard";

/** 摘要和排行共用今日统计，预测使用同一份当期配额。 */
export function useQuotaDaily(
  uuid: string,
  model: StyledCardModel,
  showTodayTraffic: boolean,
): QuotaDailyView {
  const now = useMinuteClock();
  const trafficOf = useDailyTrafficLookup();
  const usage = model.node ? model.quota : null;
  const trafficReset = model.node ? model.trafficReset : null;
  const cycle = trafficReset ? getTrafficCycleProgress(trafficReset.day, now) : null;
  const forecast =
    usage && !usage.unlimited && cycle
      ? estimateRemainingTraffic({
          remaining: usage.remaining,
          used: usage.used,
          unlimited: usage.unlimited,
          elapsedDays: cycle.elapsedDays,
          daysLeft: cycle.daysLeft,
        })
      : null;
  return resolveQuotaDaily({
    showTodayTraffic,
    stat: showTodayTraffic ? trafficOf(uuid).today : null,
    forecast,
    used: usage?.used ?? 0,
    limit: usage?.limit ?? 0,
    daysLeft: cycle?.daysLeft ?? 0,
  });
}
