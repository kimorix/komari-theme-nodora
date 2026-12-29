import * as React from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchWithTimeout } from "@/utils/abort";
import { useMinuteClock } from "@/hooks/useClock";
import {
  formatBusiestLocationAge,
  mergeBusiestLocationsWithMeta,
  parseBusiestPayload,
  resolveBusiestEndpoint,
  sameBusiestLocationEntryMap,
  sameBusiestLocationMap,
  type BusiestLocationCacheEntry,
  type BusiestLocationEntry,
  type BusiestPayload,
} from "@/features/nodes/model/busiest";

/**
 * 实时最忙的地点行:来自可选的地点汇总接口,需自行部署。
 *
 * Komari 不提供地点数据,所以地点不在面板内算,而是另起一个汇总服务(与面板同机部署,端口 29349):
 * 它汇总近 5 分钟按(城市,运营商)聚合的前两名,只返回拼好的标签(如 "杭州电信"),
 * 不返回任何客户端 IP。接口要带面板的登录 cookie,没登录返回 401。
 * 服务未部署或请求失败时查询抛错(不是静默返回空对象冒充"无数据"),
 * 调用方用 isError 区分"服务失败"与"确实无地点";失败时 React Query 保留上一轮数据,
 * 旧地点照常显示,但带上新鲜度(哪时的数据),过期缓存不再顶上。
 * 地点精度是近 5 分钟,不是秒级;新 IP 归属地解析要慢几轮,这类缺口由服务端如实返回空;
 * 某台机器查询失败则列在响应的 failed 里,与"查到了但无数据"分开。
 */

// 汇总服务与面板同机部署,端口固定 29349。
// 面板走 HTTPS 时走同源 /busiest(反代到汇总服务),否则直连 :29349,见 resolveBusiestEndpoint。
function busiestEndpoint(): string {
  return resolveBusiestEndpoint(window.location.protocol, window.location.hostname);
}

// 在途请求 5 秒超时:半开连接/慢服务不能无限挂住。
const BUSIEST_TIMEOUT_MS = 5_000;

interface BusiestLocationsResult {
  /** uuid → 地点标签(最多 2 个);未登录、弹窗关闭或无数据时为空对象。 */
  locations: Record<string, string[]>;
  /** 与 locations 一一对应的新鲜度：fresh=false 的是缓存顶上的旧数据，带 fetchedAt。 */
  entries: Record<string, BusiestLocationEntry>;
  /** 最近一次查询是否失败（失败与“无数据”不同：失败时旧地点仍显示，但标新鲜度）。 */
  isError: boolean;
  /** 服务端明确说这台查询失败的节点；整个服务请求不通时为空（没部署服务的面板不该一直挂着“失败”）。 */
  failed: ReadonlySet<string>;
  /** 旧数据的新鲜度文案，如“3 分钟前”；新数据返回 null。 */
  ageLabel: (uuid: string) => string | null;
}

const NO_FAILED: ReadonlySet<string> = new Set();

