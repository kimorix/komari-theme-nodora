import {
  requestDeadline,
  remainingRequestTimeout,
  type ApiCallOptions,
} from "@/services/http/apiClient";
import { queryMetricPayload } from "@/services/rpc/metricQuery";
import {
  NET_TOTAL_DOWN_METRIC,
  NET_TOTAL_UP_METRIC,
  RATE_DOWN_METRIC,
  RATE_UP_METRIC,
  TODAY_TRAFFIC_AGGREGATION,
  TODAY_TRAFFIC_METRIC_KEYS,
  TRAFFIC_DOWN_METRIC,
  TRAFFIC_UP_METRIC,
  type TrafficMetricSeries,
} from "@/features/traffic/model/trafficStats";
import { repairMetricBoundary, rawMetricPoints, getMetricPayloadRange } from "./metricSeries";

// 今日流量的指标查询。

interface TodayTrafficMetricResponse {
  series: TrafficMetricSeries[];
  rangeStartMs: number;
  rangeEndMs: number;
  intervalSeconds?: number;
}

/**
 * 查询浏览器本地“今天”的流量增量与上下行采样峰值。服务端按 5 分钟左右聚合，
 * 速率使用 max；流量总量不再对 traffic.up/down 的 5 分钟增量求和（突发流量会
 * 大幅少记），改为对 net.total.up/down
 * 累计计数器（聚合 last）逐点做 counterDelta 求和，与 records 回退路径同口径。
 * traffic.up/down 仍会拉取（昨日覆盖率判定要用），前端汇总时不再用它算总量。
 */
export async function getTodayTrafficMetrics(
  entityIds: string[],
  startMs: number,
  endMs: number,
  options?: ApiCallOptions,
): Promise<TodayTrafficMetricResponse> {
  if (entityIds.length === 0) {
    return { series: [], rangeStartMs: startMs, rangeEndMs: endMs };
  }

  const fiveMinutesMs = 5 * 60 * 1000;
  const deadline = requestDeadline(options?.timeout);
  const maxPoints = Math.max(1, Math.ceil((endMs - startMs) / fiveMinutesMs));
  // 总量与速率同用 5 分钟桶：此前总量只取 12 点（约一小时一桶），当前小时
  // 未封口的桶不计入汇总，突发流量要等整点后才出现在今日总量里。
  const totalMaxPoints = maxPoints;
  const requestRange = { rangeStartMs: startMs, rangeEndMs: endMs };
  const metricPayload = await queryMetricPayload(
    {
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      entity_ids: entityIds,
      metric_keys: TODAY_TRAFFIC_METRIC_KEYS,
      max_points: maxPoints,
      max_points_by_metric: {
        [TRAFFIC_UP_METRIC]: totalMaxPoints,
        [TRAFFIC_DOWN_METRIC]: totalMaxPoints,
        [NET_TOTAL_UP_METRIC]: totalMaxPoints,
        [NET_TOTAL_DOWN_METRIC]: totalMaxPoints,
        [RATE_UP_METRIC]: maxPoints,
        [RATE_DOWN_METRIC]: maxPoints,
      },
      aggregation_by_metric: TODAY_TRAFFIC_AGGREGATION,
      fill_empty: false,
    },
    options?.signal,
    remainingRequestTimeout(deadline),
  );
  let series: TrafficMetricSeries[] = metricPayload.series.map((item) => ({
    metricKey: item.metric_key,
    client: item.entity_id,
    intervalSeconds: item.interval_seconds,
    points: item.points,
  }));
  series = await repairMetricBoundary(
    series,
    metricPayload,
    requestRange,
    {
      entity_ids: entityIds,
      metric_keys: TODAY_TRAFFIC_METRIC_KEYS,
    },
    (item, intervalSeconds) => ({
      metricKey: item.metric_key,
      client: item.entity_id,
      intervalSeconds,
      points: rawMetricPoints(item),
    }),
    TODAY_TRAFFIC_AGGREGATION,
    options?.signal,
    remainingRequestTimeout(deadline),
  );
  const intervalSeconds = Math.max(0, ...series.map((item) => item.intervalSeconds ?? 0));
  return {
    series,
    ...getMetricPayloadRange(metricPayload, requestRange),
    intervalSeconds: intervalSeconds > 0 ? intervalSeconds : undefined,
  };
}
