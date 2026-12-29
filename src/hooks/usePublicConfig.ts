import { queryOptions, useQuery } from "@tanstack/react-query";
import { getPublic } from "@/services/api";
import type { PublicConfig } from "@/types/komari";

// 公共配置查询键：usePublicConfig 与 useHomeFilterOrder/useMetricColors 共用同一键，
// 乐观更新与失效必须命中同一查询。
export const PUBLIC_CONFIG_QUERY_KEY = ["public"] as const;

/** 站点配置查询；main.tsx 在挂载前用同一份配置提前发起。 */
export const publicConfigQueryOptions = queryOptions<PublicConfig>({
  queryKey: PUBLIC_CONFIG_QUERY_KEY,
  queryFn: ({ signal }) => getPublic({ signal }),
  staleTime: 60_000,
});

export function usePublicConfig() {
  return useQuery(publicConfigQueryOptions);
}
