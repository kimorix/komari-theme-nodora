import {
  parseYesterdayTopSnapshot,
  type YesterdayTopSnapshot,
} from "@/features/traffic/model/yesterdayTopSnapshot";
import { fetchWithTimeout, waitForSharedRequest } from "@/utils/abort";

const SNAPSHOT_URL = "/yesterday-top.json";
// 与 useBusiestLocations 同口径的 5 秒超时：挂起时超时 reject，fetchYesterdaySnapshot
// 的 catch 接住后返回 null，调用方回退 live，不再无限 pending。
const SNAPSHOT_TIMEOUT_MS = 5_000;
// 快照文件一天只写两次（23:55/00:10），短时间内重复拉取纯属浪费：同一 URL
// 同时只发一次（多个调用方共享同一份在途请求），成功结果缓存 60 秒。
// 失败/取不到不缓存（下次调用可重试）；这与调用方共用 queryKey 是不同层面的去重，
// 共用 queryKey 的各处调用也会因此受益。
const SNAPSHOT_CACHE_TTL_MS = 60_000;
let snapshotCache: { snapshot: YesterdayTopSnapshot; fetchedAt: number } | null = null;
let snapshotInflight: Promise<YesterdayTopSnapshot | null> | null = null;

/** 测试用：清掉快照的进程内缓存与在途请求（生产代码不调用）。 */
export function resetYesterdaySnapshotCache(): void {
  snapshotCache = null;
  snapshotInflight = null;
}

async function readSnapshot(response: Response): Promise<YesterdayTopSnapshot | null> {
  return response.ok ? parseYesterdayTopSnapshot(await response.json()) : null;
}

// 共享请求只用自己的 5 秒超时：绑定首个调用方的 signal 时，它一卸载其他调用方会拿到 null，
// 误回落到不完整的 live 数据并缓存下来。
function requestYesterdaySnapshot(): Promise<YesterdayTopSnapshot | null> {
  snapshotInflight ??= fetchWithTimeout(SNAPSHOT_URL, undefined, SNAPSHOT_TIMEOUT_MS, readSnapshot)
    .then((snapshot) => {
      if (snapshot) {
        snapshotCache = { snapshot, fetchedAt: Date.now() };
      }
      return snapshot;
    })
    .catch(() => null)
    .finally(() => {
      snapshotInflight = null;
    });
  return snapshotInflight;
}

/**
 * 拉昨日的快照文件：取不到、HTTP 失败、格式不对都返回 null，调用方回落 live。
 * 导出供昨日最多轮播 hook（useYesterdayTopSnapshot）共用同一份拉取逻辑，
 * 不再各自独立 fetch；在途去重 + 60 秒成功缓存包在它外面。
 */
export async function fetchYesterdaySnapshot(signal: AbortSignal): Promise<YesterdayTopSnapshot | null> {
  if (snapshotCache && Date.now() - snapshotCache.fetchedAt < SNAPSHOT_CACHE_TTL_MS) {
    return snapshotCache.snapshot;
  }
  return waitForSharedRequest(requestYesterdaySnapshot(), signal);
}
