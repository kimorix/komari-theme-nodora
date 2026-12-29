import "./styled-cards-entry";
import * as React from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { isResetSoon, latencyCell } from "@/features/nodes/model/styledViews";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { formatBytes } from "@/utils/format";
import { expireBadgeLabel } from "./nodeCardShared";
import {
  Bar,
  carrierShort,
  LossText,
  NameLink,
  pingRowsOf,
  QuotaBar,
  StatusDot,
  TagChips,
  useStyledCard,
  type PingRow,
  type StyledCardProps,
} from "./shared";
import {
  compactSwitches,
  LatencyDot,
  quotaParts,
  Rate,
  resourcesOf,
  ResourceValue,
  summaryLoss,
  type ReadyCardModel,
  type ResourceMetric,
} from "./styledReadings";

type CompactSwitches = ReturnType<typeof compactSwitches>;

/**
 * 小卡 · 数据风格（设计稿 CB“KPI 磁贴”）：四个大数字磁贴 + 速率 / 累计一行 + 三网单元格 +
 * 今日 · 额度条一行 + 续费页脚。数据与开关口径同经典小卡（累计、续费、在线时长三个开关照常生效），
 * 可点的只有节点名、24h 按钮、今日流量按钮、V4/V6、路线（与经典同一组件）。
 */
export const CompactCardData = React.memo(function CompactCardData({
  uuid,
  showTodayTraffic,
  showCosts,
}: StyledCardProps) {
  const { themeSettings, model, offline, uptime, cardRef, todayLabel, showConnections } =
    useStyledCard(uuid);
  if (!model.node) {
    return <div className="sc-card cd-compact is-loading" style={{ minHeight: 300 }} aria-busy />;
  }
  const { node, isOffline, subtitle } = model;
  const switches = compactSwitches(themeSettings, showCosts, isOffline);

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
          {subtitle && (
            <span className="cd-sub" title={subtitle}>
              {subtitle}
            </span>
          )}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
          <CarrierRouteBadge routes={model.carrierRoutes} />
          <TagChips tags={model.compactFooterTags} max={2} />
        </div>
      </header>

      <div className="cd-kpis">
        {resourcesOf(model).map((metric) => (
          <Kpi key={metric.key} model={model} metric={metric} />
        ))}
      </div>
      <Flow model={model} showTotal={switches.showTotal} showConnections={showConnections} />
      <PingCells rows={pingRowsOf(model)} stale={isOffline} />
      <Quota model={model} showTotal={switches.showTotal} todayLabel={todayLabel} />
      <Footer
        model={model}
        switches={switches}
        // 续费关掉时，到期提示（≤30 天）仍放进页脚，信息不丢（与经典 / 清爽小卡同一做法）。
        expireChip={themeSettings.compactShowBilling ? expireBadgeLabel(model.expire) : null}
        todayTrafficUuid={showTodayTraffic ? uuid : null}
      />
    </article>
  );
});

function Kpi({ model, metric }: { model: ReadyCardModel; metric: ResourceMetric }) {
  return (
    <div className="cd-kpi">
      <span className="cd-kpi-k">
        <span>{metric.label}</span>
        <span className="cd-kpi-sub">{metric.total?.replace(" ", "") ?? "1m"}</span>
      </span>
      <span className="cd-kpi-v">
        <ResourceValue metric={metric} stale={model.isOffline} warnOnFullLoad />
      </span>
      <Bar fraction={metric.fraction} color={metric.color} stale={model.isOffline} />
    </div>
  );
}

interface FlowProps {
  model: ReadyCardModel;
  showTotal: boolean;
  showConnections: boolean;
}

