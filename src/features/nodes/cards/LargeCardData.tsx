import "./styled-cards-entry";
import * as React from "react";
import type { ReactNode } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { isResetSoon } from "@/features/nodes/model/styledViews";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { useNodeYesterdayTraffic } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { yesterdayUsage, type YesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { formatBytes } from "@/utils/format";
import { RateTrend } from "./classic/CardReadings";
import { NumUnit } from "./cleanShared";
import {
  Bar,
  LossText,
  Ms,
  NameLink,
  PingBars,
  pingRowsOf,
  QuotaBar,
  StaleNote,
  StatusDot,
  TagChips,
  useStyledCard,
  type PingRow,
  type StyledCardProps,
} from "./shared";
import {
  quotaParts,
  Rate,
  resourceDetail,
  resourcesOf,
  ResourceValue,
  type ReadyCardModel,
} from "./styledReadings";
import "@/features/nodes/cards/styles/large-data.css";

/**
 * 大卡 · 数据风格：大数字。同类信息并排成格，关键读数放大：资源四格、网络三格加一张图、
 * 本期流量与今日 / 昨日 / 剩余 / 累计、三网并排。可点的只有节点名、24h 按钮、今日流量按钮。
 */
export const LargeCardData = React.memo(function LargeCardData({
  uuid,
  showTodayTraffic,
  showCosts,
}: StyledCardProps) {
  const { model, offline, uptime, cardRef, todayLabel, showConnections } = useStyledCard(uuid);
  const yesterdayStat = useNodeYesterdayTraffic(uuid, showTodayTraffic);
  if (!model.node) {
    return <div className="sc-card sd-large is-loading" style={{ minHeight: 470 }} aria-busy />;
  }
  const { node, isOffline, subtitle, osName, expire, expireColor, renewalPrice } = model;
  const rows = pingRowsOf(model);

  return (
    <article
      ref={cardRef}
      className={clsx("sc-card sd-large", isOffline && "is-offline")}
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

      <ResourceCells model={model} />
      <NetworkCells model={model} showConnections={showConnections} />
      <PeriodQuota
        model={model}
        todayLabel={todayLabel}
        yesterday={showTodayTraffic ? yesterdayUsage(yesterdayStat) : null}
      />
      <PingCells rows={rows} stale={isOffline} />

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
        <span className="dl-sp" />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={14} />}
      </footer>
    </article>
  );
});

interface CellProps {
  label: ReactNode;
  title?: string;
  /** 读数，可带进度条或走势柱。 */
  children: ReactNode;
  note: ReactNode;
}

/** 一格：名称、放大的读数、一行说明。 */
function Cell({ label, title, children, note }: CellProps) {
  return (
    <div className="dl-cell" title={title}>
      <span className="dl-k">{label}</span>
      {children}
      <span className="dl-note">{note}</span>
    </div>
  );
}

function ResourceCells({ model }: { model: ReadyCardModel }) {
  return (
    <div className="dl-grid is-res">
      {resourcesOf(model).map((metric) => {
        const detail = resourceDetail(metric, "1 分钟");
        return (
          <Cell key={metric.key} label={metric.label} title={detail} note={detail}>
            <ResourceValue metric={metric} stale={model.isOffline} />
            <Bar fraction={metric.fraction} color={metric.color} stale={model.isOffline} />
          </Cell>
        );
      })}
    </div>
  );
}

/** 上行、下行、连接三格，下面一张图同时画上下行；离线时不画图。 */
function NetworkCells({ model, showConnections }: { model: ReadyCardModel; showConnections: boolean }) {
  const { node, upRate, downRate, isOffline } = model;
  return (
    <section>
      <div className="dl-grid">
        <Cell
          label={<span className="cc-up">↑ 上行</span>}
          note={`累计 ${formatBytes(node.cumulativeUp)}`}
        >
          <Rate rate={upRate} stale={isOffline} />
        </Cell>
        <Cell
          label={<span className="cc-dn">↓ 下行</span>}
          note={`累计 ${formatBytes(node.cumulativeDown)}`}
        >
          <Rate rate={downRate} stale={isOffline} />
        </Cell>
        {showConnections && (
          <Cell label="连接" note={`UDP ${node.connectionsUdp.toLocaleString()}`}>
            <b className={clsx("sc-num", isOffline && "is-stale")}>
              {node.connectionsTcp.toLocaleString()}
              <small>TCP</small>
            </b>
          </Cell>
        )}
      </div>
      {!isOffline && <RateTrend model={model} />}
    </section>
  );
}

interface PeriodQuotaProps {
  model: ReadyCardModel;
  todayLabel: string | null;
  /** 没有昨日采样时为 null，少一格。 */
  yesterday: YesterdayUsage | null;
}

function PeriodQuota({ model, todayLabel, yesterday }: PeriodQuotaProps) {
  const { traffic, trafficReset, isOffline } = model;
  const { used, limit, usedStyle } = quotaParts(traffic);
  const days = [
    { label: "今日", text: todayLabel ?? "—" },
    yesterday && { label: "昨日", text: yesterday.text, title: yesterday.hint },
    { label: "剩余", text: traffic.remainingLabel },
    { label: "累计", text: model.cumulativeLabel },
  ].filter((item) => item !== null);
  return (
    <section>
      <div className="dl-period">
        <span title={traffic.detail}>
          本期流量{" "}
          <span style={usedStyle}>
            <NumUnit text={used} />
          </span>{" "}
          / {limit}
        </span>
        <span className={clsx(isResetSoon(trafficReset?.label) && "is-warn")}>
          {trafficReset ? trafficReset.label : traffic.typeLabel}
        </span>
      </div>
      <QuotaBar fraction={traffic.fraction} stale={isOffline} />
      <div className="dl-grid is-days">
        {days.map(({ label, text, title }) => (
          <div key={label} className="dl-cell" title={title}>
            <span className="dl-k">{label}</span>
            <NumUnit text={text} />
          </div>
        ))}
      </div>
    </section>
  );
}

function PingCells({ rows, stale }: { rows: readonly PingRow[]; stale: boolean }) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <section className="dl-grid">
      {rows.map((row) => (
        <Cell
          key={row.key}
          label={row.label}
          title={row.label}
          note={
            <>
              丢包 <LossText loss={stale ? null : row.loss} />
            </>
          }
        >
          <Ms value={row.latency} stale={stale} />
          <PingBars buckets={stale ? [] : row.buckets} />
        </Cell>
      ))}
    </section>
  );
}
