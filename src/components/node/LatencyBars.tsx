import { HealthBars, type HealthBarsProps } from "./HealthBars";

/** 延迟历史条：每格按延迟热度着色，实现与丢包条共用 HealthBars。 */
export function LatencyBars(props: HealthBarsProps) {
  return <HealthBars {...props} metric="latency" />;
}
