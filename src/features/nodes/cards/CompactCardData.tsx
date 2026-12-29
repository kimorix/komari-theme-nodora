import "./styled-cards-entry";
import { Fragment, memo, type ReactNode } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { formatBytes } from "@/utils/format";
import { latencyHeatColor } from "@/features/nodes/model/metricTone";
import { isResetSoon, latencyCell, rateCell } from "@/features/nodes/model/styledViews";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { expireBadgeLabel } from "./nodeCardShared";
import { Bar, carrierShort, LossText, NameLink, Pct, pingRowsOf, QuotaBar, StatusDot, TagChips, useStyledCard, worstLoss } from "./shared";

/**
 * 小卡 · 数据风格（设计稿 CB“KPI 磁贴”）：四个大数字磁贴 + 速率 / 累计一行 + 三网单元格 +
 * 今日 · 额度条一行 + 续费页脚。数据与开关口径同经典小卡（累计、续费、在线时长三个开关照常生效），
 * 可点的只有节点名、24h 按钮、今日流量按钮、V4/V6、路线（与经典同一组件）。
 */
export const CompactCardData = memo(function CompactCardData({
  uuid,
  showTodayTraffic,
  showCosts,
}: {
  uuid: string;
  showTodayTraffic: boolean;
  showCosts: boolean;
}) {
  const { themeSettings, model, offline, uptime, cardRef, todayLabel, showConnections } = useStyledCard(uuid);
  if (!model.node) {
    return <div className="sc-card cd-compact is-loading" style={{ minHeight: 300 }} aria-busy />;
  }
  const { node, traffic, cumulativeLabel, trafficReset, carrierRoutes, compactFooterTags, subtitle, expire, expireColor, uptime: onlineFor, renewalPrice, loadFraction, upRate, downRate, isOffline } = model;
  const stale = isOffline;
  const rows = pingRowsOf(model);
  const loss = worstLoss(rows);
  const ready = themeSettings.isReady;
  const showTotal = ready && themeSettings.compactShowTrafficTotal;
  const showBilling = ready && themeSettings.compactShowBilling && showCosts;
  // 离线时“在线 N 天”是误导，经典小卡同样不显示。
  const showOnline = ready && themeSettings.compactShowUptime && !isOffline;
  // 续费关掉时，到期提示（≤30 天）仍放进页脚，信息不丢（与经典 / 清爽小卡同一做法）。
  const expireChip = !showBilling && themeSettings.compactShowBilling ? expireBadgeLabel(expire) : null;
  const [used, limit] = traffic.detail.split(" / ");
  const up = rateCell(upRate, stale);
  const down = rateCell(downRate, stale);
  const footerItems: { key: string; node: ReactNode }[] = [];
  if (showBilling) {
    footerItems.push({ key: "price", node: <b>{renewalPrice ?? "—"}</b> });
  }
  if (showOnline) {
    footerItems.push({ key: "online", node: <span>在线 <b>{onlineFor.value}</b> {onlineFor.unit}</span> });
  }
  if (showBilling) {
    footerItems.push({
      key: "expire",
      node: <span>到期 <b style={{ color: expireColor }}>{expire.value}</b> {expire.unit}</span>,
    });
  } else if (expireChip) {
    footerItems.push({
      key: "expire",
      node: <span className="cd-expire" style={{ color: expireColor }} title={`到期：${expireChip}`}>{expireChip}</span>,
    });
  }
  const hasFooter = footerItems.length > 0 || showTodayTraffic;

  return (
    <article ref={cardRef} className={clsx("sc-card cd-compact", isOffline && "is-offline")}>
      <header className="cd-hd">
        <div className="cd-title">
          <StatusDot offline={isOffline} />
          <Flag region={node.region} size={15} />
          <NameLink uuid={uuid} name={node.name} />
        </div>
        {uptime && <UptimeBadge uuid={uuid} summary={uptime} density="compact" />}
        <div className="cd-meta">
          {offline && <OfflineBadge display={offline} variant="compact" />}
          {subtitle && <span className="cd-sub" title={subtitle}>{subtitle}</span>}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
          <CarrierRouteBadge routes={carrierRoutes} />
          <TagChips tags={compactFooterTags} max={2} />
        </div>
      </header>

      <div className="cd-kpis">
        <Kpi label="CPU" sub={`${node.cpu_cores || 0}核`} fraction={node.cpuPct / 100} color="var(--progress-cpu)" stale={stale}>
          <Pct value={node.cpuPct} stale={stale} />
        </Kpi>
        <Kpi label="内存" sub={formatBytes(node.ramTotal).replace(" ", "")} fraction={node.ramPct / 100} color="var(--progress-memory)" stale={stale}>
          <Pct value={node.ramPct} stale={stale} />
        </Kpi>
        <Kpi label="磁盘" sub={formatBytes(node.diskTotal).replace(" ", "")} fraction={node.diskPct / 100} color="var(--progress-disk)" stale={stale}>
          <Pct value={node.diskPct} stale={stale} />
        </Kpi>
        <Kpi label="负载" sub="1m" fraction={loadFraction} color="var(--progress-load)" stale={stale}>
          <b className={clsx("sc-num", stale ? "is-stale" : loadFraction >= 1 && "is-warn")}>{node.load1.toFixed(2)}</b>
        </Kpi>
      </div>

      <div className="cd-flow">
        <span className="cd-rate">
          <span className="cc-up" aria-label="上行">↑</span>
          <b className={clsx("sc-num", stale && "is-muted")}>{up.value}{up.unit && <small>{up.unit}</small>}</b>
        </span>
        <span className="cd-rate">
          <span className="cc-dn" aria-label="下行">↓</span>
          <b className={clsx("sc-num", stale && "is-muted")}>{down.value}{down.unit && <small>{down.unit}</small>}</b>
        </span>
        <span className="cd-flow-r">
          {showTotal && (
            <span>
              出 <b>{formatBytes(node.trafficUp)}</b> · 入 <b>{formatBytes(node.trafficDown)}</b>
            </span>
          )}
          {showConnections && (
            <span className={clsx(stale && "is-stale")}>
              TCP <b>{node.connectionsTcp.toLocaleString()}</b> · UDP <b>{node.connectionsUdp.toLocaleString()}</b>
            </span>
          )}
        </span>
      </div>

      {rows.length > 0 && (
        <div className={clsx("cd-three", rows.length === 1 && "is-single")}>
          {rows.map((row) => {
            const cell = latencyCell(row.latency, stale);
            return (
              <span key={row.key} className="cd-cell" title={row.label}>
                <span className="sc-lat-dot" style={{ background: cell.unit ? latencyHeatColor(row.latency) : "var(--progress-bg)" }} aria-hidden />
                <span className="cd-c">{rows.length === 1 ? row.label : carrierShort(row.label)}</span>
                <b className={clsx("sc-num", !cell.unit && "is-muted")}>{cell.text}</b>
                {cell.unit && <span className="cd-c">{cell.unit}</span>}
              </span>
            );
          })}
          <span className="cd-loss">
            丢 <LossText loss={stale ? null : (loss?.loss ?? rows[0]?.loss ?? null)} />
          </span>
        </div>
      )}

      <div className="cd-q">
        <span className="cd-q-today">
          今日 <b>{todayLabel ?? "—"}</b>
        </span>
        <QuotaBar fraction={traffic.fraction} stale={stale} />
        <span className="cd-q-used">
          <b style={traffic.fraction >= 0.85 ? { color: "var(--ink-warn)" } : undefined}>{used}</b> / {limit}
        </span>
        <span className="cd-q-sub">
          {/* 无上限同样写“剩余 ∞”（与有上限同一结构）。 */}
          剩余 {traffic.remainingLabel}
          {showTotal && <> · 累计 {cumulativeLabel}</>}
          {trafficReset ? (
            <>
              {" · "}
              <span className={clsx(isResetSoon(trafficReset.label) && "is-warn")}>{trafficReset.label}</span>
            </>
          ) : (
            <> · {traffic.typeLabel}</>
          )}
        </span>
      </div>

      {hasFooter && (
        <footer className="cd-ft">
          {footerItems.map((item, i) => (
            <Fragment key={item.key}>
              {i > 0 && <span className="cd-dotsep">·</span>}
              {item.node}
            </Fragment>
          ))}
          <span className="cd-sp" />
          {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={14} />}
        </footer>
      )}
    </article>
  );
});

function Kpi({
  label,
  sub,
  fraction,
  color,
  stale,
  children,
}: {
  label: string;
  sub: string;
  fraction: number;
  color: string;
  stale: boolean;
  children: ReactNode;
}) {
  return (
    <div className="cd-kpi">
      <span className="cd-kpi-k">
        <span>{label}</span>
        <span className="cd-kpi-sub">{sub}</span>
      </span>
      <span className="cd-kpi-v">{children}</span>
      <Bar fraction={fraction} color={color} stale={stale} />
    </div>
  );
}
