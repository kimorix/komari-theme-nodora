import "./styled-cards-entry";
import { memo, type ReactNode } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { formatBytes } from "@/utils/format";
import { latencyHeatColor } from "@/features/nodes/model/metricTone";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { Bar, LossText, NameLink, Pct, pingRowsOf, StatusDot, TagChips, useStyledCard } from "./shared";
import { NumUnit } from "./cleanShared";

/**
 * 迷你 · 清爽风格（设计稿 MA“稳健改良”）：保留经典迷你的结构，指标图标换成文字标签，
 * 续费价格进元信息行，速率与累计左右对齐成两行，底行是延迟 / 丢包 + 今日流量按钮。
 * 与经典迷你同口径：只看单条 Ping（不拉三网）、不显示 24h 胶囊；标签用 footerTags（迷你不显示路线胶囊，
 * 路线标签保留在标签里）。
 */
export const MiniCardClean = memo(function MiniCardClean({
  uuid,
  showTodayTraffic,
  showCosts,
}: {
  uuid: string;
  showTodayTraffic: boolean;
  showCosts: boolean;
}) {
  const { model, offline, cardRef, showConnections } = useStyledCard(uuid, { includeMultiPing: false, todayTraffic: false });
  if (!model.node) {
    return <div className="sc-card mc-mini is-loading" style={{ minHeight: 200 }} aria-busy />;
  }
  const { node, renewalPrice, loadFraction, upRate, downRate, isOffline, footerTags } = model;
  const stale = isOffline;
  const ping = pingRowsOf(model)[0] ?? null;
  const price = showCosts ? renewalPrice : null;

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
        {price && <b className="mc-meta-it mc-price">{price}</b>}
        <TagChips tags={footerTags} max={1} />
      </div>

      <div className="mc-res">
        <Metric label="CPU" fraction={node.cpuPct / 100} color="var(--progress-cpu)" stale={stale}>
          <Pct value={node.cpuPct} stale={stale} />
        </Metric>
        <Metric label="内存" fraction={node.ramPct / 100} color="var(--progress-memory)" stale={stale}>
          <Pct value={node.ramPct} stale={stale} />
        </Metric>
        <Metric label="磁盘" fraction={node.diskPct / 100} color="var(--progress-disk)" stale={stale}>
          <Pct value={node.diskPct} stale={stale} />
        </Metric>
        <Metric label="负载" fraction={loadFraction} color="var(--progress-load)" stale={stale}>
          <b className={clsx("sc-num", stale && "is-stale")}>{node.load1.toFixed(2)}</b>
        </Metric>
      </div>

      <div className="mc-flow">
        <span className="cc-up" aria-label="上行">↑</span>
        {stale ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{upRate.value}<small>{upRate.unit}</small></b>}
        <span className="mc-t" title="出站累计"><NumUnit text={formatBytes(node.trafficUp)} /></span>
        <span className="cc-dn" aria-label="下行">↓</span>
        {stale ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{downRate.value}<small>{downRate.unit}</small></b>}
        <span className="mc-t" title="入站累计"><NumUnit text={formatBytes(node.trafficDown)} /></span>
      </div>

      {showConnections && (
        <div className="mc-hl">
          <span>连接</span>
          <span>TCP <b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsTcp.toLocaleString()}</b></span>
          <span>UDP <b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsUdp.toLocaleString()}</b></span>
        </div>
      )}

      <div className="mc-hl">
        {ping ? (
          <>
            <span className="sc-lat-dot" style={{ background: stale ? "var(--progress-bg)" : latencyHeatColor(ping.latency) }} aria-hidden />
            <span title={ping.label}>
              <span className="mc-lw">延迟 </span>
              {stale || ping.latency == null ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{Math.round(ping.latency)}<small>ms</small></b>}
            </span>
            <span>
              <span className="mc-lw">丢包 </span><span className="mc-ls" aria-hidden>丢 </span><LossText loss={stale ? null : ping.loss} />
            </span>
          </>
        ) : null}
        <span className="mc-sp" />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={13} />}
      </div>
    </article>
  );
});

function Metric({
  label,
  fraction,
  color,
  stale,
  children,
}: {
  label: string;
  fraction: number;
  color: string;
  stale: boolean;
  children: ReactNode;
}) {
  return (
    <div className="mc-m">
      <span className="mc-k">{label}</span>
      {children}
      <Bar fraction={fraction} color={color} stale={stale} />
    </div>
  );
}
