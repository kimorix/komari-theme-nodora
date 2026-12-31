import type { NodeInfo, NodeTrafficTotals } from "@/types/komari";
import { resolveNodeCumulative, type FleetCumulativeData } from "./fleetCumulative";
import { resolveTrafficUsage } from "./traffic";
import { resolvePeriodTraffic, type TrafficBaseline } from "./trafficBaseline";
import { getTrafficResetDisplay } from "./trafficReset";

interface TrafficSettings {
  trafficResetDays: Record<string, number>;
  trafficBaselines: Record<string, TrafficBaseline>;
}

/** 先按节点选累计来源，再且仅减一次有效基线。计费方向只作用于当期配额。 */
export function resolveNodeTraffic(
  meta: Pick<NodeInfo, "uuid" | "expired_at" | "traffic_limit" | "traffic_limit_type">,
  counters: Pick<NodeTrafficTotals, "trafficUp" | "trafficDown">,
  fleet: FleetCumulativeData | null | undefined,
  settings: TrafficSettings,
  now: number,
) {
  const { uuid, expired_at, traffic_limit, traffic_limit_type } = meta;
  const cumulative = resolveNodeCumulative(uuid, fleet, counters.trafficUp, counters.trafficDown);
  const trafficReset = getTrafficResetDisplay(expired_at, now, settings.trafficResetDays[uuid]);
  const { period, monthly } = resolvePeriodTraffic(
    cumulative.up,
    cumulative.down,
    trafficReset?.day,
    settings.trafficBaselines[uuid],
    now,
  );
  const quota = resolveTrafficUsage(traffic_limit_type, period.up, period.down, traffic_limit);
  return { cumulative, period, quota, monthly, trafficReset };
}
