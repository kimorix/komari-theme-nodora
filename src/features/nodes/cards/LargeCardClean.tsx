import "./styled-cards-entry";
import * as React from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { useNodeYesterdayTraffic } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { yesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { formatBytes, type ByteRateDisplay } from "@/utils/format";
import type { TrafficTrendSample } from "@/types/komari";
import { NumUnit } from "./cleanShared";
import { QuotaBlock } from "./QuotaBlock";
import {
  Bar,
  LossText,
  Ms,
  NameLink,
  PingBars,
  pingRowsOf,
  Spark,
  StaleNote,
  TagChips,
  useStyledCard,
  type PingRow,
  type StyledCardProps,
} from "./shared";
import {
  Count,
  Rate,
  Reading,
  resourceDetail,
  resourcesOf,
  ResourceValue,
} from "./styledReadings";

/**
 * 大卡 · 清爽风格（设计稿 LA“稳健改良”）：保留经典大卡的分区顺序（身份 → 资源 → 网络 → 流量额度 →
 * 三网 → 续费/在线），去掉装饰图标、对齐网格，三网做成“名称 | 走势 | 延迟 | 丢包”的小表。
 * 手机端（≤720px）24h 按钮从标题右侧下沉到独立一行，资源 / 网络仍是两列但收紧明细，见 styled-cards-clean.css。
 */
export const LargeCardClean = React.memo(function LargeCardClean({
  uuid,
  showTodayTraffic,
  showCosts,
}: StyledCardProps) {
  const { model, offline, uptime, cardRef, todayLabel, showConnections } = useStyledCard(uuid);
  const yesterdayStat = useNodeYesterdayTraffic(uuid, showTodayTraffic);
  if (!model.node) {
    return <div className="sc-card lc-large is-loading" style={{ minHeight: 470 }} aria-busy />;
  }
  const { node, isOffline, subtitle, osName, carrierRoutes, cardFooterTags } = model;

  return (
    <article ref={cardRef} className={clsx("sc-card lc-large", isOffline && "is-offline")}>
      <header className="lc-hd">
        <div className="lc-title">
          <Flag region={node.region} size={15} />
          <NameLink uuid={uuid} name={node.name} />
          {offline && <OfflineBadge display={offline} variant="compact" />}
        </div>
        {uptime && (
          <div className="lc-uptime">
            <UptimeBadge uuid={uuid} summary={uptime} density="default" />
          </div>
        )}
        <div className="lc-meta">
          {subtitle && (
            <span className="lc-meta-text" title={subtitle}>
              {subtitle}
            </span>
          )}
          {osName && <span className="lc-meta-text">{osName}</span>}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
        </div>
        {(carrierRoutes.length > 0 || cardFooterTags.length > 0) && (
          <div className="lc-chips">
            <CarrierRouteBadge routes={carrierRoutes} />
            <TagChips tags={cardFooterTags} max={3} />
          </div>
        )}
      </header>

      {isOffline && <StaleNote uuid={uuid} lastSeen={offline?.lastSeenLabel ?? null} />}

      <div className="lc-res">
        {resourcesOf(model).map((metric) => {
          const detail = resourceDetail(metric, "1 分钟");
          return (
            <div key={metric.key} className="lc-m">
              <span className="lc-k">{metric.label}</span>
              <span className="lc-det" title={detail}>
                {detail}
              </span>
              <span className="lc-v">
                <ResourceValue metric={metric} stale={isOffline} />
              </span>
              <Bar fraction={metric.fraction} color={metric.color} stale={isOffline} />
            </div>
          );
        })}
      </div>

      <div className="lc-net">
        <NetColumn
          direction="up"
          rate={model.upRate}
          samples={model.trafficTrend.up}
          total={node.cumulativeUp}
          stale={isOffline}
        />
        <NetColumn
          direction="down"
          rate={model.downRate}
          samples={model.trafficTrend.down}
          total={node.cumulativeDown}
          stale={isOffline}
        />
        {showConnections && (
          <>
            <span className="lc-tot">
              TCP 连接
              <Count value={node.connectionsTcp} stale={isOffline} />
            </span>
            <span className="lc-tot">
              UDP 连接
              <Count value={node.connectionsUdp} stale={isOffline} />
            </span>
          </>
        )}
      </div>

      <div className="lc-quota">
        <QuotaBlock
          model={model}
          todayLabel={todayLabel}
          yesterday={showTodayTraffic ? yesterdayUsage(yesterdayStat) : null}
        />
      </div>
      <PingTable rows={pingRowsOf(model)} stale={isOffline} />

      <footer className="lc-ft">
        {showCosts && model.renewalPrice && (
          <b className="sc-num lc-price">{model.renewalPrice}</b>
        )}
        {/* 离线时“在线 N 天”是误导：显示 —（设计稿 LA 离线卡同样处理）。 */}
        <span>
          在线{" "}
          {isOffline ? <Reading value="—" unit="" /> : <Reading {...model.uptime} />}
        </span>
        <span>
          到期{" "}
          <b className="sc-num" style={{ color: model.expireColor }}>
            {model.expire.value}
            <small>{model.expire.unit}</small>
          </b>
        </span>
        <span className="lc-sp" />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={14} />}
      </footer>
    </article>
  );
});

const DIRECTIONS = {
  up: { arrow: "↑", arrowClass: "cc-up", label: "上行", total: "出站累计", color: "var(--traffic-up)" },
  down: {
    arrow: "↓",
    arrowClass: "cc-dn",
    label: "下行",
    total: "入站累计",
    color: "var(--traffic-down)",
  },
} as const;

interface NetColumnProps {
  direction: keyof typeof DIRECTIONS;
  rate: ByteRateDisplay;
  samples: readonly TrafficTrendSample[];
  total: number;
  stale: boolean;
}

function NetColumn({ direction, rate, samples, total, stale }: NetColumnProps) {
  const copy = DIRECTIONS[direction];
  return (
    <div className="lc-net-c">
      <span className="lc-k">
        <span className={copy.arrowClass} aria-hidden>
          {copy.arrow}
        </span>
        {copy.label}
      </span>
      <Spark samples={stale ? [] : samples} color={copy.color} />
      <Rate rate={rate} stale={stale} className="lc-rate" />
      <span className="lc-tot">
        {copy.total}
        <NumUnit text={formatBytes(total)} />
      </span>
    </div>
  );
}

function PingTable({ rows, stale }: { rows: readonly PingRow[]; stale: boolean }) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <div className="lc-ping">
      <span className="lc-ph">{rows.length > 1 ? "三网" : "网络"}</span>
      <span className="lc-ph">近期走势</span>
      <span className="lc-ph is-r">延迟</span>
      <span className="lc-ph is-r">丢包</span>
      {rows.map((row) => (
        <PingTableRow key={row.key} row={row} stale={stale} />
      ))}
    </div>
  );
}

function PingTableRow({ row, stale }: { row: PingRow; stale: boolean }) {
  return (
    <>
      <span className="lc-k lc-pn" title={row.label}>
        {row.label}
      </span>
      <PingBars buckets={stale ? [] : row.buckets} />
      <span className="lc-pv">
        <Ms value={row.latency} stale={stale} />
      </span>
      <span className="lc-pv">
        <LossText loss={stale ? null : row.loss} />
      </span>
    </>
  );
}
