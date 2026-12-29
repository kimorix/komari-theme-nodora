import { queryOptions, useQuery } from "@tanstack/react-query";
import { getMe } from "@/services/api";

/** 登录态查询；main.tsx 在挂载前用同一份配置提前发起，配置不一致会多发一次。 */
export const authQueryOptions = queryOptions({
  queryKey: ["me"],
  queryFn: ({ signal }) => getMe({ signal }),
  staleTime: 30_000,
});

export function useAuth() {
  return useQuery({
    ...authQueryOptions,
    // 后台在新标签页登录后，返回时必须立即校验。
    refetchOnWindowFocus: "always",
  });
}
