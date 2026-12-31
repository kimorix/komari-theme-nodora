import * as React from "react";
import type { ReactNode } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { LAST_KNOWN } from "@/features/nodes/cards/LedgerSections";
import { useStyledCard } from "@/features/nodes/hooks/useStyledCard";
import {
  Bar,
  LossText,
  Ms,
  NameLink,
  PingBars,
  pingRowsOf,
  QuotaBar,
  Spark,
  StaleNote,
  TagChips,
  type PingRow,
  type StyledCardProps,
} from "@/features/nodes/cards/shared";
import {
  Count,
  quotaParts,
  Rate,
  resourceDetail,
  resourcesOf,
  ResourceValue,
  type ReadyCardModel,
} from "@/features/nodes/cards/styledReadings";
import {
  carrierRowLabel,
  isResetSoon,
  type PeakView,
  type QuotaDailyView,
} from "@/features/nodes/model/styledViews";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { formatBytes } from "@/utils/format";
import { useQuotaDaily } from "./useQuotaDaily";
import "@/features/nodes/split/styles/styled-cards-split.css";

/**
 * 分栏摘要 · 清爽风格（设计稿 SA）：对齐网格、去装饰图标。四个分区排成 2×2
 *（资源 / 网络+连接 / 流量额度+今日·峰值·预计剩余 / 网络质量），文字标签代替图标，
 * 今日 / 峰值 / 预计剩余做成右对齐小表。窄屏（手机）单列。
 */
export const SplitSummaryClean = React.memo(function SplitSummaryClean({
  uuid,
  showCosts,
  showTodayTraffic,
}: StyledCardProps) {
  const { model, offline, uptime, cardRef, showConnections } = useStyledCard(uuid);
  const daily = useQuotaDaily(uuid, model, showTodayTraffic);
  if (!model.node) {
    return <div className="sc-card ss-clean is-loading" style={{ minHeight: 480 }} aria-busy />;
  }
  const { node, carrierRoutes, subtitle, isOffline, osName, cardFooterTags } = model;

  return (
    <article ref={cardRef} className={clsx("sc-card ss-clean", isOffline && "is-offline")}>
      <header className="ss-hd">
        <div className="ss-hd-l">
          <div className="ss-title">
            <Flag region={node.region} size={16} />
            <NameLink uuid={uuid} name={node.name} className="ss-name" />
            {offline && <OfflineBadge display={offline} variant="compact" />}
          </div>
          <div className="ss-meta">
            {subtitle && (
              <span className="ss-meta-text" title={subtitle}>
                {subtitle}
              </span>
            )}
            {osName && <span className="ss-meta-text">{osName}</span>}
            <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
          </div>
          {(carrierRoutes.length > 0 || cardFooterTags.length > 0) && (
            <div className="ss-meta">
              <CarrierRouteBadge routes={carrierRoutes} />
              <TagChips tags={cardFooterTags} max={4} />
            </div>
          )}
        </div>
        {uptime && <UptimeBadge uuid={uuid} summary={uptime} />}
      </header>

      {isOffline && <StaleNote uuid={uuid} lastSeen={offline?.lastSeenLabel ?? null} />}

      <div className="ss-grid">
        <ResourceSection model={model} />
        <NetworkSection model={model} showConnections={showConnections} />
        <QuotaSection model={model} daily={daily} />
        <PingSection rows={pingRowsOf(model)} stale={isOffline} />
      </div>

      <SummaryFooter
        model={model}
        showCosts={showCosts}
        todayTrafficUuid={showTodayTraffic ? uuid : null}
      />
    </article>
  );
});

interface SectionProps {
  title: string;
  aside?: ReactNode;
  asideWarn?: boolean;
  children: ReactNode;
}

function Section({ title, aside, asideWarn, children }: SectionProps) {
  return (
    <section className="ss-sec" aria-label={title}>
      <h3 className="ss-h">
        <span className="sc-eyebrow">{title}</span>
        {aside && <span className={clsx("ss-aside", asideWarn && "is-warn")}>{aside}</span>}
      </h3>
      {children}
    </section>
  );
}

function ResourceSection({ model }: { model: ReadyCardModel }) {
  return (
    <Section title="资源" aside={model.isOffline ? LAST_KNOWN : undefined}>
      <div className="ss-res">
        {resourcesOf(model).map((metric) => (
          <div key={metric.key} className="ss-m">
            <span className="ss-k">{metric.label}</span>
            <span className="ss-det">{resourceDetail(metric, "1 分钟")}</span>
            <span className="ss-mv">
              <ResourceValue metric={metric} stale={model.isOffline} />
            </span>
            <Bar fraction={metric.fraction} color={metric.color} stale={model.isOffline} />
          </div>
        ))}
      </div>
    </Section>
  );
}

const DIRECTIONS = {
  up: {
    arrow: "↑",
    arrowClass: "cc-up",
    label: "上行",
    total: "出站累计",
    color: "var(--traffic-up)",
  },
  down: {
    arrow: "↓",
    arrowClass: "cc-dn",
    label: "下行",
    total: "入站累计",
    color: "var(--traffic-down)",
  },
} as const;

type Direction = keyof typeof DIRECTIONS;

function Arrow({ direction }: { direction: Direction }) {
  const { arrow, arrowClass } = DIRECTIONS[direction];
  return <em className={arrowClass}>{arrow}</em>;
}

