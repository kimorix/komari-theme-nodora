export interface OverviewNodeInput {
  /** true 在线、false 离线、null 尚未拿到状态。 */
  online: boolean | null;
  netUp: number;
  netDown: number;
}

export interface OverviewNodeSummary {
  totalNodes: number;
  onlineNodes: number;
  offlineNodes: number;
  netUp: number;
  netDown: number;
}

/**
 * 总览的在线数与实时带宽。离线节点保留着掉线前最后一次速率（卡片要用），
 * 不能算进“实时带宽”，否则机器掉线后总带宽仍虚高。
 */
export function summarizeOverviewNodes(nodes: readonly OverviewNodeInput[]): OverviewNodeSummary {
  const summary: OverviewNodeSummary = {
    totalNodes: nodes.length,
    onlineNodes: 0,
    offlineNodes: 0,
    netUp: 0,
    netDown: 0,
  };
  for (const node of nodes) {
    if (node.online === false) {
      summary.offlineNodes += 1;
      continue;
    }
    if (node.online === true) {
      summary.onlineNodes += 1;
    }
    summary.netUp += node.netUp;
    summary.netDown += node.netDown;
  }
  return summary;
}
