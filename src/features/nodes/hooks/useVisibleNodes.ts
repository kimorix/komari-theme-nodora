import * as React from "react";
import { useAuth } from "@/hooks/useAuth";
import { useAllNodeMeta } from "@/hooks/useNode";
import { useShowHiddenNodes } from "./useShowHiddenNodes";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { collectMatchingNodeUuids } from "@/features/nodes/model/nodeIdentity";
import type { NodeInfo } from "@/types/komari";

let cachedMeta: NodeInfo[] | null = null;
let cachedHidden: string[] | null = null;
let cachedResult: Set<string> | null = null;

// 同帧内多个消费者(首页网格/overview 拉取/资产页/流量页)共享一次名称匹配解析。
function resolveHiddenNodeUuids(allMeta: NodeInfo[], hiddenNodes: string[]): Set<string> {
  if (cachedResult && cachedMeta === allMeta && cachedHidden === hiddenNodes) {
    return cachedResult;
  }
  cachedMeta = allMeta;
  cachedHidden = hiddenNodes;
  cachedResult = collectMatchingNodeUuids(allMeta, hiddenNodes);
  return cachedResult;
}

/** 主题级隐藏列表 → uuid 集合。名称匹配需要完整 meta。 */
export function useHiddenNodeUuids(): Set<string> {
  const allMeta = useAllNodeMeta();
  const themeSettings = useThemeSettings();
  const hiddenNodes = themeSettings.hiddenNodes;
  return React.useMemo(() => resolveHiddenNodeUuids(allMeta, hiddenNodes), [allMeta, hiddenNodes]);
}

/**
 * 全站统一的节点可见性口径:后台 hidden 仅登录管理员可见,主题级隐藏默认对所有人剔除,
 * auth 未就绪按访客处理(fail-closed)。操作区的"显示已隐藏节点"开关只对登录管理员
 * 临时放行主题级隐藏,访客即使会话里有这个值也看不到。
 */
export function useVisibleNodes(): NodeInfo[] {
  const allNodes = useAllNodeMeta();
  const { data: me } = useAuth();
  const hiddenUuids = useHiddenNodeUuids();
  const { showHidden } = useShowHiddenNodes();
  const loggedIn = me?.logged_in === true;
  return React.useMemo(
    () =>
      allNodes.filter(
        (node) =>
          (loggedIn || !node.hidden) &&
          ((showHidden && loggedIn) || !hiddenUuids.has(node.uuid)),
      ),
    [allNodes, hiddenUuids, loggedIn, showHidden],
  );
}
