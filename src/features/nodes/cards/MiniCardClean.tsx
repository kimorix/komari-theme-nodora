import * as React from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { formatBytes } from "@/utils/format";
import { NumUnit } from "./cleanShared";
import { ConnectionPairs, DayPairs } from "./MiniPairs";
import { useStyledCard } from "@/features/nodes/hooks/useStyledCard";
import {
  Bar,
  LossText,
  Ms,
  NameLink,
  pingRowsOf,
  StatusDot,
  TagChips,
  type PingRow,
  type StyledCardProps,
} from "./shared";
import { LatencyDot, Rate, resourcesOf, ResourceValue } from "./styledReadings";
import "@/features/nodes/cards/styles/styled-cards-clean.css";
import "@/features/nodes/cards/styles/styled-ip-badges.css";
import "@/features/nodes/cards/styles/styled-mini-clean.css";

/**
 * 迷你 · 清爽风格（设计稿 MA“稳健改良”）：保留经典迷你的结构，指标图标换成文字标签，
 * 续费价格进元信息行，速率与累计左右对齐成两行，底行是延迟 / 丢包 + 今日流量按钮。
 * 与经典迷你同口径：只看单条 Ping（不拉三网）、不显示 24h 胶囊；标签用 footerTags（迷你不显示路线胶囊，
 * 路线标签保留在标签里）。
 */
export const MiniCardClean = React.memo(function MiniCardClean({
  uuid,
  showTodayTraffic,
  showCosts,
}: StyledCardProps) {
  const { model, offline, cardRef, showConnections } = useStyledCard(uuid, {
    includeMultiPing: false,
  });
  if (!model.node) {
    return <div className="sc-card mc-mini is-loading" style={{ minHeight: 200 }} aria-busy />;
  }
  const { node, isOffline, renewalPrice } = model;
  const ping = pingRowsOf(model)[0];

  return (
    <article ref={cardRef} className={clsx("sc-card mc-mini", isOffline && "is-offline")}>
      <header className="mc-hd">
        <Flag region={node.region} size={14} />
        <NameLink uuid={uuid} name={node.name} />
        <StatusDot offline={isOffline} />
      </header>
      <div className="mc-meta">
        {offline && <OfflineBadge display={offline} variant="compact" />}
        {/* V4/V6 与经典迷你同一个胶囊组件，和标签同一行、同高居中（DESIGN.md §4.8）。 */}
        <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
        {showCosts && renewalPrice && <b className="mc-meta-it mc-price">{renewalPrice}</b>}
        <TagChips tags={model.footerTags} max={1} />
      </div>

      <div className="mc-res">
        {resourcesOf(model).map((metric) => (
          <div key={metric.key} className="mc-m">
            <span className="mc-k">{metric.label}</span>
            <ResourceValue metric={metric} stale={isOffline} />
            <Bar fraction={metric.fraction} color={metric.color} stale={isOffline} />
          </div>
        ))}
      </div>

      <div className="mc-flow">
        <span className="cc-up" aria-label="上行">
          ↑
        </span>
        <Rate rate={model.upRate} stale={isOffline} />
        <span className="mc-t" title="出站累计">
          <NumUnit text={formatBytes(node.cumulative.up)} />
        </span>
        <span className="cc-dn" aria-label="下行">
          ↓
        </span>
        <Rate rate={model.downRate} stale={isOffline} />
        <span className="mc-t" title="入站累计">
          <NumUnit text={formatBytes(node.cumulative.down)} />
        </span>
      </div>

      {(showTodayTraffic || showConnections) && (
        <div className="mini-pairs">
          {showTodayTraffic && <DayPairs uuid={uuid} />}
          {showConnections && <ConnectionPairs model={model} />}
        </div>
      )}

      <div className="mc-hl">
        {ping && <MiniPing row={ping} stale={isOffline} />}
        <span className="mc-sp" />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={13} />}
      </div>
    </article>
  );
});

function MiniPing({ row, stale }: { row: PingRow; stale: boolean }) {
  return (
    <>
      <LatencyDot latency={row.latency} stale={stale} />
      <span title={row.label}>
        <span className="mc-lw">延迟 </span>
        <Ms value={row.latency} stale={stale} />
      </span>
      <span>
        <span className="mc-lw">丢包 </span>
        <span className="mc-ls" aria-hidden>
          丢{" "}
        </span>
        <LossText loss={stale ? null : row.loss} />
      </span>
    </>
  );
}
