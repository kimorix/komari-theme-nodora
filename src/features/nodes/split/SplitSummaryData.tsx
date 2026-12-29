import "@/features/nodes/cards/styled-cards-entry";
import { memo, type CSSProperties } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { formatBytes } from "@/utils/format";
import { inkVar, uptimeInkTone } from "@/features/nodes/model/metricTone";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import { carrierRowLabel, isResetSoon, latencyCell, rateCell, uptimeCell, type PeakView } from "@/features/nodes/model/styledViews";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import {
  Bar,
  LossText,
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
} from "@/features/nodes/cards/shared";
import { useQuotaDaily } from "./splitShared";

/**
 * 分栏摘要 · 数据风格（设计稿 SB）：右上 24h 可用率大数字；正文两列，每列一条四列账本网格
 *（标签 | 条 / 折线 / 刻度 | 读数 | 明细），数字竖向对齐。今日用量画成上 / 下行分色条，
 * 峰值标在 24 小时刻度条上，预计剩余用“已用 + 预计”斜纹条。窄屏两列叠成一列。
 */
export const SplitSummaryData = memo(function SplitSummaryData({
  uuid,
  showCosts,
  showTodayTraffic,
}: {
  uuid: string;
  showCosts: boolean;
  showTodayTraffic: boolean;
}) {
  const { model, offline, uptime, cardRef, showConnections } = useStyledCard(uuid, { todayTraffic: false });
  const daily = useQuotaDaily(uuid, model, showTodayTraffic);
  if (!model.node) {
    return <div className="sc-card sds is-loading" style={{ minHeight: 440 }} aria-busy />;
  }
  const { node, traffic, trafficReset, trafficTrend, carrierRoutes, subtitle, expire, expireColor, uptime: onlineFor, renewalPrice, loadFraction, upRate, downRate, isOffline, osName, cardFooterTags } = model;
  const stale = isOffline;
  const rows = pingRowsOf(model);
  const loss = worstLoss(rows);
  const multi = rows.length === HOMEPAGE_MULTI_PING_TASK_COUNT;
  const up = rateCell(upRate, stale);
  const down = rateCell(downRate, stale);
  const [used, limit] = traffic.detail.split(" / ");
  const big = uptimeCell(uptime?.uptimePct);

  return (
    <article ref={cardRef} className={clsx("sc-card sds", multi && "has-multi", isOffline && "is-offline")}>
      <header className="sds-hd">
        <div className="sd-title">
          <StatusDot offline={isOffline} />
          <Flag region={node.region} size={16} />
          <NameLink uuid={uuid} name={node.name} className="sds-name" />
          {offline && <OfflineBadge display={offline} variant="compact" />}
        </div>
        {uptime && (
          <div className="sds-big sc-num" style={{ color: inkVar(uptimeInkTone(uptime.uptimePct)) }} aria-hidden>
            {big.text}
            {big.unit && <small>{big.unit}</small>}
          </div>
        )}
        <div className="sd-meta">
          {subtitle && <span className="sd-meta-text" title={subtitle}>{subtitle}</span>}
          {osName && <span className="sd-meta-text">{osName}</span>}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
        </div>
        {uptime && (
          <div className="sds-upt">
            <UptimeBadge uuid={uuid} summary={uptime} />
          </div>
        )}
        {(carrierRoutes.length > 0 || cardFooterTags.length > 0) && (
          <div className="sd-meta">
            <CarrierRouteBadge routes={carrierRoutes} />
            <TagChips tags={cardFooterTags} max={4} />
          </div>
        )}
      </header>

      {isOffline && <StaleNote uuid={uuid} lastSeen={offline?.lastSeenLabel ?? null} />}

      <div className="sds-cols">
        <div className="sds-col">
          <SectionHead title="资源" aside={stale ? "最后已知值" : undefined} />
          <div className="sd-rows sds-rows">
            <span className="sd-row">
              <span className="sd-k">CPU</span>
              <Bar fraction={node.cpuPct / 100} color="var(--progress-cpu)" stale={stale} />
              <span className="sd-v"><Pct value={node.cpuPct} stale={stale} /></span>
              <span className="sd-d"><b>{node.cpu_cores || 0}</b> 核</span>
            </span>

            <span className="sd-row">
              <span className="sd-k">内存</span>
              <Bar fraction={node.ramPct / 100} color="var(--progress-memory)" stale={stale} />
              <span className="sd-v"><Pct value={node.ramPct} stale={stale} /></span>
              <span className="sd-d"><b>{formatBytes(node.ramUsed)}</b> / {formatBytes(node.ramTotal)}</span>
            </span>

            <span className="sd-row">
              <span className="sd-k">磁盘</span>
              <Bar fraction={node.diskPct / 100} color="var(--progress-disk)" stale={stale} />
              <span className="sd-v"><Pct value={node.diskPct} stale={stale} /></span>
              <span className="sd-d"><b>{formatBytes(node.diskUsed)}</b> / {formatBytes(node.diskTotal)}</span>
            </span>

            <span className="sd-row">
              <span className="sd-k">负载</span>
              <Bar fraction={loadFraction} color="var(--progress-load)" stale={stale} />
              <span className="sd-v"><b className={clsx("sc-num", stale && "is-stale")}>{node.load1.toFixed(2)}</b></span>
              <span className="sd-d">1 分钟均值</span>
            </span>
          </div>

          <SectionHead title="网络" />
          <div className="sd-rows sds-rows">
            <span className="sd-row">
              <span className="sd-k">上行</span>
              <Spark samples={stale ? [] : trafficTrend.up} color="var(--traffic-up)" />
              <span className="sd-v"><b className={clsx("sc-num", stale && "is-muted")}>{up.value}{up.unit && <small>{up.unit}</small>}</b></span>
              <span className="sd-d">出站 <b>{formatBytes(node.trafficUp)}</b></span>
            </span>

            <span className="sd-row">
              <span className="sd-k">下行</span>
              <Spark samples={stale ? [] : trafficTrend.down} color="var(--traffic-down)" />
              <span className="sd-v"><b className={clsx("sc-num", stale && "is-muted")}>{down.value}{down.unit && <small>{down.unit}</small>}</b></span>
              <span className="sd-d">入站 <b>{formatBytes(node.trafficDown)}</b></span>
            </span>

            {showConnections && (
              <span className="sd-row">
                <span className="sd-k">连接</span>
                <span className="sd-g-none" />
                <span className="sd-v"><b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsTcp.toLocaleString()}<small>TCP</small></b></span>
                <span className="sd-d">UDP <b>{node.connectionsUdp.toLocaleString()}</b></span>
              </span>
            )}
          </div>
        </div>

        <div className="sds-col">
          <SectionHead
            title="流量额度"
            aside={trafficReset ? trafficReset.label : traffic.typeLabel}
            asideTone={isResetSoon(trafficReset?.label) ? "warn" : undefined}
          />
          <div className="sd-rows sds-rows">
            <span className="sd-row">
              <span className="sd-k">本期</span>
              <QuotaBar fraction={traffic.fraction} stale={stale} />
              <span className="sd-v" title={traffic.detail}>
                <b className="sc-num" style={traffic.fraction >= 0.85 ? { color: "var(--ink-warn)" } : undefined}>{used}</b>
              </span>
              <span className="sd-d">
                / {limit}
                <span className="sds-rem"> · 剩 <b>{traffic.remainingLabel}</b></span>
              </span>
            </span>
            {/* 640–720 的四列网格里明细列放不下“/ 额度 · 剩余”，剩余单独起一行；<640 两行布局明细列够宽，仍并在行内。 */}
            <div className="sd-full sds-rem-m">
              <span>剩余 <b>{traffic.remainingLabel}</b></span>
            </div>

            <span className="sd-row">
              <span className="sd-k">今日</span>
              {daily.upShare != null ? (
                <span className="sds-splitbar" aria-hidden>
                  <i style={{ width: `${daily.upShare * 100}%` }} />
                  <i />
                </span>
              ) : (
                <Bar fraction={0} color="var(--progress-bg)" stale />
              )}
              <span className="sd-v">
                {daily.todayTotal ? (
                  <b className="sc-num">{daily.todayTotal.value}<small>{daily.todayTotal.unit}</small></b>
                ) : (
                  <b className="sc-num is-muted">—</b>
                )}
              </span>
              <span className="sd-d">
                {daily.ready ? (
                  <>
                    ↑ <b>{daily.todayUp}</b> ↓ <b>{daily.todayDown}</b>
                  </>
                ) : (
                  "暂无采样"
                )}
              </span>
            </span>

            <PeakRow label="峰值↑" peak={daily.peakUp} color="var(--traffic-up)" />
            <PeakRow label="峰值↓" peak={daily.peakDown} color="var(--traffic-down)" />

            {daily.forecast && (
              <span className="sd-row">
                <span className="sd-k">预计</span>
                <span className={clsx("sds-proj", stale && "is-stale")} aria-hidden>
                  <i style={{ width: `${traffic.fraction * 100}%` }} />
                  <i className="is-p" style={{ width: `${Math.max(0, daily.forecast.projectedFraction - traffic.fraction) * 100}%` }} />
                </span>
                <span className="sd-v" title={daily.forecast.title}><b className={clsx("sc-num", stale && "is-stale")}>{daily.forecast.label}</b></span>
                <span className="sd-d" title={daily.forecast.title}>周期末剩余</span>
              </span>
            )}
          </div>

          {rows.length > 0 && (
            <>
              <SectionHead
                title={multi ? "三网" : "网络质量"}
                aside={loss && (loss.loss ?? 0) > 0 && !stale ? `${multi ? loss.label : ""}丢包 ${(loss.loss ?? 0).toFixed(1)}%` : stale ? "最后已知值" : "近 30 分钟"}
                asideTone={!stale && loss && (loss.loss ?? 0) >= 1 ? "warn" : undefined}
              />
              <div className="sd-rows sds-rows">
                {rows.map((row) => {
                  const cell = latencyCell(row.latency, stale);
                  return (
                    <span key={row.key} className="sd-row">
                      <span className="sd-k" title={row.label}>{carrierRowLabel(row.label)}</span>
                      <PingBars buckets={stale ? [] : row.buckets} />
                      <span className="sd-v"><b className={clsx("sc-num", !cell.unit && "is-muted")}>{cell.text}{cell.unit && <small>{cell.unit}</small>}</b></span>
                      <span className="sd-d">丢包 <LossText loss={stale ? null : row.loss} /></span>
                    </span>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      <footer className="sd-ft">
        {showCosts && renewalPrice && (
          <>
            <b>{renewalPrice}</b>
            <span className="sd-dotsep">·</span>
          </>
        )}
        {!isOffline && (
          <>
            <span>在线 <b>{onlineFor.value}</b> {onlineFor.unit}</span>
            <span className="sd-dotsep">·</span>
          </>
        )}
        <span>
          到期 <b style={{ color: expireColor }}>{expire.value}</b> {expire.unit}
        </span>
        <span className="sds-sp" />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} />}
      </footer>
    </article>
  );
});

function PeakRow({ label, peak, color }: { label: string; peak: PeakView | null; color: string }) {
  const known = peak != null && peak.value !== "—";
  return (
    <span className="sd-row">
      <span className="sd-k">{label}</span>
      <span className={clsx("sds-daytrack", peak?.pos == null && "is-empty")} aria-hidden>
        {peak?.pos != null && <i style={{ left: `${peak.pos * 100}%`, "--c": color } as CSSProperties} />}
      </span>
      <span className="sd-v">
        {known ? (
          <b className="sc-num">{peak.value}<small>{peak.unit}</small></b>
        ) : (
          <b className="sc-num is-muted">—</b>
        )}
      </span>
      <span className="sd-d">{peak?.at ? <>今天 <b>{peak.at}</b></> : "—"}</span>
    </span>
  );
}
