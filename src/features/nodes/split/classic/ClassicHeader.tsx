import { NavLink } from "react-router";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { RouteIconPopover } from "@/features/nodes/badges/RouteIconPopover";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { expireBadgeLabel } from "@/features/nodes/cards/nodeCardShared";
import type { ReadyCardModel } from "@/features/nodes/cards/styledReadings";
import type { OfflineDisplay } from "@/features/nodes/model/offlineStatus";
import type { UptimeSummary } from "@/features/nodes/model/uptime";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";

interface ClassicHeaderProps {
  model: ReadyCardModel;
  offline: OfflineDisplay | null;
  uptime: UptimeSummary | null;
  showTodayTraffic: boolean;
  /** 右上角有可用率角标或离线徽标时，到期提示移到标签行，避免标题行拥挤。 */
  expireInTagRow: boolean;
}

export function ClassicHeader({
  model,
  offline,
  uptime,
  showTodayTraffic,
  expireInTagRow,
}: ClassicHeaderProps) {
  const { node, subtitle, carrierRoutes, osName } = model;
  const href = `/instance/${encodeURIComponent(node.uuid)}`;
  const expire = expireBadgeLabel(model.expire);
  const expireBadge = expire && (
    <span
      className="server-card-expire-badge"
      style={{ color: model.expireColor }}
      title={`到期：${expire}`}
    >
      {expire}
    </span>
  );
  const hasTagRow =
    subtitle ||
    node.ipv4 ||
    node.ipv6 ||
    carrierRoutes.length > 0 ||
    (expireInTagRow && expireBadge);
  return (
    <>
      <header className="server-card-header">
        <div className="server-card-title-block">
          <div className="server-card-title-row">
            <Flag region={node.region} size={15} />
            <NavLink viewTransition to={href} className="server-card-title-link" title={node.name}>
              {node.name}
            </NavLink>
            {offline && <OfflineBadge display={offline} />}
            {!expireInTagRow && expireBadge}
          </div>
          {hasTagRow && (
            <div className="server-card-subtitle-row">
              {subtitle && (
                <span className="server-card-subtitle" title={subtitle}>
                  {subtitle}
                </span>
              )}
              <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={node.uuid} />
              <CarrierRouteBadge routes={carrierRoutes} />
              <RouteIconPopover routes={carrierRoutes} />
              {expireInTagRow && expireBadge}
            </div>
          )}
        </div>
        <div className="server-card-actions">
          {/* 离线时标题旁已有时长徽标，可用率收成单段，给名称留位置。 */}
          {uptime && (
            <UptimeBadge
              uuid={node.uuid}
              summary={uptime}
              density={offline ? "compact" : "default"}
            />
          )}
          {showTodayTraffic && <NodeTodayTrafficPopover uuid={node.uuid} />}
          {/* 系统图标仅作展示，不跳转（节点名已是详情入口）。 */}
          <span className="server-card-os-icon" title={osName} aria-hidden="true">
            <OsLogo value={node.os} size={15} />
          </span>
        </div>
      </header>
      {offline?.lastSeenLabel && (
        <div className="server-card-offline-note">
          <span>
            最后上报 <strong className="tabular">{offline.lastSeenLabel}</strong>
          </span>
          <NavLink viewTransition to={href} className="server-card-offline-link">
            查看历史 →
          </NavLink>
        </div>
      )}
    </>
  );
}
