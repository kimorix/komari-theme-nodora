import { useEffect } from "react";
import {
  profileCacheKey,
  profileFailureCacheKey,
  removeSegmentCache,
} from "./ipProfileCache";

/** 顶栏“重新查询”要联动 C 段网格重新扫描：画像 hook 与网格 hook 不共享组件状态，
 * 用窗口事件把刷新请求递给网格（带 ip，只有同段的网格响应）。 */
export const SEGMENT_GRID_REFRESH_EVENT = "komaritheme:segment-grid-refresh";
export function requestSegmentGridRefresh(ip: string) {
  window.dispatchEvent(new CustomEvent(SEGMENT_GRID_REFRESH_EVENT, { detail: { ip } }));
}

/**
 * 顶栏刷新清掉的缓存：画像缓存 + 段摘要缓存（前缀段缓存键带 ASN 后缀，各 ASN 的键一起清）。
 * 网格缓存不在这里删——删缓存必须伴随一次新的扫描；网格没挂载时没有扫描可伴随，
 * 缓存原样保留；网格挂载时由刷新事件触发重扫，重扫不先删缓存，旧缓存保留到新扫描成功写回。
 */
export function clearCachesForSegmentRefresh(ip: string) {
  try {
    window.localStorage.removeItem(profileCacheKey(ip));
    // 失败标记也清掉：否则 refresh 后失败标记仍在，queryFn 直接返回旧的全失败画像、不重查。
    window.localStorage.removeItem(profileFailureCacheKey(ip));
  } catch {
    // 存储不可用：没有缓存可清
  }
  removeSegmentCache(ip);
}

/** 订阅同一 IP 的刷新请求；enabled 为 false 时不响应。 */
export function useSegmentGridRefresh(ip: string, enabled: boolean, onRefresh: () => void) {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const handleRefresh = (event: Event) => {
      if ((event as CustomEvent<{ ip?: string }>).detail?.ip === ip) {
        onRefresh();
      }
    };
    window.addEventListener(SEGMENT_GRID_REFRESH_EVENT, handleRefresh);
    return () => window.removeEventListener(SEGMENT_GRID_REFRESH_EVENT, handleRefresh);
  }, [ip, enabled, onRefresh]);
}
