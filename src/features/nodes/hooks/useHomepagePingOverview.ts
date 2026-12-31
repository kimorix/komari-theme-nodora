import * as React from "react";
import { useShowHiddenNodes } from "./useShowHiddenNodes";
import { useHiddenNodeUuids } from "./useVisibleNodes";
import {
  EMPTY_NODE_MULTI_TASK_IDS,
  EMPTY_TASK_IDS,
  resolvePingAssignmentKey,
} from "@/features/ping/pingOverview";
import { startPingOverview } from "@/features/ping/pingOverviewStore";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useAuth } from "@/hooks/useAuth";
import { useVisibleNodeUuids } from "@/hooks/useNode";
import { prewarmPingOverviewDependencies } from "@/services/api";

/** 采样只取决于可见节点和线路绑定。切换视图或风格不会中断巡检。 */
export function useHomepagePingOverview(onlyUuid?: string) {
  const { data: me } = useAuth();
  const visibleUuids = useVisibleNodeUuids(me?.logged_in === true);
  const themeSettings = useThemeSettings();

  // 与首页使用相同的隐藏规则，只订阅节点集合变化。
  const hiddenUuids = useHiddenNodeUuids();
  const { showHidden } = useShowHiddenNodes();
  const showHiddenNodes = showHidden && me?.logged_in === true;
  const eligibleUuids = React.useMemo(
    () =>
      hiddenUuids.size > 0 && !showHiddenNodes
        ? visibleUuids.filter((uuid) => !hiddenUuids.has(uuid))
        : visibleUuids,
    [visibleUuids, hiddenUuids, showHiddenNodes],
  );
  // 从详情直达时也要启动采样，只请求当前节点的已绑定线路。
  const effectiveUuids = React.useMemo(
    () => onlyUuid ? eligibleUuids.filter((id) => id === onlyUuid) : eligibleUuids,
    [eligibleUuids, onlyUuid],
  );
  const requestedBindings = themeSettings.homepagePingBindings;
  const requestedMultiTaskIds = themeSettings.enableHomepageMultiPing
    ? themeSettings.homepageMultiPingTaskIds
    : EMPTY_TASK_IDS;
  const requestedNodeMultiTaskIds = themeSettings.enableHomepageMultiPing
    ? themeSettings.homepageMultiPingNodeTaskIds
    : EMPTY_NODE_MULTI_TASK_IDS;
  const hasRequestedVisiblePing =
    resolvePingAssignmentKey(
      effectiveUuids,
      requestedBindings,
      requestedMultiTaskIds,
      requestedNodeMultiTaskIds,
    ).length > 0;

  React.useLayoutEffect(() => {
    if (!themeSettings.isReady) {
      return;
    }
    // 空首页或全部节点被隐藏时不应触发 capability probe / 公开任务列表请求。
    if (hasRequestedVisiblePing) {
      prewarmPingOverviewDependencies();
    }
    return startPingOverview({
      visibleUuids: effectiveUuids,
      bindings: requestedBindings,
      multiTaskIds: requestedMultiTaskIds,
      nodeMultiTaskIds: requestedNodeMultiTaskIds,
    });
  }, [
    effectiveUuids,
    requestedBindings,
    requestedMultiTaskIds,
    requestedNodeMultiTaskIds,
    hasRequestedVisiblePing,
    themeSettings.isReady,
  ]);
}