function Flow({ model, showTotal, showConnections }: FlowProps) {
  const { node, isOffline } = model;
  return (
    <div className="cd-flow">
      <span className="cd-rate">
        <span className="cc-up" aria-label="上行">
          ↑
        </span>
        <Rate rate={model.upRate} stale={isOffline} />
      </span>
      <span className="cd-rate">
        <span className="cc-dn" aria-label="下行">
          ↓
        </span>
        <Rate rate={model.downRate} stale={isOffline} />
      </span>
      <span className="cd-flow-r">
        {showTotal && (
          <span>
            出 <b>{formatBytes(node.trafficUp)}</b> · 入 <b>{formatBytes(node.trafficDown)}</b>
          </span>
        )}
        {showConnections && (
          <span className={clsx(isOffline && "is-stale")}>
            TCP <b>{node.connectionsTcp.toLocaleString()}</b> · UDP{" "}
            <b>{node.connectionsUdp.toLocaleString()}</b>
          </span>
        )}
      </span>
    </div>
  );
}

function PingCells({ rows, stale }: { rows: readonly PingRow[]; stale: boolean }) {
  if (rows.length === 0) {
    return null;
  }
  const single = rows.length === 1;
  return (
    <div className={clsx("cd-three", single && "is-single")}>
      {rows.map((row) => {
        const cell = latencyCell(row.latency, stale);
        return (
          <span key={row.key} className="cd-cell" title={row.label}>
            <LatencyDot latency={row.latency} stale={!cell.unit} />
            <span className="cd-c">{single ? row.label : carrierShort(row.label)}</span>
            <b className={clsx("sc-num", !cell.unit && "is-muted")}>{cell.text}</b>
            {cell.unit && <span className="cd-c">{cell.unit}</span>}
          </span>
        );
      })}
      <span className="cd-loss">
        丢 <LossText loss={summaryLoss(rows, stale)} />
      </span>
    </div>
  );
}

interface QuotaProps {
  model: ReadyCardModel;
  showTotal: boolean;
  todayLabel: string | null;
}

function Quota({ model, showTotal, todayLabel }: QuotaProps) {
  const { traffic, trafficReset } = model;
  const { used, limit, usedStyle } = quotaParts(traffic);
  return (
    <div className="cd-q">
      <span className="cd-q-today">
        今日 <b>{todayLabel ?? "—"}</b>
      </span>
      <QuotaBar fraction={traffic.fraction} stale={model.isOffline} />
      <span className="cd-q-used">
        <b style={usedStyle}>{used}</b> / {limit}
      </span>
      <span className="cd-q-sub">
        {/* 无上限同样写“剩余 ∞”（与有上限同一结构）。 */}
        剩余 {traffic.remainingLabel}
        {showTotal && <> · 累计 {model.cumulativeLabel}</>}
        {" · "}
        <span className={clsx(isResetSoon(trafficReset?.label) && "is-warn")}>
          {trafficReset ? trafficReset.label : traffic.typeLabel}
        </span>
      </span>
    </div>
  );
}

interface FooterProps {
  model: ReadyCardModel;
  switches: CompactSwitches;
  expireChip: string | null;
  /** 显示今日流量按钮的节点；不显示时为 null。 */
  todayTrafficUuid: string | null;
}

/** 续费 · 在线 · 到期，各项之间用中点隔开；一项都没有时整行不占位。 */
function Footer({ model, switches, expireChip, todayTrafficUuid }: FooterProps) {
  const { expire, expireColor, uptime } = model;
  const { showBilling, showOnline } = switches;
  const showExpireChip = !showBilling && expireChip != null;
  if (!showBilling && !showOnline && !showExpireChip && !todayTrafficUuid) {
    return null;
  }
  return (
    <footer className="cd-ft">
      {showBilling && <b>{model.renewalPrice ?? "—"}</b>}
      {showBilling && showOnline && <span className="cd-dotsep">·</span>}
      {showOnline && (
        <span>
          在线 <b>{uptime.value}</b> {uptime.unit}
        </span>
      )}
      {(showBilling || (showOnline && showExpireChip)) && <span className="cd-dotsep">·</span>}
      {showBilling && (
        <span>
          到期 <b style={{ color: expireColor }}>{expire.value}</b> {expire.unit}
        </span>
      )}
      {showExpireChip && (
        <span className="cd-expire" style={{ color: expireColor }} title={`到期：${expireChip}`}>
          {expireChip}
        </span>
      )}
      <span className="cd-sp" />
      {todayTrafficUuid && <NodeTodayTrafficPopover uuid={todayTrafficUuid} size={14} />}
    </footer>
  );
}
