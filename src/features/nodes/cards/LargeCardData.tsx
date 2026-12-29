import "./styled-cards-entry";
import { memo } from "react";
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
  SectionHead,
  Spark,
  StaleNote,
  StatusDot,
  TagChips,
  useStyledCard,
  worstLoss,
} from "./shared";

/**
 * 大卡 · 数据风格（设计稿 LB“账本式”）：整卡共用一条四列网格（标签 | 条 / 折线 | 读数 | 明细），
 * 所有数字竖向对齐。可点的只有节点名、24h 按钮、今日流量按钮（与经典同一组件）。
 * 每个指标包一层 .sd-row：桌面是 display: contents（四个格子仍挂在整段的共享网格上）；
 * 手机 <640px 变成两行——上行“名称 · 数值 · 次要信息”，下行条 / 折线 / 三网柱占满整宽。
 */
export const LargeCardData = memo(function LargeCardData({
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
    return <div className="sc-card sd-large is-loading" style={{ minHeight: 470 }} aria-busy />;
  }
  const { node, traffic, cumulativeLabel, trafficReset, trafficTrend, carrierRoutes, subtitle, expire, expireColor, uptime: onlineFor, renewalPrice, loadFraction, upRate, downRate, isOffline, osName, cardFooterTags } = model;
  const stale = isOffline;
  const rows = pingRowsOf(model);
  const loss = worstLoss(rows);
  const multi = rows.length === HOMEPAGE_MULTI_PING_TASK_COUNT;
  const resetSoon = isResetSoon(trafficReset?.label);

  return (
    <article ref={cardRef} className={clsx("sc-card sd-large", isOffline && "is-offline", multi && "has-multi")}>
      <header className="sd-hd">
        <div className="sd-title">
          <StatusDot offline={isOffline} />
          <Flag region={node.region} size={15} />
          <NameLink uuid={uuid} name={node.name} />
          {offline && <OfflineBadge display={offline} variant="compact" />}
        </div>
        <div className="sd-actions">
          {uptime && <UptimeBadge uuid={uuid} summary={uptime} density={offline ? "compact" : "default"} />}
          {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} />}
        </div>
        <div className="sd-meta">
          {subtitle && <span className="sd-meta-text" title={subtitle}>{subtitle}</span>}
          {osName && <span className="sd-meta-text">{osName}</span>}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
          <CarrierRouteBadge routes={carrierRoutes} />
          <TagChips tags={cardFooterTags} max={3} />
        </div>
      </header>

      {isOffline && <StaleNote uuid={uuid} lastSeen={offline?.lastSeenLabel ?? null} />}

      <SectionHead title="资源" aside={stale ? "最后已知值" : undefined} />
      <div className="sd-rows">
        <div className="sd-row">
          <span className="sd-k">CPU</span>
          <Bar fraction={node.cpuPct / 100} color="var(--progress-cpu)" stale={stale} />
          <span className="sd-v"><Pct value={node.cpuPct} stale={stale} /></span>
          <span className="sd-d"><b>{node.cpu_cores || 0}</b> 核</span>
        </div>

        <div className="sd-row">
          <span className="sd-k">内存</span>
          <Bar fraction={node.ramPct / 100} color="var(--progress-memory)" stale={stale} />
          <span className="sd-v"><Pct value={node.ramPct} stale={stale} /></span>
          <span className="sd-d"><b>{formatBytes(node.ramUsed)}</b> / {formatBytes(node.ramTotal)}</span>
        </div>

        <div className="sd-row">
          <span className="sd-k">磁盘</span>
          <Bar fraction={node.diskPct / 100} color="var(--progress-disk)" stale={stale} />
          <span className="sd-v"><Pct value={node.diskPct} stale={stale} /></span>
          <span className="sd-d"><b>{formatBytes(node.diskUsed)}</b> / {formatBytes(node.diskTotal)}</span>
        </div>

        <div className="sd-row">
          <span className="sd-k">负载</span>
          <Bar fraction={loadFraction} color="var(--progress-load)" stale={stale} />
          <span className="sd-v"><b className={clsx("sc-num", stale && "is-stale")}>{node.load1.toFixed(2)}</b></span>
          <span className="sd-d">1 分钟均值</span>
        </div>
      </div>

      <SectionHead title="网络" />
      <div className="sd-rows">
        <div className="sd-row">
          <span className="sd-k">上行</span>
          <Spark samples={trafficTrend.up} color="var(--traffic-up)" />
          <span className="sd-v">{stale ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{upRate.value}<small>{upRate.unit}</small></b>}</span>
          <span className="sd-d">出站 <b>{formatBytes(node.trafficUp)}</b></span>
        </div>

        <div className="sd-row">
          <span className="sd-k">下行</span>
          <Spark samples={trafficTrend.down} color="var(--traffic-down)" />
          <span className="sd-v">{stale ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{downRate.value}<small>{downRate.unit}</small></b>}</span>
          <span className="sd-d">入站 <b>{formatBytes(node.trafficDown)}</b></span>
        </div>

        {showConnections && (
          <div className="sd-row is-text">
            <span className="sd-k">连接</span>
            <span className="sd-g-none" aria-hidden />
            <span className="sd-v"><b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsTcp.toLocaleString()}<small>TCP</small></b></span>
            <span className="sd-d">UDP <b>{node.connectionsUdp.toLocaleString()}</b></span>
          </div>
        )}
      </div>

      <SectionHead
        title="流量额度"
        aside={trafficReset ? trafficReset.label : traffic.typeLabel}
        asideTone={resetSoon ? "warn" : undefined}
      />
      <div className="sd-rows">
        <div className="sd-row">
          <span className="sd-k">本期</span>
          <QuotaBar fraction={traffic.fraction} stale={stale} />
          <span className="sd-v sd-v-wide" title={traffic.detail}>
            <b className="sc-num" style={traffic.fraction >= 0.85 ? { color: "var(--ink-warn)" } : undefined}>
              {traffic.detail.split(" / ")[0]}
            </b>
          </span>
          <span className="sd-d">/ {traffic.detail.split(" / ")[1]}</span>
        </div>
        <div className="sd-full">
          <span>今日 <b>{todayLabel ?? "—"}</b></span>
          <span>剩余 <b>{traffic.remainingLabel}</b></span>
          <span>累计 <b>{cumulativeLabel}</b></span>
        </div>
      </div>

      {rows.length > 0 && (
        <>
          <SectionHead
            title={multi ? "三网" : "网络质量"}
            aside={loss && (loss.loss ?? 0) > 0 ? `${multi ? loss.label : ""}丢包 ${(loss.loss ?? 0).toFixed(1)}%` : undefined}
            asideTone={loss && (loss.loss ?? 0) >= 1 ? "warn" : undefined}
          />
          <div className="sd-rows">
            {rows.map((row) => (
              <PingRowCells key={row.key} label={row.label} latency={row.latency} loss={row.loss} buckets={row.buckets} stale={stale} />
            ))}
          </div>
        </>
      )}

      <footer className="sd-ft">
        {showCosts && renewalPrice && (
          <>
            <b>{renewalPrice}</b>
            <span className="sd-dotsep">·</span>
          </>
        )}
        <span>在线 <b>{onlineFor.value}</b> {onlineFor.unit}</span>
        <span className="sd-dotsep">·</span>
        <span>
          到期 <b style={{ color: expireColor }}>{expire.value}</b> {expire.unit}
        </span>
      </footer>
    </article>
  );
});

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
    <div className="sd-row">
      <span className="sd-k" title={label}>{label}</span>
      <PingBars buckets={stale ? [] : buckets} />
      <span className="sd-v"><Ms value={latency} stale={stale} /></span>
      <span className="sd-d">丢包 <LossText loss={stale ? null : loss} /></span>
    </div>
  );
}
