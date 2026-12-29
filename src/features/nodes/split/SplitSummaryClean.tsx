import "@/features/nodes/cards/styled-cards-entry";
import { memo, type ReactNode } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { formatBytes } from "@/utils/format";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import { carrierRowLabel, isResetSoon, latencyCell, rateCell } from "@/features/nodes/model/styledViews";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { Bar, LossText, NameLink, Pct, PingBars, pingRowsOf, QuotaBar, Spark, StaleNote, TagChips, useStyledCard } from "@/features/nodes/cards/shared";
import { useQuotaDaily } from "./splitShared";

/**
 * 分栏摘要 · 清爽风格（设计稿 SA）：对齐网格、去装饰图标。四个分区排成 2×2
 *（资源 / 网络+连接 / 流量额度+今日·峰值·预计剩余 / 网络质量），文字标签代替图标，
 * 今日 / 峰值 / 预计剩余做成右对齐小表。窄屏（手机）单列。
 */
export const SplitSummaryClean = memo(function SplitSummaryClean({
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
    return <div className="sc-card ss-clean is-loading" style={{ minHeight: 480 }} aria-busy />;
  }
  const { node, traffic, trafficReset, trafficTrend, carrierRoutes, subtitle, expire, expireColor, uptime: onlineFor, renewalPrice, loadFraction, upRate, downRate, isOffline, osName, cardFooterTags } = model;
  const stale = isOffline;
  const rows = pingRowsOf(model);
  const multi = rows.length === HOMEPAGE_MULTI_PING_TASK_COUNT;
  const up = rateCell(upRate, stale);
  const down = rateCell(downRate, stale);
  const [used, limit] = traffic.detail.split(" / ");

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
            {subtitle && <span className="ss-meta-text" title={subtitle}>{subtitle}</span>}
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
        <Section title="资源" aside={stale ? "最后已知值" : undefined}>
          <div className="ss-res">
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
        </Section>

        <Section title="网络">
          <div className="ss-net">
            <div className="ss-net-c">
              <span className="ss-net-k"><em className="cc-up">↑</em>上行</span>
              <Spark samples={stale ? [] : trafficTrend.up} color="var(--traffic-up)" />
              <b className={clsx("sc-num ss-big", stale && "is-muted")}>{up.value}{up.unit && <small>{up.unit}</small>}</b>
              <span className="ss-tot"><span>出站累计</span><b className="sc-num">{formatBytes(node.trafficUp)}</b></span>
            </div>
            <div className="ss-net-c">
              <span className="ss-net-k"><em className="cc-dn">↓</em>下行</span>
              <Spark samples={stale ? [] : trafficTrend.down} color="var(--traffic-down)" />
              <b className={clsx("sc-num ss-big", stale && "is-muted")}>{down.value}{down.unit && <small>{down.unit}</small>}</b>
              <span className="ss-tot"><span>入站累计</span><b className="sc-num">{formatBytes(node.trafficDown)}</b></span>
            </div>
          </div>
          {showConnections && (
            <div className="ss-conn">
              <span className="ss-k">连接</span>
              <span className="ss-sp" />
              <span>TCP <b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsTcp.toLocaleString()}</b></span>
              <span>UDP <b className={clsx("sc-num", stale && "is-stale")}>{node.connectionsUdp.toLocaleString()}</b></span>
            </div>
          )}
        </Section>

        <Section
          title="流量额度"
          aside={trafficReset ? trafficReset.label : traffic.typeLabel}
          asideWarn={isResetSoon(trafficReset?.label)}
        >
          <div className="ss-quota-h">
            <span>剩余 <b className="sc-num">{traffic.remainingLabel}</b></span>
            <span><b className="sc-num ss-dim">{used}</b> / {limit}</span>
          </div>
          <QuotaBar fraction={traffic.fraction} stale={stale} />
          <div className="ss-qd">
            <span className="ss-k">今日</span>
            <DirValue dir="up" text={daily.todayUp} />
            <DirValue dir="dn" text={daily.todayDown} />
            <span className="ss-k">今日峰值</span>
            <PeakValue dir="up" peak={daily.peakUp} />
            <PeakValue dir="dn" peak={daily.peakDown} />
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

        {rows.length > 0 && (
          <Section title="网络质量" aside={stale ? "最后已知值" : undefined}>
            <div className="ss-ping">
              <span className="ss-ph">{multi ? "三网" : ""}</span>
              <span className="ss-ph" />
              <span className="ss-ph is-r">延迟</span>
              <span className="ss-ph is-r">丢包</span>
              {rows.map((row) => {
                const cell = latencyCell(row.latency, stale);
                return (
                  <PingLine key={row.key} label={carrierRowLabel(row.label)}>
                    <PingBars buckets={stale ? [] : row.buckets} />
                    <span className="is-r">
                      <b className={clsx("sc-num", !cell.unit && "is-muted")}>{cell.text}{cell.unit && <small>{cell.unit}</small>}</b>
                    </span>
                    <span className="is-r"><LossText loss={stale ? null : row.loss} /></span>
                  </PingLine>
                );
              })}
            </div>
          </Section>
        )}
      </div>

      <footer className="ss-ft">
        {showCosts && renewalPrice && <b className="ss-price">{renewalPrice}</b>}
        {!isOffline && <span>在线 <b>{onlineFor.value}</b> {onlineFor.unit}</span>}
        <span>
          到期 <b style={{ color: expireColor }}>{expire.value}</b> {expire.unit}
        </span>
        <span className="ss-sp" />
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} />}
      </footer>
    </article>
  );
});

function Section({ title, aside, asideWarn, children }: { title: string; aside?: ReactNode; asideWarn?: boolean; children: ReactNode }) {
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

function Metric({ label, detail, fraction, color, stale, children }: { label: string; detail: string; fraction: number; color: string; stale: boolean; children: ReactNode }) {
  return (
    <div className="ss-m">
      <span className="ss-k">{label}</span>
      <span className="ss-det">{detail}</span>
      <span className="ss-mv">{children}</span>
      <Bar fraction={fraction} color={color} stale={stale} />
    </div>
  );
}

function DirValue({ dir, text }: { dir: "up" | "dn"; text: string | null }) {
  return (
    <span className={clsx("ss-qv", !text && "is-muted")}>
      <em className={dir === "up" ? "cc-up" : "cc-dn"}>{dir === "up" ? "↑" : "↓"}</em>
      <b className="sc-num">{text ?? "—"}</b>
    </span>
  );
}

function PeakValue({ dir, peak }: { dir: "up" | "dn"; peak: { value: string; unit: string; at: string | null } | null }) {
  return (
    <span className={clsx("ss-qv", (!peak || peak.value === "—") && "is-muted")}>
      <em className={dir === "up" ? "cc-up" : "cc-dn"}>{dir === "up" ? "↑" : "↓"}</em>
      <b className="sc-num">
        {peak ? peak.value : "—"}
        {peak?.unit && <small>{peak.unit}</small>}
      </b>
      {peak && <time>{peak.at ?? "—"}</time>}
    </span>
  );
}

function PingLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className="ss-k">{label}</span>
      {children}
    </>
  );
}
