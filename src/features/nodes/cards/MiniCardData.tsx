import "./styled-cards-entry";
import { memo, type CSSProperties, type ReactNode } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { formatCompactBytes } from "@/utils/format";
import { latencyHeatColor, usageInkTone } from "@/features/nodes/model/metricTone";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { joinTagTitle } from "./nodeCardShared";
import { LossText, NameLink, Pct, pingRowsOf, Tube, useStyledCard, worstLoss } from "./shared";

/**
 * 迷你 · 数据风格（设计稿 MB“天际线”）：四根竖柱一眼看形状，左侧 3px 状态条（在线绿 / 高负载琥珀 / 离线红），
 * 一屏网格里找异常最快。迷你卡不显示 24h 胶囊（与经典迷你一致），可用率进详情看。
 */
export const MiniCardData = memo(function MiniCardData({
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
    return <div className="sc-card sm-mini is-loading" style={{ minHeight: 190 }} aria-busy />;
  }
  const { node, renewalPrice, loadFraction, upRate, downRate, isOffline, cardFooterTags } = model;
  const stale = isOffline;
  const hot = !stale && (usageInkTone(node.cpuPct) === "crit" || usageInkTone(node.ramPct) === "crit");
  const rail = stale ? "var(--status-offline)" : hot ? "var(--status-warning)" : "var(--status-success)";
  const rows = pingRowsOf(model);
  const ping = rows[0] ?? null;
  const loss = worstLoss(rows);
  // 迷你卡一行元信息：V4/V6 胶囊（与经典同一组件）+ “续费 · 首个标签”文字（设计稿 MB）；
  // 全部标签挂在 title 上，与经典迷你的 tag lane 同量。
  const metaParts = [showCosts ? renewalPrice : null, cardFooterTags[0]?.label].filter(Boolean);
  const metaTitle = cardFooterTags.length > 1 ? joinTagTitle(cardFooterTags) : undefined;

  return (
    <article
      ref={cardRef}
      className={clsx("sc-card sm-mini", isOffline && "is-offline")}
      style={{ "--rail": rail } as CSSProperties}
    >
      <header className="sm-hd">
        <Flag region={node.region} size={14} />
        <NameLink uuid={uuid} name={node.name} />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={13} />}
      </header>
      <div className="sm-meta">
        {offline && <OfflineBadge display={offline} variant="compact" />}
        <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
        {metaParts.length > 0 && <span className="sm-meta-text" title={metaTitle}>{metaParts.join(" · ")}</span>}
      </div>
      <div className="sm-sky">
        <Col label="CPU" fraction={node.cpuPct / 100} color="var(--progress-cpu)" stale={stale}>
          <Pct value={node.cpuPct} stale={stale} />
        </Col>
        <Col label="内存" fraction={node.ramPct / 100} color="var(--progress-memory)" stale={stale}>
          <Pct value={node.ramPct} stale={stale} />
        </Col>
        <Col label="磁盘" fraction={node.diskPct / 100} color="var(--progress-disk)" stale={stale}>
          <Pct value={node.diskPct} stale={stale} />
        </Col>
        <Col label="负载" fraction={loadFraction} color="var(--progress-load)" stale={stale}>
          <b className={clsx("sc-num", stale && "is-stale")}>{node.load1.toFixed(2)}</b>
        </Col>
      </div>
      <div className="sm-ln">
        <span>
          <span className="cc-up" aria-hidden>↑</span>
          <b className="sc-num">{stale ? "—" : `${upRate.value}${upRate.unit.replace("/s", "")}`}</b>
        </span>
        <span>
          <span className="cc-dn" aria-hidden>↓</span>
          <b className="sc-num">{stale ? "—" : `${downRate.value}${downRate.unit.replace("/s", "")}`}</b>
        </span>
        <span className="sm-sp" />
        {ping && (
          <span title={ping.label}>
            <span className="sc-lat-dot" style={{ background: stale ? "var(--progress-bg)" : latencyHeatColor(ping.latency) }} aria-hidden />
            {stale || ping.latency == null ? <b className="sc-num">—</b> : <><b className="sc-num">{Math.round(ping.latency)}</b>ms</>}
          </span>
        )}
      </div>
      <div className="sm-ln is-sub">
        <span>
          出 {formatCompactBytes(node.trafficUp)} · 入 {formatCompactBytes(node.trafficDown)}
        </span>
        <span className="sm-sp" />
        {rows.length > 0 && (
          <span>
            丢包 <LossText loss={stale ? null : (loss?.loss ?? ping?.loss ?? null)} />
          </span>
        )}
      </div>
      {/* 连接数开关打开时单独一行，不挤掉丢包（巡检时丢包比连接数更要紧）。 */}
      {showConnections && (
        <div className="sm-ln is-sub">
          <span>
            连接 TCP <b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsTcp.toLocaleString()}</b>
            {" · "}UDP <b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsUdp.toLocaleString()}</b>
          </span>
        </div>
      )}
    </article>
  );
});

function Col({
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
    <div className="sm-col">
      <Tube fraction={fraction} color={color} stale={stale} />
      <span className="sm-v">{children}</span>
      <span className="sm-k">{label}</span>
    </div>
  );
}