/** uuid → 地点标签(最多 2 个);未登录、弹窗关闭或无数据时返回空对象。 */
export function useBusiestLocations(
  enabled: boolean,
  uuids: ReadonlyArray<string>,
): BusiestLocationsResult {
  const key = [...uuids].sort().join(",");
  // 分钟时钟驱动重算:请求失败、占位数据一直不更新时,过期后最多晚一分钟下线
  // （新鲜度窗口 150 秒，见 utils/busiest.ts）。
  const now = useMinuteClock();
  // 按 uuid 缓存上次拿到的标签:节点掉出前 3 再回来时立刻显示,不用等请求。
  // 只留收到后 150 秒内的(见 mergeBusiestLocationsWithMeta):/busiest 响应没有每节点时间戳,
  // 超 150 秒未更新即视为过期、不再展示;弹窗开关不清空,
  // 同一页面会话里来回开关、节点进进出出都接着用。
  const cacheRef = React.useRef(new Map<string, BusiestLocationCacheEntry>());
  const prevRef = React.useRef<Record<string, string[]>>({});
  const prevEntriesRef = React.useRef<Record<string, BusiestLocationEntry>>({});
  // 请求序号：先后两轮乱序返回时，只有最新一轮能写缓存、能成为查询结果，
  // 旧响应丢弃，不让旧地点顶掉新地点。
  const seqRef = React.useRef(0);
  const { data, isError } = useQuery({
    queryKey: ["busiest-locations", key],
    queryFn: async ({ signal }): Promise<BusiestPayload> => {
      const requestSeq = (seqRef.current += 1);
      const params = new URLSearchParams();
      for (const uuid of uuids) {
        params.append("uuid", uuid);
      }
      // 超时接到 React Query 的 signal 上：组件卸载/RQ 取消同样取消在途请求，
      // 不再自建一个忽略 RQ signal 的 AbortController。
      const payload = await fetchWithTimeout(
        `${busiestEndpoint()}?${params}`,
        undefined,
        BUSIEST_TIMEOUT_MS,
        async (response): Promise<unknown> => {
          if (!response.ok) {
            throw new Error(`busiest service HTTP ${response.status}`);
          }
          return response.json();
        },
        signal,
      );
      const parsed = parseBusiestPayload(payload);
      if (!parsed) {
        throw new Error("busiest response invalid");
      }
      const fetchedAt = Date.now();
      // 旧轮次的响应乱序到达时丢弃：不写缓存；返回缓存快照（新一轮已写进来的
      // 就是新地点，还没写进来时与合并层的缓存兜底一致），不让旧地点顶掉新地点。
      // 这里不抛错：抛错会把查询置为 error，盖掉新一轮已成功的 data。
      if (requestSeq !== seqRef.current) {
        const snapshot: Record<string, string[]> = {};
        for (const uuid of uuids) {
          const cached = cacheRef.current.get(uuid);
          if (cached) {
            snapshot[uuid] = cached.labels;
          }
        }
        return { nodes: snapshot, failed: [] };
      }
      for (const [uuid, labels] of Object.entries(parsed.nodes)) {
        cacheRef.current.set(uuid, { labels, fetchedAt });
      }
      return parsed;
    },
    // 地点是 5 分钟精度，没必要秒级重查；弹窗打开期间每 60 秒刷新一次。
    // 刻意不按 30 秒轮询：服务端聚合窗口本身就是 5 分钟，30 秒重查也拿不到
    // 更新的数据，只会多发请求（本地缓存新鲜度窗口 150 秒，见 mergeBusiestLocationsWithMeta）。
    enabled: enabled && uuids.length > 0,
    staleTime: 60_000,
    refetchInterval: enabled && uuids.length > 0 ? 60_000 : false,
    // 对比:新榜单的请求回来之前先留着上一轮的地点,不闪空;新数据和旧数据
    // 一致时 React Query 的结构共享本来就不会换引用、不触发多余更新。
    placeholderData: keepPreviousData,
    retry: false,
  });
  // 新数据优先,没有新数据时用 150 秒内的缓存顶上;内容和上次一致就不换引用。
  // now 每分钟变一次,过期数据到点下线,不靠请求失败才发现。
  const merged = React.useMemo(() => {
    const entries = mergeBusiestLocationsWithMeta(data?.nodes ?? {}, cacheRef.current, uuids, now);
    const locations: Record<string, string[]> = {};
    for (const [uuid, entry] of Object.entries(entries)) {
      locations[uuid] = entry.labels;
    }
    if (
      sameBusiestLocationMap(locations, prevRef.current) &&
      sameBusiestLocationEntryMap(entries, prevEntriesRef.current)
    ) {
      return { locations: prevRef.current, entries: prevEntriesRef.current };
    }
    prevRef.current = locations;
    prevEntriesRef.current = entries;
    return { locations, entries };
  }, [data, uuids, now]);
  const failed = React.useMemo(
    () => (isError || !data?.failed.length ? NO_FAILED : new Set(data.failed)),
    [data, isError],
  );
  const ageLabel = React.useMemo(() => {
    return (uuid: string): string | null => {
      const entry = merged.entries[uuid];
      if (!entry || entry.fresh) {
        return null;
      }
      return formatBusiestLocationAge(entry.fetchedAt, now);
    };
  }, [merged.entries, now]);
  return { locations: merged.locations, entries: merged.entries, isError, failed, ageLabel };
}
