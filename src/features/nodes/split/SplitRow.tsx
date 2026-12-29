import * as React from "react";
import type { ComponentType } from "react";
import { clsx } from "clsx";
import { useNodeCardModel } from "@/features/nodes/hooks/useNodeCardModel";
import { useOfflineDisplay } from "@/features/nodes/hooks/useOfflineDisplay";
import { useUptimeSummary } from "@/features/nodes/hooks/useUptimeSummary";
import type { CardStyle } from "@/features/nodes/model/cardStyle";
import { resolveLastSeenAt } from "@/features/nodes/model/offlineStatus";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useInViewOnce } from "@/hooks/useInViewOnce";
import type { SplitRowBodyProps } from "./SplitRowBody";
import { SplitRowClassicBody } from "./SplitRowClassicBody";
import { SplitRowCleanBody, SplitRowDataBody } from "./splitViews";

const ROW_BODY: Record<CardStyle, ComponentType<SplitRowBodyProps>> = {
  classic: SplitRowClassicBody,
  clean: SplitRowCleanBody,
  data: SplitRowDataBody,
};

interface SplitRowProps {
  id?: string;
  uuid: string;
  selected: boolean;
  dimmed: boolean;
  cardStyle: CardStyle;
  onPick: (uuid: string) => void;
}

/** 行内容：节点实时数据 + 离线说明 + 进入视口后才查的 24h 可用率；节点未就绪时为 null。 */
function useSplitRowContent(uuid: string) {
  const model = useNodeCardModel(uuid);
  const themeSettings = useThemeSettings();
  const showUptime = themeSettings.isReady && themeSettings.showUptimeBadge;
  const [rowRef, inView] = useInViewOnce<HTMLDivElement>(showUptime);
  const { node } = model;
  const isOffline = node?.online === false;
  const offline = useOfflineDisplay(isOffline, node?.updatedAt);
  const uptime = useUptimeSummary(
    uuid,
    showUptime && inView,
    isOffline ? resolveLastSeenAt(node?.updatedAt) : null,
  );
  const content: SplitRowBodyProps | null = model.node
    ? {
        node: model.node,
        subtitle: model.subtitle || model.node.os || "",
        offline: isOffline,
        offlineBadge: offline?.compactBadge ?? null,
        lastSeenLabel: offline?.lastSeenLabel ?? null,
        uptimePct: uptime ? uptime.uptimePct : null,
      }
    : null;
  return { rowRef, content, isOffline };
}

/**
 * 列表一行的外壳（listbox 选项）；格子内容由各风格的行主体负责。
 * 行是“选择”，不是链接：节点详情入口统一在右侧摘要的节点名和“完整详情 →”（DESIGN.md §4.4）。
 */
export const SplitRow = React.memo(function SplitRow({
  id,
  uuid,
  selected,
  dimmed,
  cardStyle,
  onPick,
}: SplitRowProps) {
  const { rowRef, content, isOffline } = useSplitRowContent(uuid);
  const Body = ROW_BODY[cardStyle];
  const loading = <span className="node-split-row-loading" aria-busy />;
  const body = content ? (
    <React.Suspense fallback={loading}>
      <Body {...content} />
    </React.Suspense>
  ) : (
    loading
  );
  const className = clsx(
    "node-split-row",
    cardStyle !== "classic" && `nsr-${cardStyle}`,
    selected && "is-selected",
    isOffline && "is-offline",
    dimmed && "is-dimmed",
  );

  return (
    <div
      ref={rowRef}
      id={id}
      role="option"
      aria-selected={selected}
      data-split-uuid={uuid}
      className={className}
      onClick={() => onPick(uuid)}
    >
      {body}
    </div>
  );
});
