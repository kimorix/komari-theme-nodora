import "./styled-cards-entry";
import * as React from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { NetworkLedger, PingLedger, QuotaLedger, ResourceLedger } from "./LedgerSections";
import {
  NameLink,
  pingRowsOf,
  StaleNote,
  StatusDot,
  TagChips,
  useStyledCard,
  type StyledCardProps,
} from "./shared";

/**
 * 大卡 · 数据风格（设计稿 LB“账本式”）：整卡共用一条四列网格（标签 | 条 / 折线 | 读数 | 明细），
 * 所有数字竖向对齐。可点的只有节点名、24h 按钮、今日流量按钮（与经典同一组件）。
 */
export const LargeCardData = React.memo(function LargeCardData({
  uuid,
  showTodayTraffic,
  showCosts,
}: StyledCardProps) {
  const { model, offline, uptime, cardRef, todayLabel, showConnections } = useStyledCard(uuid);
  if (!model.node) {
    return <div className="sc-card sd-large is-loading" style={{ minHeight: 470 }} aria-busy />;
  }
  const { node, traffic, isOffline, subtitle, osName, expire, expireColor, renewalPrice } = model;
  const rows = pingRowsOf(model);

  return (
    <article
      ref={cardRef}
      className={clsx(
        "sc-card sd-large",
        isOffline && "is-offline",
        rows.length > 1 && "has-multi",
      )}
    >
      <header className="sd-hd">
        <div className="sd-title">
          <StatusDot offline={isOffline} />
          <Flag region={node.region} size={15} />
          <NameLink uuid={uuid} name={node.name} />
          {offline && <OfflineBadge display={offline} variant="compact" />}
        </div>
        <div className="sd-actions">
          {uptime && (
            <UptimeBadge uuid={uuid} summary={uptime} density={offline ? "compact" : "default"} />
          )}
          {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} />}
        </div>
        <div className="sd-meta">
          {subtitle && (
            <span className="sd-meta-text" title={subtitle}>
              {subtitle}
            </span>
          )}
          {osName && <span className="sd-meta-text">{osName}</span>}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
          <CarrierRouteBadge routes={model.carrierRoutes} />
          <TagChips tags={model.cardFooterTags} max={3} />
        </div>
      </header>

      {isOffline && <StaleNote uuid={uuid} lastSeen={offline?.lastSeenLabel ?? null} />}

      <ResourceLedger model={model} />
      <NetworkLedger model={model} trend={model.trafficTrend} showConnections={showConnections} />
      <QuotaLedger model={model} valueClassName="sd-v-wide">
        <div className="sd-full">
          <span>
            今日 <b>{todayLabel ?? "—"}</b>
          </span>
          <span>
            剩余 <b>{traffic.remainingLabel}</b>
          </span>
          <span>
            累计 <b>{model.cumulativeLabel}</b>
          </span>
        </div>
      </QuotaLedger>
      <PingLedger rows={rows} stale={isOffline} />

      <footer className="sd-ft">
        {showCosts && renewalPrice && (
          <>
            <b>{renewalPrice}</b>
            <span className="sd-dotsep">·</span>
          </>
        )}
        <span>
          在线 <b>{model.uptime.value}</b> {model.uptime.unit}
        </span>
        <span className="sd-dotsep">·</span>
        <span>
          到期 <b style={{ color: expireColor }}>{expire.value}</b> {expire.unit}
        </span>
      </footer>
    </article>
  );
});
