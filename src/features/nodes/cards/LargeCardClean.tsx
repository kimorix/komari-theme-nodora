import "./styled-cards-entry";
import { memo, type ReactNode } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { formatBytes } from "@/utils/format";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import { isResetSoon } from "@/features/nodes/model/styledViews";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import {
  Bar,
  LossText,
  Ms,
  NameLink,
  Pct,
  PingBars,
  pingRowsOf,
  QuotaBar,
  Spark,
  StaleNote,
  TagChips,
  useStyledCard,
} from "./shared";
import { NumUnit } from "./cleanShared";

/**
 * 大卡 · 清爽风格（设计稿 LA“稳健改良”）：保留经典大卡的分区顺序（身份 → 资源 → 网络 → 流量额度 →
 * 三网 → 续费/在线），去掉装饰图标、对齐网格，三网做成“名称 | 走势 | 延迟 | 丢包”的小表。
 * 手机端（≤720px）24h 按钮从标题右侧下沉到独立一行，资源 / 网络仍是两列但收紧明细，见 styled-cards-clean2.css。
 */
export const LargeCardClean = memo(function LargeCardClean({
  uuid,
  showTodayTraffic,
  showCosts,
}: {
  uuid: string;
  showTodayTraffic: boolean;
  showCosts: boolean;
}) {
  const { model, offline, uptime, cardRef, todayLabel, showConnections } = useStyledCard(uuid);
  if (!model.node) {
    return <div className="sc-card lc-large is-loading" style={{ minHeight: 470 }} aria-busy />;
  }
  const { node, traffic, cumulativeLabel, trafficReset, trafficTrend, carrierRoutes, subtitle, expire, expireColor, uptime: onlineFor, renewalPrice, loadFraction, upRate, downRate, isOffline, osName, cardFooterTags } = model;
  const stale = isOffline;
  const rows = pingRowsOf(model);
  const multi = rows.length === HOMEPAGE_MULTI_PING_TASK_COUNT;
  const [used, limit] = traffic.detail.split(" / ");
  const resetSoon = isResetSoon(trafficReset?.label);
  const stack = [node.ipv4 ? "V4" : null, node.ipv6 ? "V6" : null].some(Boolean);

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
          {subtitle && <span className="lc-meta-text" title={subtitle}>{subtitle}</span>}
          {osName && <span className="lc-meta-text">{osName}</span>}
          {stack && <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />}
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
        <Metric label="CPU" detail={`${node.cpu_cores || 0} 核`} fraction={node.cpuPct / 100} color="var(--progress-cpu)" stale={stale}>
          <Pct value={node.cpuPct} stale={stale} />
        </Metric>
        <Metric label="内存" detail={`${formatBytes(node.ramUsed)} / ${formatBytes(node.ramTotal)}`} fraction={node.ramPct / 100} color="var(--progress-memory)" stale={stale}>
          <Pct value={node.ramPct} stale={stale} />
        </Metric>
        <Metric label="磁盘" detail={`${formatBytes(node.diskUsed)} / ${formatBytes(node.diskTotal)}`} fraction={node.diskPct / 100} color="var(--progress-disk)" stale={stale}>
          <Pct value={node.diskPct} stale={stale} />
        </Metric>
        <Metric label="负载" detail="1 分钟" fraction={loadFraction} color="var(--progress-load)" stale={stale}>
          <b className={clsx("sc-num", stale && "is-stale")}>{node.load1.toFixed(2)}</b>
        </Metric>
      </div>

      <div className="lc-net">
        <div className="lc-net-c">
          <span className="lc-k"><span className="cc-up" aria-hidden>↑</span>上行</span>
          <Spark samples={stale ? [] : trafficTrend.up} color="var(--traffic-up)" />
          {stale ? <b className="sc-num is-muted lc-rate">—</b> : <b className="sc-num lc-rate">{upRate.value}<small>{upRate.unit}</small></b>}
          <span className="lc-tot">出站累计<NumUnit text={formatBytes(node.cumulativeUp)} /></span>
        </div>
        <div className="lc-net-c">
          <span className="lc-k"><span className="cc-dn" aria-hidden>↓</span>下行</span>
          <Spark samples={stale ? [] : trafficTrend.down} color="var(--traffic-down)" />
          {stale ? <b className="sc-num is-muted lc-rate">—</b> : <b className="sc-num lc-rate">{downRate.value}<small>{downRate.unit}</small></b>}
          <span className="lc-tot">入站累计<NumUnit text={formatBytes(node.cumulativeDown)} /></span>
        </div>
        {showConnections && (
          <div className="lc-conn">
            <span>连接</span>
            <span>TCP <b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsTcp.toLocaleString()}</b></span>
            <span>UDP <b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsUdp.toLocaleString()}</b></span>
          </div>
        )}
      </div>

      <div className="lc-quota">
        {/* 两段各自可收缩：窄卡上右段整体换到下一行，而不是把左段挤没。 */}
        <div className="lc-quota-h">
          <span className="lc-quota-l">
            今日 <NumUnit text={todayLabel ?? "—"} /><span className="lc-sep">·</span>剩余 <NumUnit text={traffic.remainingLabel} /><span className="lc-sep">·</span>累计 <NumUnit text={cumulativeLabel} />
          </span>
          <span className="lc-quota-r" title={traffic.detail}>
            <b className="lc-used" style={traffic.fraction >= 0.85 ? { color: "var(--ink-warn)" } : undefined}>{used}</b>
            {" / "}
            {limit}
            {trafficReset ? (
              <>
                {" · "}
                <span className={clsx(resetSoon && "is-warn")}>{trafficReset.label}</span>
              </>
            ) : (
              <> · {traffic.typeLabel}</>
            )}
          </span>
        </div>
        <QuotaBar fraction={traffic.fraction} stale={stale} />
      </div>

      {rows.length > 0 && (
        <div className="lc-ping">
          <span className="lc-ph">{multi ? "三网" : "网络"}</span>
          <span className="lc-ph">近期走势</span>
          <span className="lc-ph is-r">延迟</span>
          <span className="lc-ph is-r">丢包</span>
          {rows.map((row) => (
            <PingRowCells key={row.key} label={row.label} latency={row.latency} loss={row.loss} buckets={row.buckets} stale={stale} />
          ))}
        </div>
      )}

      <footer className="lc-ft">
        {showCosts && renewalPrice && <b className="sc-num lc-price">{renewalPrice}</b>}
        {/* 离线时“在线 N 天”是误导：显示 —（设计稿 LA 离线卡同样处理）。 */}
        <span>在线 {isOffline ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{onlineFor.value}<small>{onlineFor.unit}</small></b>}</span>
        <span>
          到期 <b className="sc-num" style={{ color: expireColor }}>{expire.value}<small>{expire.unit}</small></b>
        </span>
        <span className="lc-sp" />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={14} />}
      </footer>
    </article>
  );
});

function Metric({
  label,
  detail,
  fraction,
  color,
  stale,
  children,
}: {
  label: string;
  detail: string;
  fraction: number;
  color: string;
  stale: boolean;
  children: ReactNode;
}) {
  return (
    <div className="lc-m">
      <span className="lc-k">{label}</span>
      <span className="lc-det" title={detail}>{detail}</span>
      <span className="lc-v">{children}</span>
      <Bar fraction={fraction} color={color} stale={stale} />
    </div>
  );
}

function PingRowCells({
  label,
  latency,
  loss,
  buckets,
  stale,
}: {
  label: string;
  latency: number | null;
  loss: number | null;
  buckets: Parameters<typeof PingBars>[0]["buckets"];
  stale: boolean;
}) {
  return (
    <>
      <span className="lc-k lc-pn" title={label}>{label}</span>
      <PingBars buckets={stale ? [] : buckets} />
      <span className="lc-pv"><Ms value={latency} stale={stale} /></span>
      <span className="lc-pv"><LossText loss={stale ? null : loss} /></span>
    </>
  );
}
