import type { PingOverviewTaskLoadState } from "@/types/komari";

/** 列表“网络”列的状态：未绑定首页 Ping，或绑定后的加载状态。 */
export type ListPingState = PingOverviewTaskLoadState | "unconfigured";

export interface ListPingStatus {
  visibleText: string;
  title: string;
  ariaText: string;
}

export function resolveListPingState(
  loadState: PingOverviewTaskLoadState | undefined,
  hasRealHomepagePingBinding: boolean,
  pingIsAssigned: boolean,
): ListPingState {
  if (!hasRealHomepagePingBinding && !pingIsAssigned) {
    return "unconfigured";
  }
  return loadState ?? (pingIsAssigned ? "ready" : "pending");
}

const OFFLINE: ListPingStatus = { visibleText: "离线", title: "节点离线", ariaText: "节点离线" };

/** 有上次数值时附在后面的说明；就绪状态没有说明。 */
const STALE_NOTE: Partial<Record<ListPingState, string>> = {
  error: "首页 Ping 刷新失败，显示上次数据",
  pending: "首页 Ping 正在刷新，显示上次数据",
};

const EMPTY_STATUS: Record<ListPingState, ListPingStatus> = {
  unconfigured: {
    visibleText: "未配置",
    title: "未配置首页 Ping",
    ariaText: "未配置首页 Ping",
  },
  pending: {
    visibleText: "加载中",
    title: "正在加载首页 Ping",
    ariaText: "首页 Ping 加载中",
  },
  error: {
    visibleText: "加载失败",
    title: "首页 Ping 加载失败",
    ariaText: "首页 Ping 加载失败",
  },
  ready: { visibleText: "无样本", title: "暂无有效 Ping 样本", ariaText: "无样本" },
};

export function formatListPingStatus(
  latency: number | null,
  state: ListPingState,
  isOffline = false,
): ListPingStatus {
  // 节点离线时不再展示最后一次延迟，免得离线节点看着像在线。
  if (isOffline) {
    return OFFLINE;
  }
  if (latency == null) {
    return EMPTY_STATUS[state];
  }
  const rounded = Math.round(latency);
  const value = `${rounded} 毫秒`;
  const note = STALE_NOTE[state];
  return {
    visibleText: `${rounded}`,
    title: note ?? value,
    ariaText: note ? `${value}，${note}` : value,
  };
}
