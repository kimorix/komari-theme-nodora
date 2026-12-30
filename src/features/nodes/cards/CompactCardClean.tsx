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
import { formatBytes } from "@/utils/format";
import { NumUnit } from "./cleanShared";
import { QuotaBlock } from "./QuotaBlock";
import { expireBadgeLabel } from "./nodeCardShared";
import {
  Bar,
  carrierShort,
  LossText,
  NameLink,
  pingRowsOf,
  TagChips,
  useStyledCard,
  type PingRow,
  type StyledCardProps,
} from "./shared";
import {
  compactSwitches,
  Count,
  LatencyDot,
  Rate,
  Reading,
  resourcesOf,
  ResourceValue,
  summaryLoss,
  type ReadyCardModel,
} from "./styledReadings";

type CompactSwitches = ReturnType<typeof compactSwitches>;

/**
 * 小卡 · 清爽风格（设计稿 CA）：保留经典小卡的结构，指标前的图标改成文字标签，
 * 速率 / 累计 / 续费收进一排三格磁贴，三网压成一行。小卡的三个开关（累计、续费、在线时长）照常生效。
 */
export const CompactCardClean = React.memo(function CompactCardClean({
  uuid,
  showTodayTraffic,
  showCosts,
}: StyledCardProps) {
  const { themeSettings, model, offline, uptime, cardRef, todayLabel, showConnections } =
    useStyledCard(uuid);
  const yesterdayStat = useNodeYesterdayTraffic(uuid, showTodayTraffic);
  if (!model.node) {
    return <div className="sc-card sc-compact is-loading" style={{ minHeight: 300 }} aria-busy />;
  }
  const { node, isOffline, subtitle, expireColor } = model;
  const switches = compactSwitches(themeSettings, showCosts, isOffline);
  // 续费磁贴关掉时，到期提示（≤30 天）放到标签行，信息不丢（经典小卡同样做法）。
  const expireChip =
    !switches.showBilling && themeSettings.compactShowBilling
      ? expireBadgeLabel(model.expire)
      : null;

  return (
    <article ref={cardRef} className={clsx("sc-card sc-compact", isOffline && "is-offline")}>
      <header className="cc-hd">
        <Flag region={node.region} size={15} />
        <NameLink uuid={uuid} name={node.name} />
        {offline && <OfflineBadge display={offline} variant="compact" />}
        <span className="cc-hd-sp" />
        {switches.showOnline && (
          <span className="cc-online">
            在线 <Reading {...model.uptime} />
          </span>
        )}
        {uptime && <UptimeBadge uuid={uuid} summary={uptime} density="compact" />}
      </header>
      <div className="cc-chips">
        {subtitle && (
          <span className="cc-sub" title={subtitle}>
            {subtitle}
          </span>
        )}
        {expireChip && (
          <span className="cc-expire" style={{ color: expireColor }} title={`到期：${expireChip}`}>
            {expireChip}
          </span>
        )}
        <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
        <CarrierRouteBadge routes={model.carrierRoutes} />
        <TagChips tags={model.compactFooterTags} max={3} />
      </div>

      <div className="cc-res">
        {resourcesOf(model).map((metric) => (
          <div key={metric.key} className="cc-m">
            <span className="cc-k">
              {metric.label}
              {metric.total && <small>{metric.total}</small>}
            </span>
            <ResourceValue metric={metric} stale={isOffline} />
            <Bar fraction={metric.fraction} color={metric.color} stale={isOffline} />
          </div>
        ))}
      </div>

      <Tiles model={model} switches={switches} showConnections={showConnections} />
      <QuotaBlock
        model={model}
        todayLabel={todayLabel}
        yesterday={showTodayTraffic ? yesterdayUsage(yesterdayStat) : null}
        showTotal={switches.showTotal}
      />

      <div className="cc-ping">
        <PingSummary rows={pingRowsOf(model)} stale={isOffline} />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={14} />}
      </div>
    </article>
  );
});

interface TilesProps {
  model: ReadyCardModel;
  switches: CompactSwitches;
  showConnections: boolean;
}

/** 速率、累计、续费、连接；关掉的格子不占位。 */
function Tiles({ model, switches, showConnections }: TilesProps) {
  const { node, isOffline, upRate, downRate } = model;
  const { showTotal, showBilling } = switches;
  return (
    <div className="cc-tiles">
      <div className="cc-tile">
        <span className="cc-cap">实时速率</span>
        <span className="cc-ln">
          <span className="cc-up" aria-label="上行">
            ↑
          </span>
          <Rate rate={upRate} stale={isOffline} />
        </span>
        <span className="cc-ln">
          <span className="cc-dn" aria-label="下行">
            ↓
          </span>
          <Rate rate={downRate} stale={isOffline} />
        </span>
      </div>
      {showTotal && (
        <div className="cc-tile">
          <span className="cc-cap">累计</span>
          <span className="cc-ln">
            <span>出</span>
            <NumUnit text={formatBytes(node.cumulativeUp)} />
          </span>
          <span className="cc-ln">
            <span>入</span>
            <NumUnit text={formatBytes(node.cumulativeDown)} />
          </span>
        </div>
      )}
      {showBilling && (
        <div className="cc-tile">
          <span className="cc-cap">续费</span>
          <span className="cc-ln">
            <span>价</span>
            <b className="sc-num">{model.renewalPrice ?? "—"}</b>
          </span>
          <span className="cc-ln">
            <span>到期</span>
            <b className="sc-num" style={{ color: model.expireColor }}>
              {model.expire.value}
              <small>{model.expire.unit}</small>
            </b>
          </span>
        </div>
      )}
      {showConnections && (
        <div className="cc-tile">
          <span className="cc-cap">连接</span>
          <span className="cc-ln">
            <span>TCP</span>
            <Count value={node.connectionsTcp} stale={isOffline} />
          </span>
          <span className="cc-ln">
            <span>UDP</span>
            <Count value={node.connectionsUdp} stale={isOffline} />
          </span>
        </div>
      )}
    </div>
  );
}

/** 三网（或单条延迟）压成一行：每条线一个数字，末尾是最重的丢包。 */
function PingSummary({ rows, stale }: { rows: readonly PingRow[]; stale: boolean }) {
  if (rows.length === 0) {
    return <span className="cc-hd-sp" />;
  }
  const multi = rows.length > 1;
  return (
    <>
      <span className="cc-k">{multi ? "三网" : "延迟"}</span>
      {rows.map((row) => (
        <span key={row.key} className="cc-ping-it" title={row.label}>
          <LatencyDot latency={row.latency} stale={stale} />
          {multi && <span className="cc-k">{carrierShort(row.label)}</span>}
          <b className="sc-num">
            {stale || row.latency == null ? "—" : Math.round(row.latency)}
          </b>
        </span>
      ))}
      {/* 全是 “—” 时（离线或无数据）不挂单位，避免出现 “— ms”。 */}
      {!stale && rows.some((row) => row.latency != null) && <span className="cc-k">ms</span>}
      <span className="cc-hd-sp" />
      <span className="cc-k">丢包</span>
      <LossText loss={summaryLoss(rows, stale)} />
    </>
  );
}