function NetColumn({ model, direction }: { model: ReadyCardModel; direction: Direction }) {
  const { node, isOffline, trafficTrend } = model;
  const { label, total, color } = DIRECTIONS[direction];
  const isUp = direction === "up";
  return (
    <div className="ss-net-c">
      <span className="ss-net-k">
        <Arrow direction={direction} />
        {label}
      </span>
      <Spark samples={isOffline ? [] : trafficTrend[direction]} color={color} />
      <Rate rate={isUp ? model.upRate : model.downRate} stale={isOffline} className="ss-big" />
      <span className="ss-tot">
        <span>{total}</span>
        <b className="sc-num">{formatBytes(isUp ? node.cumulative.up : node.cumulative.down)}</b>
      </span>
    </div>
  );
}

function NetworkSection({
  model,
  showConnections,
}: {
  model: ReadyCardModel;
  showConnections: boolean;
}) {
  const { node, isOffline } = model;
  return (
    <Section title="网络">
      <div className="ss-net">
        <NetColumn model={model} direction="up" />
        <NetColumn model={model} direction="down" />
      </div>
      {showConnections && (
        <div className="ss-conn">
          <span className="ss-k">连接</span>
          <span className="ss-sp" />
          <span>
            TCP <Count value={node.connectionsTcp} stale={isOffline} />
          </span>
          <span>
            UDP <Count value={node.connectionsUdp} stale={isOffline} />
          </span>
        </div>
      )}
    </Section>
  );
}

function QuotaSection({ model, daily }: { model: ReadyCardModel; daily: QuotaDailyView }) {
  const { traffic, trafficReset, isOffline } = model;
  const { used, limit } = quotaParts(traffic);
  return (
    <Section
      title="流量额度"
      aside={trafficReset ? trafficReset.label : traffic.typeLabel}
      asideWarn={isResetSoon(trafficReset?.label)}
    >
      <div className="ss-quota-h">
        <span>
          剩余 <b className="sc-num">{traffic.remainingLabel}</b>
        </span>
        <span>
          <b className="sc-num ss-dim">{used}</b> / {limit}
        </span>
      </div>
      <QuotaBar fraction={traffic.fraction} stale={isOffline} />
      <div className="ss-qd">
        {daily.showTodayTraffic && (
          <>
            <span className="ss-k">今日</span>
            <TodayValue direction="up" text={daily.todayUp} />
            <TodayValue direction="down" text={daily.todayDown} />
            <span className="ss-k">今日峰值</span>
            <PeakValue direction="up" peak={daily.peakUp} />
            <PeakValue direction="down" peak={daily.peakDown} />
          </>
        )}
        {daily.forecast && (
          <>
            <span className="ss-k">预计剩余</span>
            <span className="ss-qv ss-span2" title={daily.forecast.title}>
              <small className="ss-note">按近 {daily.forecast.sampleDays} 天日均 · 周期结束</small>
              <b className="sc-num">约 {daily.forecast.label}</b>
            </span>
          </>
        )}
      </div>
    </Section>
  );
}

function TodayValue({ direction, text }: { direction: Direction; text: string | null }) {
  return (
    <span className={clsx("ss-qv", !text && "is-muted")}>
      <Arrow direction={direction} />
      <b className="sc-num">{text ?? "—"}</b>
    </span>
  );
}

function PeakValue({ direction, peak }: { direction: Direction; peak: PeakView | null }) {
  return (
    <span className={clsx("ss-qv", (!peak || peak.value === "—") && "is-muted")}>
      <Arrow direction={direction} />
      <b className="sc-num">
        {peak ? peak.value : "—"}
        {peak?.unit && <small>{peak.unit}</small>}
      </b>
      {peak && <time>{peak.at ?? "—"}</time>}
    </span>
  );
}

function PingSection({ rows, stale }: { rows: readonly PingRow[]; stale: boolean }) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <Section title="网络质量" aside={stale ? LAST_KNOWN : undefined}>
      <div className="ss-ping">
        <span className="ss-ph">{rows.length > 1 ? "三网" : ""}</span>
        <span className="ss-ph" />
        <span className="ss-ph is-r">延迟</span>
        <span className="ss-ph is-r">丢包</span>
        {rows.map((row) => (
          <PingLine key={row.key} row={row} stale={stale} />
        ))}
      </div>
    </Section>
  );
}

function PingLine({ row, stale }: { row: PingRow; stale: boolean }) {
  return (
    <>
      <span className="ss-k">{carrierRowLabel(row.label)}</span>
      <PingBars buckets={stale ? [] : row.buckets} />
      <span className="is-r">
        <Ms value={row.latency} stale={stale} />
      </span>
      <span className="is-r">
        <LossText loss={stale ? null : row.loss} />
      </span>
    </>
  );
}

interface SummaryFooterProps {
  model: ReadyCardModel;
  showCosts: boolean;
  /** 显示今日流量按钮的节点；不显示时为 null。 */
  todayTrafficUuid: string | null;
}

function SummaryFooter({ model, showCosts, todayTrafficUuid }: SummaryFooterProps) {
  const { renewalPrice, uptime, expire, expireColor, isOffline } = model;
  return (
    <footer className="ss-ft">
      {showCosts && renewalPrice && <b className="ss-price">{renewalPrice}</b>}
      {!isOffline && (
        <span>
          在线 <b>{uptime.value}</b> {uptime.unit}
        </span>
      )}
      <span>
        到期 <b style={{ color: expireColor }}>{expire.value}</b> {expire.unit}
      </span>
      <span className="ss-sp" />
      {todayTrafficUuid && <NodeTodayTrafficPopover uuid={todayTrafficUuid} />}
    </footer>
  );
}
