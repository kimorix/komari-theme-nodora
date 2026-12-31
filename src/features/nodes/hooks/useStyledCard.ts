import { useNodeCardModel } from "@/features/nodes/hooks/useNodeCardModel";
import { useOfflineDisplay } from "@/features/nodes/hooks/useOfflineDisplay";
import { useUptimeSummary } from "@/features/nodes/hooks/useUptimeSummary";
import { useInViewOnce } from "@/hooks/useInViewOnce";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { resolveLastSeenAt } from "@/features/nodes/model/offlineStatus";

export type StyledCardModel = ReturnType<typeof useNodeCardModel>;

/** 卡片、列表与节点详情的公共数据：模型、离线文案、24h 可用率（进视口才请求）。 */
export function useStyledCard(uuid: string, { includeMultiPing = true } = {}) {
  const themeSettings = useThemeSettings();
  const model = useNodeCardModel(uuid, { includeMultiPing });
  const showUptimeBadge = themeSettings.isReady && themeSettings.showUptimeBadge;
  const [cardRef, inView] = useInViewOnce<HTMLElement>(showUptimeBadge);
  const nodeOffline = model.node?.online === false;
  const offline = useOfflineDisplay(nodeOffline, model.node?.updatedAt);
  const uptime = useUptimeSummary(
    uuid,
    showUptimeBadge && inView,
    nodeOffline ? resolveLastSeenAt(model.node?.updatedAt) : null,
  );
  return {
    themeSettings,
    model,
    offline,
    uptime: showUptimeBadge ? uptime : null,
    cardRef,
    showConnections: themeSettings.isReady && themeSettings.showConnections,
  };
}
