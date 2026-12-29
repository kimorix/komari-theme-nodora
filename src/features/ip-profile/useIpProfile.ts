import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { fetchIpProfile, fetchSegmentProfile } from "./ipProfileApi";
import {
  IP_PROFILE_FAILURE_TTL_MS,
  IP_PROFILE_PARTIAL_TTL_MS,
  IP_PROFILE_TTL_MS,
  isCompleteIpProfile,
  profileCacheKey,
  profileFailureCacheKey,
  readFailureCached,
  readCached, readIpProfileThirdPartyEnabled, restoreProfileFromCache,
  sanitizeProfileForCache,
  sanitizeSegmentForCache,
  writeCached,
  writeIpProfileThirdPartyEnabled
} from "./ipProfileCache";
import { segmentCacheKey, type SegmentProfile } from "./ipProfileSegment";
import { type IpProfile } from "./ipProfileModel";
import { clearCachesForSegmentRefresh, requestSegmentGridRefresh } from "./segmentRefresh";

/** 第三方查询开关被别的标签页/抽屉改动时同步。 */
export const IP_PROFILE_CONSENT_EVENT = "komaritheme:ip-profile-consent-changed";

/** 画像抽屉里的第三方查询开关：默认开，状态存 localStorage（键见 utils/ipProfile 的 IP_PROFILE_THIRD_PARTY_KEY）。 */
export function useIpProfileThirdPartyEnabled() {
  const [enabled, setEnabledState] = useState(readIpProfileThirdPartyEnabled);
  useEffect(() => {
    const sync = () => setEnabledState(readIpProfileThirdPartyEnabled());
    window.addEventListener("storage", sync);
    window.addEventListener(IP_PROFILE_CONSENT_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(IP_PROFILE_CONSENT_EVENT, sync);
    };
  }, []);
  const setEnabled = useCallback((next: boolean) => {
    writeIpProfileThirdPartyEnabled(next);
    setEnabledState(next);
    window.dispatchEvent(new Event(IP_PROFILE_CONSENT_EVENT));
  }, []);
  return { enabled, setEnabled };
}

/** 开关关着、又没有本机缓存时的查询错误；界面据此显示“已关闭”而不是“加载失败”。 */
const THIRD_PARTY_DISABLED = "ip-profile-third-party-disabled";

export function isThirdPartyDisabledError(error: unknown): boolean {
  return error instanceof Error && error.message === THIRD_PARTY_DISABLED;
}

// 画像/网段两路查询共用同一缓存策略：与本机缓存同 TTL、1 小时回收、不重试、不随窗口聚焦重查。
const IP_PROFILE_QUERY_OPTIONS = {
  staleTime: IP_PROFILE_TTL_MS,
  gcTime: 60 * 60_000,
  retry: false,
  refetchOnWindowFocus: false,
} as const;

/** 打开画像时才查询；本机缓存：完整画像 24 小时，部分成功只缓存 1 小时
 * （缺失的源 1 小时后重查，不把残缺画像冻结一天），命中缓存不发任何请求。
 * staleTime 取短的 1 小时：过期后重查先读 localStorage，完整画像仍命中缓存不发请求。
 * 组合顺序：缓存命中 → restore → 失败标记读 → 开关门控 → fetch →
 * 写缓存用 sanitize + ttlMs → 全失败写失败标记（sanitize 后写，读出须 restore）。 */
export function useIpProfile(ip: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["ip-profile", ip],
    queryFn: async ({ signal }) => {
      const cached = readCached<IpProfile>(profileCacheKey(ip));
      // 本机缓存是本地已有数据，开关关掉也能显示；只有没缓存又要现查时才受开关门控。
      if (cached) {
        return restoreProfileFromCache(cached, ip);
      }
      // 全源失败的 5 分钟标记还在：直接返回上次的全失败画像，不再重发多源请求。
      // 会话内 React Query 自身的 staleTime/gcTime 本来就会复用，标记主要挡
      // 刷新页面后的重复拉取；5 分钟一过标记失效，下次打开重新尝试。
      const failed = readFailureCached<IpProfile>(profileFailureCacheKey(ip));
      if (failed) {
        return restoreProfileFromCache(failed, ip);
      }
      if (!readIpProfileThirdPartyEnabled()) {
        throw new Error(THIRD_PARTY_DISABLED);
      }
      const profile = await fetchIpProfile(ip, signal);
      // 任一源成功才写画像缓存（完整 24 小时、部分 1 小时），写入前把 ip 换成哈希；
      // 全部源都失败时记 5 分钟失败标记（同样 sanitize 后写，不存明文 IP）。
      if (profile.sources.some((source) => source.ok)) {
        writeCached(
          profileCacheKey(ip),
          sanitizeProfileForCache(profile),
          Date.now(),
          undefined,
          isCompleteIpProfile(profile) ? IP_PROFILE_TTL_MS : IP_PROFILE_PARTIAL_TTL_MS,
        );
      } else {
        writeCached(
          profileFailureCacheKey(ip),
          sanitizeProfileForCache(profile),
          Date.now(),
          undefined,
          IP_PROFILE_FAILURE_TTL_MS,
        );
      }
      return profile;
    },
    enabled: enabled && Boolean(ip),
    ...IP_PROFILE_QUERY_OPTIONS,
    staleTime: IP_PROFILE_PARTIAL_TTL_MS,
  });

  const refresh = useCallback(() => {
    // 只清画像与段摘要键，网格缓存保留：顶栏刷新先删网格缓存的话，之后用户关闭/失败，
    // 旧缓存已丢，网格什么都显示不了。
    // 网格没挂载时缓存原样保留；挂载时由刷新事件触发重扫，重扫不先删缓存。
    clearCachesForSegmentRefresh(ip);
    // 发刷新事件，让已挂载的网格自己重扫（重扫不先删缓存，旧缓存保留到新扫描成功写回）。
    queryClient.removeQueries({ queryKey: ["ip-segment", ip] });
    void queryClient.refetchQueries({ queryKey: ["ip-profile", ip], exact: true });
    requestSegmentGridRefresh(ip);
    // 前缀段也显式重查：useIpSegment 的 key 是 ["ip-segment", ip, asn]（带 asn 第三段），
    // 这里不用 exact 才能按前缀匹配到它；只靠 removeQueries 的隐式重查不写在代码里等于没保证。
    void queryClient.refetchQueries({ queryKey: ["ip-segment", ip] });
  }, [ip, queryClient]);

  return { ...query, refresh };
}

/** 前缀段摘要（ASN 宣告数）只在用户打开 C 段时才查。 */
export function useIpSegment(ip: string, asn: number | null, enabled: boolean) {
  return useQuery({
    queryKey: ["ip-segment", ip, asn],
    queryFn: async ({ signal }) => {
      const cached = readCached<SegmentProfile>(segmentCacheKey(ip, asn));
      if (cached) {
        return cached;
      }
      if (!readIpProfileThirdPartyEnabled()) {
        throw new Error(THIRD_PARTY_DISABLED);
      }
      const segment = await fetchSegmentProfile(ip, asn, signal);
      if (segment.samples.some((sample) => sample.ok) || segment.asnPrefixes) {
        writeCached(segmentCacheKey(ip, asn), sanitizeSegmentForCache(segment));
      }
      return segment;
    },
    enabled: enabled && Boolean(ip),
    ...IP_PROFILE_QUERY_OPTIONS,
  });
}
