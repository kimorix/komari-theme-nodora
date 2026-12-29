import * as React from "react";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useHiddenNodeUuids, useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { summarizeOverviewNodes } from "@/features/nodes/model/homeOverview";
import type { HomeAlertNode } from "@/features/reminders/homeAlertsModel";
import type { RenewalReminderSource } from "@/features/reminders/renewalModel";
import { useFleetCumulative } from "@/features/traffic/hooks/useFleetCumulative";
import {
  resolveNodeCumulative,
  resolveOverviewCumulative,
} from "@/features/traffic/model/fleetCumulative";
import { resolvePeriodTraffic } from "@/features/traffic/model/trafficBaseline";
import { getTrafficResetDisplay } from "@/features/traffic/model/trafficReset";
import { useHomeNodeSummaries, useNodeOnlineSummaries } from "@/hooks/useNode";
import type { HomeOverview } from "./HomeOverviewCards";
import type { YesterdayTopNodeSource } from "./YesterdayTopNode";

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

  /**
   * 流量换算成当期用量（vnstat 累计 − 基线），提醒与卡片配额条同一口径。
   * 总览的“累计流量”不吃这里；卡片只收 uuid、自己算，不会重复减。
   */
  const visibleNodes = React.useMemo(
    () =>
      summaries
        .filter((node) => metaByUuid.has(node.uuid))
        .map((node) => {
          const { uuid } = node;
          const expiredAt = metaByUuid.get(uuid)?.expired_at;
          const reset = getTrafficResetDisplay(expiredAt, now, trafficResetDays[uuid]);
          const cumulative = resolveNodeCumulative(
            uuid,
            fleetCumulative,
            node.trafficUp,
            node.trafficDown,
          );
          const period = resolvePeriodTraffic(
            cumulative.up,
            cumulative.down,
            reset?.day ?? null,
            trafficBaselines[uuid],
            now,
          );
          return { ...node, trafficUp: period.up, trafficDown: period.down };
        }),
    [fleetCumulative, metaByUuid, now, summaries, trafficBaselines, trafficResetDays],
  );

  const renewalNodes = React.useMemo<RenewalReminderSource[]>(() => {
    const onlineByUuid = new Map(onlineSummaries.map((node) => [node.uuid, node.online]));
    return visibleMeta.map((node) => ({ ...node, online: onlineByUuid.get(node.uuid) ?? null }));
  }, [onlineSummaries, visibleMeta]);

  // 「名称」排序需要展示名（摘要无 name），从 meta 注入。
  const nameByUuid = React.useMemo(
    () => new Map(visibleMeta.map((node) => [node.uuid, node.name?.trim() || node.uuid])),
    [visibleMeta],
  );

  // “昨日用量最多”的名称与地区只依赖静态 meta，不随 2 秒实时流量跳动重算。
  const topNodeSources = React.useMemo<YesterdayTopNodeSource[]>(
    () =>
      visibleMeta.map((meta) => ({
        uuid: meta.uuid,
        name: meta.name || meta.uuid,
        region: String(meta.region || "").trim(),
      })),
    [visibleMeta],
  );

  // 提醒汇总（铃铛）：离线与流量取实时摘要，配额与名称取可见 meta。
  const alertNodes = React.useMemo<HomeAlertNode[]>(
    () =>
      visibleNodes.map((node) => {
        const meta = metaByUuid.get(node.uuid);
        return {
          uuid: node.uuid,
          name: nameByUuid.get(node.uuid) ?? node.uuid,
          online: node.online,
          trafficUp: node.trafficUp,
          trafficDown: node.trafficDown,
          trafficLimit: meta?.traffic_limit ?? 0,
          trafficLimitType: meta?.traffic_limit_type,
        };
      }),
    [metaByUuid, nameByUuid, visibleNodes],
  );

  const overview = React.useMemo<HomeOverview>(() => {
    // 全站真累计优先；回退时对原始计数器求和（summaries 是原始值，不是当期值）。
    const cumulative = resolveOverviewCumulative(
      fleetCumulative?.fleet ?? null,
      new Set(visibleNodes.map((node) => node.uuid)),
      summaries,
    );
    return {
      ...summarizeOverviewNodes(visibleNodes),
      trafficUp: cumulative.up,
      trafficDown: cumulative.down,
    };
  }, [fleetCumulative, summaries, visibleNodes]);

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
