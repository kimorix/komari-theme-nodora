import * as React from "react";
import { useHomeNodeSummaries } from "@/hooks/useNode";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { getDisplayRegionCode } from "@/utils/geo";

export interface SwitchableNode {
  uuid: string;
  name: string;
  group: string;
  region: string;
  online: boolean | null;
}

/** 详情页可切换的节点：与首页同一可见性口径（后台隐藏 / 主题隐藏 / 管理员临时显示）。 */
export function useSwitchableNodes(): SwitchableNode[] {
  const visibleMeta = useVisibleNodes();
  const summaries = useHomeNodeSummaries();

  const onlineByUuid = React.useMemo(
    () => new Map(summaries.map((node) => [node.uuid, node.online] as const)),
    [summaries],
  );

  return React.useMemo(
    () =>
      visibleMeta.map((node) => ({
        uuid: node.uuid,
        name: node.name?.trim() || node.uuid,
        group: node.group?.trim() ?? "",
        region: node.region?.trim() ?? "",
        online: onlineByUuid.get(node.uuid) ?? null,
      })),
    [onlineByUuid, visibleMeta],
  );
}

interface SiblingFilter {
  group: string | null;
  region: string | null;
}

function matchesFilter(node: SwitchableNode, filter: SiblingFilter) {
  if (filter.group && node.group !== filter.group) {
    return false;
  }
  // 与首页筛选同口径：地区按展示代码（JP / US / UN）比较。
  if (filter.region && getDisplayRegionCode(node.region) !== filter.region.toUpperCase()) {
    return false;
  }
  return true;
}

/**
 * 上一台 / 下一台。带首页筛选时在筛选结果里循环；当前节点不在筛选结果里（筛选参数
 * 口径对不上）就退回全部可见节点，保证切换总是可用。
 */
export function resolveSiblings(
  nodes: SwitchableNode[],
  currentUuid: string,
  filter: SiblingFilter | null,
) {
  let list = nodes;
  if (filter && (filter.group || filter.region)) {
    const filtered = nodes.filter((node) => matchesFilter(node, filter));
    if (filtered.some((node) => node.uuid === currentUuid)) {
      list = filtered;
    }
  }
  const index = list.findIndex((node) => node.uuid === currentUuid);
  if (index < 0 || list.length <= 1) {
    return { list, index, prev: null, next: null };
  }
  return {
    list,
    index,
    prev: list[(index - 1 + list.length) % list.length],
    next: list[(index + 1) % list.length],
  };
}
