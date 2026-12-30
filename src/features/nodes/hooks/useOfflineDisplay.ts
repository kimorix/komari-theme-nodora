import * as React from "react";
import { useMinuteClock } from "@/hooks/useClock";
import {
  buildOfflineDisplay,
  resolveLastSeenAt,
  type OfflineDisplay,
} from "@/features/nodes/model/offlineStatus";

/**
 * 离线时长徽标的数据:只有离线节点订阅分钟时钟,在线卡不因此重渲染。
 * lastSeenAt 来自 store 里的 metrics.updatedAt(Komari getNodesLatestStatus 的 time 字段,
 * 节点离线后服务端仍保留最后一次上报);面板重启后拿不到时退化为只显示“离线”。
 */
export function useOfflineDisplay(
  isOffline: boolean,
  updatedAt: number | null | undefined,
): OfflineDisplay | null {
  const lastSeenAt = resolveLastSeenAt(updatedAt);
  const now = useMinuteClock(isOffline && lastSeenAt != null);
  return React.useMemo(() => {
    if (!isOffline) {
      return null;
    }
    // 分钟时钟的快照可能略早于真实时间;取二者较大值,避免刚离线时出现负时长。
    return buildOfflineDisplay(lastSeenAt, Math.max(now, lastSeenAt ?? 0));
  }, [isOffline, lastSeenAt, now]);
}
