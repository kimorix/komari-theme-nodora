// 分栏清爽 / 数据摘要共用：今日 · 峰值 · 预计剩余（与经典摘要里的 NodeQuotaDailyStats 同源同口径）。
import { useMinuteClock } from "@/hooks/useClock";
import { useNodeTodayTraffic } from "@/features/traffic/hooks/useTodayTrafficStats";
import { resolveTrafficUsage } from "@/features/traffic/model/traffic";
import { estimateRemainingTraffic, getTrafficCycleProgress } from "@/features/traffic/model/trafficForecast";
import { resolveQuotaDaily, type QuotaDailyView } from "@/features/nodes/model/styledViews";
import type { StyledCardModel } from "@/features/nodes/cards/shared";

/** 摘要挂载即查今日流量（打开摘要本身就是一次用户交互，与经典 sheet 一致）。 */
export function useQuotaDaily(
  uuid: string,
  model: StyledCardModel,
  showTodayTraffic: boolean,
): QuotaDailyView {
  const now = useMinuteClock();
  const today = useNodeTodayTraffic(uuid, showTodayTraffic);
  const node = model.node;
  const usage = resolveTrafficUsage(
    node?.traffic_limit_type,
    node?.trafficUp ?? 0,
    node?.trafficDown ?? 0,
    node?.traffic_limit ?? 0,
  );
  const trafficReset = "trafficReset" in model ? model.trafficReset : null;
  const cycle = trafficReset ? getTrafficCycleProgress(trafficReset.day, now) : null;
  const forecast =
    !usage.unlimited && cycle
      ? estimateRemainingTraffic({
          remaining: usage.remaining,
          used: usage.used,
          unlimited: usage.unlimited,
          elapsedDays: cycle.elapsedDays,
          daysLeft: cycle.daysLeft,
        })
      : null;
  return resolveQuotaDaily({
    stat: today.stat,
    forecast,
    used: usage.used,
    limit: usage.limit,
    daysLeft: cycle?.daysLeft ?? 0,
  });
}
