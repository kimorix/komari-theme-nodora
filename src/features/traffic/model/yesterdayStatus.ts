/** 昨日全天流量的加载状态；ready 之外都用文字代替数值。 */
export type YesterdayStatus = "ready" | "pending" | "error" | "empty";

export const YESTERDAY_STATUS_TEXT: Record<Exclude<YesterdayStatus, "ready">, string> = {
  pending: "加载中…",
  error: "读取失败",
  empty: "暂无数据",
};
