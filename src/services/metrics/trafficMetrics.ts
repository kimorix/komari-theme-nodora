import type { MetricSeriesPoint } from "@/types/komari";

/** 查询流量使用的协议字段、各字段的降采样策略与返回序列。 */
export const TRAFFIC_UP_METRIC = "traffic.up";
export const TRAFFIC_DOWN_METRIC = "traffic.down";
export const NET_TOTAL_UP_METRIC = "net.total.up";
export const NET_TOTAL_DOWN_METRIC = "net.total.down";
export const RATE_UP_METRIC = "net.out.rate";
export const RATE_DOWN_METRIC = "net.in.rate";

export const TODAY_TRAFFIC_METRIC_KEYS = [
  TRAFFIC_UP_METRIC,
  TRAFFIC_DOWN_METRIC,
  NET_TOTAL_UP_METRIC,
  NET_TOTAL_DOWN_METRIC,
  RATE_UP_METRIC,
  RATE_DOWN_METRIC,
] as const;

export const TODAY_TRAFFIC_AGGREGATION = {
  [TRAFFIC_UP_METRIC]: "sum",
  [TRAFFIC_DOWN_METRIC]: "sum",
  // 累计计数器不能 sum：桶内只能取末值（last），否则同一累计量会被重复加和。
  // 与 loadMetrics.ts 的 LOAD_LAST_AGGREGATION 一致（同一组 net.total 指标），
  // 后端 MetricBoundaryAggregation 本就支持 "last"。
  [NET_TOTAL_UP_METRIC]: "last",
  [NET_TOTAL_DOWN_METRIC]: "last",
  [RATE_UP_METRIC]: "max",
  [RATE_DOWN_METRIC]: "max",
} as const;

export interface TrafficMetricSeries {
  metricKey: string;
  client: string;
  intervalSeconds?: number;
  points: MetricSeriesPoint[];
}
