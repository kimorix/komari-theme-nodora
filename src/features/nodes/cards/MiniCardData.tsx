import * as React from "react";
import type { CSSProperties } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { usageInkTone } from "@/features/nodes/model/metricTone";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { formatBytes } from "@/utils/format";
import { NumUnit } from "./cleanShared";
import { ConnectionPairs, DayPairs, Pair } from "./MiniPairs";
import { joinTagTitle } from "./nodeCardShared";
import { useStyledCard } from "@/features/nodes/hooks/useStyledCard";
import {
  LossText,
  Ms,
  NameLink,
  pingRowsOf,
  Tube,
  type StyledCardProps,
} from "./shared";
import {
  Rate,
  resourcesOf,
  ResourceValue,
  summaryLoss,
  type ReadyCardModel,
} from "./styledReadings";
import "@/features/nodes/cards/styles/styled-ip-badges.css";
import "@/features/nodes/cards/styles/styled-mini-data.css";

/** 左侧状态条：离线红、CPU 或内存到严重档琥珀、其余绿。 */
function railColor({ node, isOffline }: ReadyCardModel): string {
  if (isOffline) {
    return "var(--status-offline)";
  }
  const hot = usageInkTone(node.cpuPct) === "crit" || usageInkTone(node.ramPct) === "crit";
  return hot ? "var(--status-warning)" : "var(--status-success)";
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
      <div className="mini-pairs">
        <Pair label={<span className="cc-up" aria-label="上行">↑</span>}>
          <Rate rate={model.upRate} stale={isOffline} />
        </Pair>
        <Pair label={<span className="cc-dn" aria-label="下行">↓</span>}>
          <Rate rate={model.downRate} stale={isOffline} />
        </Pair>
        <Pair label="出站" title="出站累计">
          <NumUnit text={formatBytes(node.cumulative.up)} />
        </Pair>
        <Pair label="入站" title="入站累计">
          <NumUnit text={formatBytes(node.cumulative.down)} />
        </Pair>
        {showTodayTraffic && <DayPairs uuid={uuid} />}
        {showConnections && <ConnectionPairs model={model} />}
      </div>
      {rows[0] && (
        <div className="mini-pairs">
          <Pair label="延迟" title={rows[0].label}>
            <Ms value={rows[0].latency} stale={isOffline} />
          </Pair>
          <Pair label="丢包">
            <LossText loss={summaryLoss(rows, isOffline)} />
          </Pair>
        </div>
      )}
    </article>
  );
});
