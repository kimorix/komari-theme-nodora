import * as React from "react";
import type { CSSProperties } from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import {
  LAST_KNOWN,
  LedgerRow,
  NetworkLedger,
  PingLedger,
  QuotaLedger,
  ResourceLedger,
} from "@/features/nodes/cards/LedgerSections";
import { useStyledCard } from "@/features/nodes/hooks/useStyledCard";
import {
  Bar,
  NameLink,
  pingRowsOf,
  StaleNote,
  StatusDot,
  TagChips,
  type StyledCardProps,
} from "@/features/nodes/cards/shared";
import { Reading, type ReadyCardModel } from "@/features/nodes/cards/styledReadings";
import { inkVar, uptimeInkTone } from "@/features/nodes/model/metricTone";
import {
  carrierRowLabel,
  uptimeCell,
  type PeakView,
  type QuotaDailyView,
} from "@/features/nodes/model/styledViews";
import type { UptimeSummary } from "@/features/nodes/model/uptime";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import type { TrafficTrendSample } from "@/types/komari";
import { useQuotaDaily } from "./useQuotaDaily";
import "@/features/nodes/cards/styles/styled-cards-large-data.css";
import "@/features/nodes/split/styles/styled-split-data.css";

const EMPTY_TREND: { up: TrafficTrendSample[]; down: TrafficTrendSample[] } = { up: [], down: [] };
const UNKNOWN_READING = { value: "—", unit: "" };

/**
 * 分栏摘要 · 数据风格（设计稿 SB）：右上 24h 可用率大数字；正文两列，每列一条四列账本网格
 *（标签 | 条 / 折线 / 刻度 | 读数 | 明细），数字竖向对齐。今日用量画成上 / 下行分色条，
 * 峰值标在 24 小时刻度条上，预计剩余用“已用 + 预计”斜纹条。窄屏两列叠成一列。
 */
export const SplitSummaryData = React.memo(function SplitSummaryData({
  uuid,
  showCosts,
  showTodayTraffic,
}: StyledCardProps) {
  const { model, offline, uptime, cardRef, showConnections } = useStyledCard(uuid);
  const daily = useQuotaDaily(uuid, model, showTodayTraffic);
  if (!model.node) {
    return <div className="sc-card sds is-loading" style={{ minHeight: 440 }} aria-busy />;
  }
  const { node, traffic, carrierRoutes, subtitle, isOffline, osName, cardFooterTags } = model;
  const rows = pingRowsOf(model);

  return (
    <article
      ref={cardRef}
      className={clsx("sc-card sds", rows.length > 1 && "has-multi", isOffline && "is-offline")}
    >
      <header className="sds-hd">
        <div className="sd-title">
          <StatusDot offline={isOffline} />
          <Flag region={node.region} size={16} />
          <NameLink uuid={uuid} name={node.name} className="sds-name" />
          {offline && <OfflineBadge display={offline} variant="compact" />}
        </div>
        {uptime && <BigUptime summary={uptime} />}
        <div className="sd-meta">
          {subtitle && (
            <span className="sd-meta-text" title={subtitle}>
              {subtitle}
            </span>
          )}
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
          <ResourceLedger model={model} rowsClassName="sds-rows" />
          <NetworkLedger
            model={model}
            rowsClassName="sds-rows"
            trend={isOffline ? EMPTY_TREND : model.trafficTrend}
            showConnections={showConnections}
          />
        </div>
        <div className="sds-col">
          <QuotaLedger
            model={model}
            rowsClassName="sds-rows"
            detailExtra={
              <span className="sds-rem">
                {" · 剩 "}
                <b>{traffic.remainingLabel}</b>
              </span>
            }
          >
            {/* 640–720 的四列网格里明细列放不下“/ 额度 · 剩余”，剩余单独起一行；<640 两行布局明细列够宽，仍并在行内。 */}
            <div className="sd-full sds-rem-m">
              <span>
                剩余 <b>{traffic.remainingLabel}</b>
              </span>
            </div>
            <DailyRows model={model} daily={daily} />
          </QuotaLedger>
          <PingLedger
            rows={rows}
            rowsClassName="sds-rows"
            stale={isOffline}
            showLoss={!isOffline}
            fallbackAside={isOffline ? LAST_KNOWN : "近 30 分钟"}
            labelOf={carrierRowLabel}
          />
        </div>
      </div>

      <SummaryFooter
        model={model}
        showCosts={showCosts}
        todayTrafficUuid={showTodayTraffic ? uuid : null}
      />
    </article>
  );
});

