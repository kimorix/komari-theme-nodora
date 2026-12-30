import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { getNodeMetricsSnapshot, subscribeToNodeMetrics } from "@/services/websocket/wsStore";
import { loadRecordFallback } from "@/features/traffic/hooks/useTodayTrafficStats";
import { MetricApiUnavailableError, queryMetricPayload } from "@/services/rpc/metricQuery";
import {
  buildTodayTrafficMetricSamples,
  RATE_DOWN_METRIC,
  RATE_UP_METRIC,
  type TodayTrafficSample,
} from "@/features/traffic/model/trafficStats";
import { HOUR_MS, MINUTE_MS } from "@/utils/time";
import { hourlyRates, summarizeResources } from "@/features/nodes/model/dashboard";
import type { NodeInfo } from "@/types/komari";

// 让资源卡单独订阅，不因 CPU 抖动而重排整个首页。
export function useResources(nodes: readonly NodeInfo[]) {
  const store = React.useMemo(() => {
    const read = () =>
      summarizeResources(
        nodes.map((node) => ({
          cores: node.cpu_cores || 0,
          metrics: getNodeMetricsSnapshot(node.uuid),
        })),
      );
    let snapshot = read();
    return {
      subscribe(notify: () => void) {
        let queued = false;
        const refresh = () => {
          if (queued) {
            return;
          }
          queued = true;
          queueMicrotask(() => {
            queued = false;
            snapshot = read();
            notify();
          });
        };
        const stop = nodes.map((node) => subscribeToNodeMetrics(node.uuid, refresh));
        refresh();
        return () => stop.forEach((unsubscribe) => unsubscribe());
      },
      getSnapshot: () => snapshot,
    };
  }, [nodes]);
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

type RateSamples = Record<string, TodayTrafficSample[]>;
const EMPTY_RATES: RateSamples = {};
/** 各节点近 1 小时速率；null 表示还在加载。 */
export const RateHistory = React.createContext<RateSamples | null>(EMPTY_RATES);

/** 给 RateHistory 用的值：区分“还在加载”和“加载完但没有数据”。 */
export function rateSamples({ data, isPending }: ReturnType<typeof useRateHistory>) {
  return isPending ? null : (data?.samples ?? EMPTY_RATES);
}

// 单独请求速率，避免以今天零点为起点的累计流量统计在跨日时丢掉一段曲线。
export function useRateHistory(ids: string[], enabled: boolean) {
  return useQuery({
    queryKey: ["home-hourly-rates", ids],
    enabled: enabled && ids.length > 0,
    staleTime: MINUTE_MS,
    refetchInterval: MINUTE_MS,
    retry: false,
    queryFn: async ({ signal }) => {
      const end = Date.now();
      const response = await queryMetricPayload(
        {
          entity_ids: ids,
          metric_keys: [RATE_UP_METRIC, RATE_DOWN_METRIC],
          start: new Date(end - HOUR_MS).toISOString(),
          end: new Date(end).toISOString(),
          aggregation_by_metric: { [RATE_UP_METRIC]: "avg", [RATE_DOWN_METRIC]: "avg" },
          max_points: HOUR_MS / MINUTE_MS,
          fill_empty: false,
        },
        signal,
      ).catch((error: unknown) => {
        if (error instanceof MetricApiUnavailableError) {
          return null;
        }
        throw error;
      });
      if (!response) {
        const { samplesByUuid } = await loadRecordFallback(ids, end - HOUR_MS, end, signal, "full");
        const samples = Object.fromEntries(ids.map((id) => [id, samplesByUuid[id].reverse()]));
        return { samples, points: hourlyRates(samples, end), end };
      }
      const grouped = new Map<string, typeof response.series>();
      for (const item of response.series) {
        const group = grouped.get(item.entity_id) ?? [];
        group.push(item);
        grouped.set(item.entity_id, group);
      }
      const samples = Object.fromEntries(
        ids.map((id) => {
          const series = (grouped.get(id) ?? []).map((s) => ({
            metricKey: s.metric_key,
            client: id,
            points: s.points,
          }));
          return [id, buildTodayTrafficMetricSamples(series, id).reverse()];
        }),
      );
      return { samples, points: hourlyRates(samples, end), end };
    },
  });
}
