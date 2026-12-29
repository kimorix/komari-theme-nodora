export type OnlineStatus = "online" | "offline" | "unknown";

/** 节点在线状态的样式值；null / undefined 表示还没有实时数据。 */
export function onlineStatus(online: boolean | null | undefined): OnlineStatus {
  if (online == null) {
    return "unknown";
  }
  return online ? "online" : "offline";
}

export const ONLINE_STATUS_LABELS: Record<OnlineStatus, string> = {
  online: "在线",
  offline: "离线",
  unknown: "状态未知",
};