function BigUptime({ summary }: { summary: UptimeSummary }) {
  const { text, unit } = uptimeCell(summary.uptimePct);
  return (
    <div
      className="sds-big sc-num"
      style={{ color: inkVar(uptimeInkTone(summary.uptimePct)) }}
      aria-hidden
    >
      {text}
      {unit && <small>{unit}</small>}
    </div>
  );
}

/** 今日用量、今日峰值、周期末预计三组行，接在“本期”后面。 */
function DailyRows({ model, daily }: { model: ReadyCardModel; daily: QuotaDailyView }) {
  const { forecast, upShare } = daily;
  const stale = model.isOffline;
  const usedFraction = model.traffic.fraction;
  return (
    <>
      {daily.showTodayTraffic && (
        <>
          <LedgerRow
            label="今日"
            gauge={
              upShare == null ? (
                <Bar fraction={0} color="var(--progress-bg)" stale />
              ) : (
                <span className="sds-splitbar" aria-hidden>
                  <i style={{ width: `${upShare * 100}%` }} />
                  <i />
                </span>
              )
            }
            value={<Reading {...(daily.todayTotal ?? UNKNOWN_READING)} />}
            detail={
              daily.ready ? (
                <>
                  ↑ <b>{daily.todayUp}</b> ↓ <b>{daily.todayDown}</b>
                </>
              ) : (
                "暂无采样"
              )
            }
          />
          <PeakRow label="峰值↑" peak={daily.peakUp} color="var(--traffic-up)" />
          <PeakRow label="峰值↓" peak={daily.peakDown} color="var(--traffic-down)" />
        </>
      )}
      {forecast && (
        <LedgerRow
          label="预计"
          gauge={
            <span className={clsx("sds-proj", stale && "is-stale")} aria-hidden>
              <i style={{ width: `${usedFraction * 100}%` }} />
              <i
                className="is-p"
                style={{
                  width: `${Math.max(0, forecast.projectedFraction - usedFraction) * 100}%`,
                }}
              />
            </span>
          }
          value={<b className={clsx("sc-num", stale && "is-stale")}>{forecast.label}</b>}
          valueTitle={forecast.title}
          detail="周期末剩余"
          detailTitle={forecast.title}
        />
      )}
    </>
  );
}

interface PeakRowProps {
  label: string;
  peak: PeakView | null;
  color: string;
}

function PeakRow({ label, peak, color }: PeakRowProps) {
  return (
    <LedgerRow
      label={label}
      gauge={
        <span className={clsx("sds-daytrack", peak?.pos == null && "is-empty")} aria-hidden>
          {peak?.pos != null && (
            <i style={{ left: `${peak.pos * 100}%`, "--c": color } as CSSProperties} />
          )}
        </span>
      }
      value={<Reading {...(peak ?? UNKNOWN_READING)} />}
      detail={
        peak?.at ? (
          <>
            今天 <b>{peak.at}</b>
          </>
        ) : (
          "—"
        )
      }
    />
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
    <footer className="sd-ft">
      {showCosts && renewalPrice && (
        <>
          <b>{renewalPrice}</b>
          <span className="sd-dotsep">·</span>
        </>
      )}
      {!isOffline && (
        <>
          <span>
            在线 <b>{uptime.value}</b> {uptime.unit}
          </span>
          <span className="sd-dotsep">·</span>
        </>
      )}
      <span>
        到期 <b style={{ color: expireColor }}>{expire.value}</b> {expire.unit}
      </span>
      <span className="sds-sp" />
      {todayTrafficUuid && <NodeTodayTrafficPopover uuid={todayTrafficUuid} />}
    </footer>
  );
}
