import { HealthBars, type HealthBarsProps } from "./HealthBars";

/** 丢包历史条：每格按丢包率着色，实现与延迟条共用 HealthBars。 */
export function QualityBars(props: HealthBarsProps) {
  return <HealthBars {...props} metric="loss" />;
}
