import "./styled-cards-entry";
import { memo } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { formatBytes } from "@/utils/format";
import { latencyHeatColor } from "@/features/nodes/model/metricTone";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { expireBadgeLabel } from "./nodeCardShared";
import { Bar, carrierShort, LossText, NameLink, Pct, pingRowsOf, QuotaBar, TagChips, useStyledCard, worstLoss } from "./shared";
import { NumUnit } from "./cleanShared";

/**
 * 小卡 · 清爽风格（设计稿 CA）：保留经典小卡的结构，指标前的图标改成文字标签，
 * 速率 / 累计 / 续费收进一排三格磁贴，三网压成一行。小卡的三个开关（累计、续费、在线时长）照常生效。
 */
export const CompactCardClean = memo(function CompactCardClean({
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
    return <div className="sc-card sc-compact is-loading" style={{ minHeight: 300 }} aria-busy />;
  }
  const { node, traffic, cumulativeLabel, trafficReset, carrierRoutes, compactFooterTags, subtitle, expire, expireColor, uptime: onlineFor, renewalPrice, loadFraction, upRate, downRate, isOffline } = model;
  const stale = isOffline;
  const rows = pingRowsOf(model);
  const loss = worstLoss(rows);
  // 与经典小卡同一口径：设置未就绪前按关处理，避免首屏闪一下再收起。
  const ready = themeSettings.isReady;
  const showTotal = ready && themeSettings.compactShowTrafficTotal;
  const showBilling = ready && themeSettings.compactShowBilling && showCosts;
  // 离线时“在线 N 天”是误导，经典小卡同样不显示。
  const showOnline = ready && themeSettings.compactShowUptime && !isOffline;
  // 续费磁贴关掉时，到期提示（≤30 天）放到标签行，信息不丢（经典小卡同样做法）。
  const expireChip = !showBilling && themeSettings.compactShowBilling ? expireBadgeLabel(expire) : null;
  const [used, limit] = traffic.detail.split(" / ");

  return (
    <article ref={cardRef} className={clsx("sc-card sc-compact", isOffline && "is-offline")}>
      <header className="cc-hd">
        <Flag region={node.region} size={15} />
        <NameLink uuid={uuid} name={node.name} />
        {offline && <OfflineBadge display={offline} variant="compact" />}
        <span className="cc-hd-sp" />
        {uptime && <UptimeBadge uuid={uuid} summary={uptime} density="compact" />}
      </header>
      <div className="cc-chips">
        {subtitle && <span className="cc-sub" title={subtitle}>{subtitle}</span>}
        {expireChip && (
          <span className="cc-expire" style={{ color: expireColor }} title={`到期：${expireChip}`}>
            {expireChip}
          </span>
        )}
        <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
        <CarrierRouteBadge routes={carrierRoutes} />
        <TagChips tags={compactFooterTags} max={3} />
      </div>

      <div className="cc-res">
        <Metric label="CPU" small={`${node.cpu_cores || 0} 核`} value={node.cpuPct} fraction={node.cpuPct / 100} color="var(--progress-cpu)" stale={stale} />
        <Metric label="内存" small={formatBytes(node.ramTotal)} value={node.ramPct} fraction={node.ramPct / 100} color="var(--progress-memory)" stale={stale} />
        <Metric label="磁盘" small={formatBytes(node.diskTotal)} value={node.diskPct} fraction={node.diskPct / 100} color="var(--progress-disk)" stale={stale} />
        <div className="cc-m">
          <span className="cc-k">负载</span>
          <b className={clsx("sc-num", stale && "is-stale")}>{node.load1.toFixed(2)}</b>
          <Bar fraction={loadFraction} color="var(--progress-load)" stale={stale} />
        </div>
      </div>

      <div className={clsx("cc-tiles", !showTotal && "no-total", !showBilling && "no-billing")}>
        <div className="cc-tile">
          <span className="cc-cap">实时速率</span>
          <span className="cc-ln"><span className="cc-up" aria-label="上行">↑</span>{stale ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{upRate.value}<small>{upRate.unit}</small></b>}</span>
          <span className="cc-ln"><span className="cc-dn" aria-label="下行">↓</span>{stale ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{downRate.value}<small>{downRate.unit}</small></b>}</span>
        </div>
        {showTotal && (
          <div className="cc-tile">
            <span className="cc-cap">累计</span>
            <span className="cc-ln"><span>出</span><NumUnit text={formatBytes(node.cumulativeUp)} /></span>
            <span className="cc-ln"><span>入</span><NumUnit text={formatBytes(node.cumulativeDown)} /></span>
          </div>
        )}
        {showBilling ? (
          <div className="cc-tile">
            <span className="cc-cap">续费</span>
            <span className="cc-ln"><span>价</span><b className="sc-num">{renewalPrice ?? "—"}</b></span>
            <span className="cc-ln"><span>到期</span><b className="sc-num" style={{ color: expireColor }}>{expire.value}<small>{expire.unit}</small></b></span>
          </div>
        ) : showConnections ? (
          <div className="cc-tile">
            <span className="cc-cap">连接</span>
            <span className="cc-ln"><span>TCP</span><b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsTcp.toLocaleString()}</b></span>
            <span className="cc-ln"><span>UDP</span><b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsUdp.toLocaleString()}</b></span>
          </div>
        ) : null}
      </div>
      {showConnections && showBilling && (
        <div className="cc-conn">
          连接 <b className={clsx("sc-num", stale && "is-stale")}>TCP {node.connectionsTcp.toLocaleString()}</b> · <b className={clsx("sc-num", stale && "is-stale")}>UDP {node.connectionsUdp.toLocaleString()}</b>
        </div>
      )}

      <div className="cc-q">
        <div className="cc-q-h">
          {/* 无上限不写“剩余 ∞”（与经典一致）。 */}
          <span className="cc-kv">今日 <NumUnit text={todayLabel ?? "—"} /><span className="cc-sep">·</span>剩余 <NumUnit text={traffic.remainingLabel} />{showTotal && <><span className="cc-sep">·</span>累计 <NumUnit text={cumulativeLabel} /></>}</span>
          {showOnline && <span className="cc-kv">在线 <b className="sc-num">{onlineFor.value}<small>{onlineFor.unit}</small></b></span>}
        </div>
        <QuotaBar fraction={traffic.fraction} stale={stale} />
        <div className="cc-q-h is-sub">
          <span>
            {`${used} / ${limit}`}
            {trafficReset && <> · {trafficReset.label}</>}
          </span>
        </div>
      </div>

      <div className="cc-ping">
        {rows.length > 0 ? (
          <>
            <span className="cc-k">{rows.length === 3 ? "三网" : "延迟"}</span>
            {rows.map((row) => (
              <span key={row.key} className="cc-ping-it" title={row.label}>
                <span className="sc-lat-dot" style={{ background: stale ? "var(--progress-bg)" : latencyHeatColor(row.latency) }} aria-hidden />
                {rows.length === 3 && <span className="cc-k">{carrierShort(row.label)}</span>}
                <b className="sc-num">{stale || row.latency == null ? "—" : Math.round(row.latency)}</b>
              </span>
            ))}
            {/* 全是 “—” 时（离线或无数据）不挂单位，避免出现 “— ms”。 */}
            {!stale && rows.some((row) => row.latency != null) && <span className="cc-k">ms</span>}
            <span className="cc-hd-sp" />
            <span className="cc-k">丢包</span>
            <LossText loss={stale ? null : (loss?.loss ?? (rows[0]?.loss ?? null))} />
          </>
        ) : (
          <span className="cc-hd-sp" />
        )}
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={14} />}
      </div>
    </article>
  );
});

function Metric({
  label,
  small,
  value,
  fraction,
  color,
  stale,
}: {
  label: string;
  small: string;
  value: number;
  fraction: number;
  color: string;
  stale: boolean;
}) {
  return (
    <div className="cc-m">
      <span className="cc-k">
        {label}
        <small>{small}</small>
      </span>
      <Pct value={value} stale={stale} />
      <Bar fraction={fraction} color={color} stale={stale} />
    </div>
  );
}
