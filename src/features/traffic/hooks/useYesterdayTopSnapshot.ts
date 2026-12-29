import { useQuery } from "@tanstack/react-query";
import { fetchYesterdaySnapshot } from "./useYesterdayTrafficStats";
import { type YesterdayTopSnapshot } from "@/features/traffic/model/yesterdayTopSnapshot";


const SNAPSHOT_STALE_MS = 15 * 60_000;
const SNAPSHOT_REFRESH_MS = 15 * 60_000;

/**
 * 昨日流量快照：服务端定时任务写在主题根目录的 yesterday-top.json，
 * 与面板同源、无需跨域。快照按日期匹配使用，取不到或格式不对时
 * 返回失败，调用方回退现算昨日流量。
 */
export function useYesterdayTopSnapshot() {
  return useQuery<YesterdayTopSnapshot>({
    queryKey: ["yesterday-top-snapshot"],
    // 与昨日流量统计共用同一份快照拉取（fetchYesterdaySnapshot：5 秒超时、
    // 取不到/格式不对返回 null），不再自己独立 fetch。
    // 这里取不到即抛错：调用方回退现算昨日流量，查询语义与之前一致。
    queryFn: async ({ signal }) => {
      const snapshot = await fetchYesterdaySnapshot(signal);
      if (!snapshot) {
        throw new Error("yesterday snapshot invalid");
      }
      return snapshot;
    },
    staleTime: SNAPSHOT_STALE_MS,
    refetchInterval: SNAPSHOT_REFRESH_MS,
    retry: 1,
  });
}
