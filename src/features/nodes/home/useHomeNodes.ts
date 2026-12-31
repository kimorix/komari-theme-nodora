import * as React from "react";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useHiddenNodeUuids, useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { summarizeOverviewNodes } from "@/features/nodes/model/homeOverview";
import type { HomeAlertNode } from "@/features/reminders/homeAlertsModel";
import type { RenewalReminderSource } from "@/features/reminders/renewalModel";
import { useFleetCumulative } from "@/features/traffic/hooks/useFleetCumulative";
import { resolveOverviewCumulative } from "@/features/traffic/model/fleetCumulative";
import { resolveNodeTraffic } from "@/features/traffic/model/nodeTraffic";
import { useHomeNodeSummaries, useNodeOnlineSummaries } from "@/hooks/useNode";
import type { HomeOverview } from "./HomeOverviewCards";
import type { TopNodeSource } from "./useTopTraffic";

/**
 * 首页用到的节点数据。摘要不含名称，统一按完整 meta 得出的可见节点来过滤，
 * 卡片、总览、提醒、资产同一口径。
 */
export function useHomeNodes(now: number) {
  const { trafficBaselines, trafficResetDays } = useThemeSettings();
  const summaries = useHomeNodeSummaries();
  const onlineSummaries = useNodeOnlineSummaries();
  const visibleMeta = useVisibleNodes();
  const hiddenUuids = useHiddenNodeUuids();
  // vnstat 真累计汇总（同源 /fleet-traffic-total.json，5 分钟一刷）；
  // 读不到时回退到可见节点的 agent 计数器原始值之和。
  const { data: fleetCumulative } = useFleetCumulative();

  const metaByUuid = React.useMemo(
    () => new Map(visibleMeta.map((meta) => [meta.uuid, meta] as const)),
    [visibleMeta],
  );
  const trafficUuids = React.useMemo(() => visibleMeta.map((node) => node.uuid), [visibleMeta]);

  // 总览、排序与提醒共用可见范围。搜索和分组只在这之后过滤列表。
  const visibleNodes = React.useMemo(() => {
    const settings = { trafficBaselines, trafficResetDays };
    return summaries.flatMap((node) => {
      const meta = metaByUuid.get(node.uuid);
      if (!meta) {
        return [];
      }
      const { cumulative, quota } = resolveNodeTraffic(meta, node, fleetCumulative, settings, now);
      return [{ ...node, cumulative, quota }];
    });
  }, [fleetCumulative, metaByUuid, now, summaries, trafficBaselines, trafficResetDays]);

  const renewalNodes = React.useMemo<RenewalReminderSource[]>(() => {
    const onlineByUuid = new Map(onlineSummaries.map((node) => [node.uuid, node.online]));
    return visibleMeta.map((node) => ({ ...node, online: onlineByUuid.get(node.uuid) ?? null }));
  }, [onlineSummaries, visibleMeta]);

  // 「名称」排序需要展示名（摘要无 name），从 meta 注入。
  const nameByUuid = React.useMemo(
    () => new Map(visibleMeta.map((node) => [node.uuid, node.name?.trim() || node.uuid])),
    [visibleMeta],
  );

  // 用量排行的名称与地区只依赖静态 meta，不随 2 秒实时流量跳动重算。
  const topNodeSources = React.useMemo<TopNodeSource[]>(
    () =>
      visibleMeta.map((meta) => ({
        uuid: meta.uuid,
        name: meta.name || meta.uuid,
        region: String(meta.region || "").trim(),
      })),
    [visibleMeta],
  );

  const alertNodes = React.useMemo<HomeAlertNode[]>(
    () =>
      visibleNodes.map(({ uuid, online, quota }) => ({
        uuid,
        name: nameByUuid.get(uuid) ?? uuid,
        online,
        quota,
      })),
    [nameByUuid, visibleNodes],
  );

  const overview = React.useMemo<HomeOverview>(() => {
    const cumulative = resolveOverviewCumulative(visibleNodes);
    return {
      ...summarizeOverviewNodes(visibleNodes),
      trafficUp: cumulative.up,
      trafficDown: cumulative.down,
    };
  }, [visibleNodes]);

  return {
    visibleMeta,
    hiddenUuids,
    visibleNodes,
    trafficUuids,
    nameByUuid,
    renewalNodes,
    topNodeSources,
    alertNodes,
    overview,
  };
}

export type HomeNodes = ReturnType<typeof useHomeNodes>;
