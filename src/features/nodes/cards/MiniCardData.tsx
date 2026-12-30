import "./styled-cards-entry";
import * as React from "react";
import type { CSSProperties } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { usageInkTone } from "@/features/nodes/model/metricTone";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { formatCompactBytes, type ByteRateDisplay } from "@/utils/format";
import { joinTagTitle } from "./nodeCardShared";
import {
  LossText,
  NameLink,
  pingRowsOf,
  Tube,
  useStyledCard,
  type PingRow,
  type StyledCardProps,
} from "./shared";
import {
  Count,
  LatencyDot,
  resourcesOf,
  ResourceValue,
  summaryLoss,
  type ReadyCardModel,
} from "./styledReadings";

/** 左侧状态条：离线红、CPU 或内存到严重档琥珀、其余绿。 */
function railColor({ node, isOffline }: ReadyCardModel): string {
  if (isOffline) {
    return "var(--status-offline)";
  }
  const hot = usageInkTone(node.cpuPct) === "crit" || usageInkTone(node.ramPct) === "crit";
  return hot ? "var(--status-warning)" : "var(--status-success)";
}

/** 迷你卡一行放不下“/s”，速率只写数字与单位。 */
function miniRate({ value, unit }: ByteRateDisplay, stale: boolean): string {
  return stale ? "—" : `${value}${unit.replace("/s", "")}`;
}

/**
 * 迷你 · 数据风格（设计稿 MB“天际线”）：四根竖柱一眼看形状，左侧 3px 状态条（在线绿 / 高负载琥珀 / 离线红），
 * 一屏网格里找异常最快。迷你卡不显示 24h 胶囊（与经典迷你一致），可用率进详情看。
 */
export const MiniCardData = React.memo(function MiniCardData({
  uuid,
  showTodayTraffic,
  showCosts,
}: StyledCardProps) {
  const { model, offline, cardRef, showConnections } = useStyledCard(uuid, {
    includeMultiPing: false,
    todayTraffic: false,
  });
  if (!model.node) {
    return <div className="sc-card sm-mini is-loading" style={{ minHeight: 190 }} aria-busy />;
  }
  const { node, isOffline, cardFooterTags } = model;
  const rows = pingRowsOf(model);
  // 迷你卡一行元信息：V4/V6 胶囊（与经典同一组件）+ “续费 · 首个标签”文字（设计稿 MB）；
  // 全部标签挂在 title 上，与经典迷你的 tag lane 同量。
  const metaParts = [showCosts && model.renewalPrice, cardFooterTags[0]?.label].filter(Boolean);
  const metaTitle = cardFooterTags.length > 1 ? joinTagTitle(cardFooterTags) : undefined;

  return (
    <article
      ref={cardRef}
      className={clsx("sc-card sm-mini", isOffline && "is-offline")}
      style={{ "--rail": railColor(model) } as CSSProperties}
    >
      <header className="sm-hd">
        <Flag region={node.region} size={14} />
        <NameLink uuid={uuid} name={node.name} />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={13} />}
      </header>
      <div className="sm-meta">
        {offline && <OfflineBadge display={offline} variant="compact" />}
        <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
        {metaParts.length > 0 && (
          <span className="sm-meta-text" title={metaTitle}>
            {metaParts.join(" · ")}
          </span>
        )}
      </div>
      <div className="sm-sky">
        {resourcesOf(model).map((metric) => (
          <div key={metric.key} className="sm-col">
            <Tube fraction={metric.fraction} color={metric.color} stale={isOffline} />
            <span className="sm-v">
              <ResourceValue metric={metric} stale={isOffline} />
            </span>
            <span className="sm-k">{metric.label}</span>
          </div>
        ))}
      </div>
      <div className="sm-ln">
        <span>
          <span className="cc-up" aria-hidden>
            ↑
          </span>
          <b className="sc-num">{miniRate(model.upRate, isOffline)}</b>
        </span>
        <span>
          <span className="cc-dn" aria-hidden>
            ↓
          </span>
          <b className="sc-num">{miniRate(model.downRate, isOffline)}</b>
        </span>
        <span className="sm-sp" />
        {rows[0] && <MiniLatency row={rows[0]} stale={isOffline} />}
      </div>
      <div className="sm-ln is-sub">
        <span>
          出 {formatCompactBytes(node.trafficUp)} · 入 {formatCompactBytes(node.trafficDown)}
        </span>
        <span className="sm-sp" />
        {rows.length > 0 && (
          <span>
            丢包 <LossText loss={summaryLoss(rows, isOffline)} />
          </span>
        )}
      </div>
      {/* 连接数开关打开时单独一行，不挤掉丢包（巡检时丢包比连接数更要紧）。 */}
      {showConnections && (
        <div className="sm-ln is-sub">
          <span>
            连接 TCP <Count value={node.connectionsTcp} stale={isOffline} />
            {" · "}UDP <Count value={node.connectionsUdp} stale={isOffline} />
          </span>
        </div>
      )}
    </article>
  );
});

function MiniLatency({ row, stale }: { row: PingRow; stale: boolean }) {
  const known = !stale && row.latency != null;
  return (
    <span title={row.label}>
      <LatencyDot latency={row.latency} stale={stale} />
      <b className="sc-num">{known ? Math.round(row.latency ?? 0) : "—"}</b>
      {known && "ms"}
    </span>
  );
}
