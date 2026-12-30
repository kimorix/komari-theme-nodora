import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchWithTimeout } from "@/utils/abort";
import {
  parseFleetCumulative,
  type FleetCumulativeData,
} from "@/features/traffic/model/fleetCumulative";

/**
 * vnstat 真累计汇总：SG 每 5 分钟生成，Caddy 挂到面板域名同源提供。
 *
 * 与 /busiest 同一思路（同源相对地址 + React Query 去重）：各处
 * useNodeCardModel、总览、详情页都调这个 hook，同一查询键只发一次请求。
 * 汇总每 5 分钟才更新一次，没必要更频繁地轮询；失败不重试（retry: false），
 * 旧数据由 placeholderData 顶上，调用方用 isError 区分“服务失败”与“无数据”，
 * 失败时按 uuid 回退到 agent 计数器。
 */

// 与面板同源（Caddy 在面板域名下反代 /fleet-traffic-total.json）。
const FLEET_CUMULATIVE_URL = "/fleet-traffic-total.json";
// 在途请求 5 秒超时：半开连接/慢服务不能无限挂住。
const FLEET_CUMULATIVE_TIMEOUT_MS = 5_000;
// 汇总每 5 分钟生成一次，与之同频刷新。
const FLEET_CUMULATIVE_INTERVAL_MS = 5 * 60_000;

export function useFleetCumulative(): {
  /** 解析后的汇总；加载中或失败时为 undefined，调用方回退到 agent 计数器。 */
  data: FleetCumulativeData | undefined;
  /** 最近一次查询是否失败（失败与“无数据”不同：失败时旧数据仍可用）。 */
  isError: boolean;
} {
  const { data, isError } = useQuery({
    queryKey: ["fleet-cumulative"],
    queryFn: async ({ signal }): Promise<FleetCumulativeData> => {
      const payload = await fetchWithTimeout(
        FLEET_CUMULATIVE_URL,
        undefined,
        FLEET_CUMULATIVE_TIMEOUT_MS,
        async (response): Promise<unknown> => {
          if (!response.ok) {
            throw new Error(`fleet cumulative HTTP ${response.status}`);
          }
          return response.json();
        },
        signal,
      );
      const parsed = parseFleetCumulative(payload);
      if (!parsed) {
        throw new Error("fleet cumulative response invalid");
      }
      return parsed;
    },
    staleTime: FLEET_CUMULATIVE_INTERVAL_MS,
    refetchInterval: FLEET_CUMULATIVE_INTERVAL_MS,
    placeholderData: keepPreviousData,
    retry: false,
  });
  return { data, isError };
}
