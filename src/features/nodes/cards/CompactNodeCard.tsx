import * as React from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { ChevronRight, Clock3, Unplug } from "lucide-react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { RateHistory } from "@/features/nodes/hooks/useDashboard";
import { usePreferences } from "@/hooks/usePreferences";
import { useMetricColorsVersion } from "@/features/nodes/hooks/useMetricColors";
import { useNodeYesterdayTraffic } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { formatByteRateLabel, formatBytes } from "@/utils/format";
import { clamp01 } from "@/utils/numbers";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import { yesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { TRAFFIC_SLIVER_RATIO, pingEmptyLabels } from "./nodeCardShared";
import { TrafficQuotaLabel, TrafficQuotaMeta } from "./TrafficQuotaLabel";
import type { TrafficResetDisplay } from "@/features/traffic/model/trafficReset";
import type { TrafficDisplay } from "@/features/traffic/model/traffic";
import type { PingOverviewBucket, PingOverviewItem } from "@/types/komari";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { RouteIconPopover } from "@/features/nodes/badges/RouteIconPopover";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { MultiPingStatus } from "@/features/ping/MultiPingStatus";
import { LatencyBars } from "@/features/ping/LatencyBars";
import { QualityBars } from "@/features/ping/QualityBars";
import { StaleBars } from "@/features/nodes/badges/StaleBars";
import { HealthBucketTooltip } from "@/features/ping/HealthBucketTooltip";
import { formatHealthBucketTooltip } from "@/features/ping/pingBucketText";
import { StaleNote, TagChips, pingRowsOf, useStyledCard } from "./shared";
import { RateArrow, RatePlot } from "@/features/charts/RatePlot";
import { NodeResources, UsageMeter, NodeState } from "@/features/nodes/home/NodeReadings";
import "@/features/nodes/cards/styles/compact-node-card.css";

export function CompactTrafficBar({
  traffic,
  uptimeLabel,
  reset,
  todayLabel,
  cumulativeLabel,
}: {
  traffic: TrafficDisplay;
  uptimeLabel: string;
  reset: TrafficResetDisplay | null;
  todayLabel: string | null;
  /** vnstat 真累计（"91.1 GB"）；模型已按需回退，恒有值。 */
  cumulativeLabel?: string;
}) {
  // 用量非零但极小时,下限填充"一段的 TRAFFIC_SLIVER_RATIO"(段内一道细边),而不是整段——
  // 否则低用量节点(如 0.01%)会被夸张成快 5.6%。fraction 为 0 时保持全灭。
  const fillFraction =
    traffic.fraction > 0 ? Math.max(clamp01(traffic.fraction), TRAFFIC_SLIVER_RATIO / 18) : 0;
  const style = {
    "--compact-gauge-color": traffic.color,
    "--compact-gauge-fill": `${fillFraction * 100}%`,
  } as CSSProperties;
  const meta = <TrafficQuotaMeta usageCompact={traffic.usageCompact} detail={traffic.detail} reset={reset} />;

  // 无上限节点与有上限同一结构：剩余 ∞、已用/∞、同一条分段轨道（fraction 为 0 不露填充）。
  return (
    <div
      className="compact-node-traffic"
      style={style}
      title={`流量 · ${traffic.typeLabel} · ${traffic.detail}${uptimeLabel ? ` · ${uptimeLabel}` : ""}`}
    >
      <div className={clsx("compact-node-traffic-body", uptimeLabel && "has-uptime")}>
        <div className="compact-node-traffic-head">
          <TrafficQuotaLabel
            remainingLabel={traffic.remainingLabel}
            todayLabel={todayLabel}
            cumulativeLabel={cumulativeLabel}
          />
          {uptimeLabel ? (
            <span className="compact-node-traffic-uptime" aria-label={uptimeLabel}>
              {/* "在线：30天" 拆成弱化的标签 + 数字,与大卡页脚的在线/到期同一读法。 */}
              <span className="compact-node-traffic-uptime-label" aria-hidden>
                在线
              </span>
              <span className="tabular" aria-hidden>
                {uptimeLabel.replace(/^在线[:：]\s*/, "")}
              </span>
            </span>
          ) : (
            meta
          )}
        </div>
        <div className="compact-node-gauge-track" aria-hidden />
        {uptimeLabel && <span className="compact-node-traffic-value">{meta}</span>}
      </div>
    </div>
  );
}

const SinglePingQuality = React.memo(function SinglePingQuality({
  ping,
  pingBuckets,
  latencyColor,
  lossColor,
  hasRealHomepagePingBinding,
  shouldRenderPingBars,
  pingLoading,
  pingError,
  isOffline,
  density,
}: {
  ping: PingOverviewItem;
  pingBuckets: PingOverviewBucket[];
  latencyColor: string;
  lossColor: string;
  hasRealHomepagePingBinding: boolean;
  shouldRenderPingBars: boolean;
  pingLoading: boolean;
  pingError: boolean;
  isOffline: boolean;
  density: "large" | "compact";
}) {
  const { resolvedAppearance } = usePreferences();
  const colorsVersion = useMetricColorsVersion();
  const redrawKey = `${resolvedAppearance}:${colorsVersion}`;
  const [hoveredLatency, setHoveredLatency] = React.useState<number | null>(null);
  const [hoveredLoss, setHoveredLoss] = React.useState<number | null>(null);
  const onLatencyHover = React.useCallback((index: number | null) => {
    setHoveredLatency(index);
    if (index != null) {
      setHoveredLoss(null);
    }
  }, []);
  const onLossHover = React.useCallback((index: number | null) => {
    setHoveredLoss(index);
    if (index != null) {
      setHoveredLatency(null);
    }
  }, []);
  const { title: emptyTitle, text: emptyText } = pingEmptyLabels(
    hasRealHomepagePingBinding,
    pingLoading,
    pingError,
  );
  const barHeight = density === "compact" ? 9 : 11;
  const latencyTip =
    hoveredLatency == null || !pingBuckets[hoveredLatency]
      ? null
      : formatHealthBucketTooltip(pingBuckets[hoveredLatency], "latency");
  const lossTip =
    hoveredLoss == null || !pingBuckets[hoveredLoss]
      ? null
      : formatHealthBucketTooltip(pingBuckets[hoveredLoss], "loss");

  return (
    <div
      className={clsx("multi-ping-status", `is-${density}`, "lp-single-ping")}
      role="group"
      aria-label="延迟与丢包"
      title={
        !isOffline && pingError && (ping.lastValue != null || ping.loss != null)
          ? "首页 Ping 刷新失败，显示上次数据"
          : undefined
      }
    >
      <div className="multi-ping-columns">
        <div className="multi-ping-metric-row">
          <div className="multi-ping-metric-head">
            <span className="multi-ping-name-wrap">
              <Clock3 size={11} />
              <span className="multi-ping-name">延迟</span>
            </span>
            <strong
              className="multi-ping-value tabular"
              style={{ color: isOffline || ping.lastValue == null ? "var(--text-tertiary)" : latencyColor }}
              title={ping.lastValue == null ? emptyTitle : undefined}
            >
              {isOffline ? "—" : ping.lastValue != null ? Math.round(ping.lastValue) : emptyText}
              {!isOffline && ping.lastValue != null && <small>ms</small>}
            </strong>
          </div>
          <span className="multi-ping-buckets">
            {isOffline || !shouldRenderPingBars ? (
              <StaleBars />
            ) : (
              <LatencyBars
                buckets={pingBuckets}
                redrawKey={redrawKey}
                height={barHeight}
                onHoverIndex={onLatencyHover}
                keyboardAccessible
              />
            )}
            <HealthBucketTooltip text={latencyTip} index={hoveredLatency} count={pingBuckets.length} />
          </span>
        </div>
        <div className="multi-ping-metric-row">
          <div className="multi-ping-metric-head">
            <span className="multi-ping-name-wrap">
              <Unplug size={11} />
              <span className="multi-ping-name">丢包</span>
            </span>
            <strong
              className="multi-ping-value tabular"
              style={{ color: isOffline || ping.loss == null ? "var(--text-tertiary)" : lossColor }}
              title={ping.loss == null ? emptyTitle : undefined}
            >
              {isOffline ? "—" : ping.loss != null ? ping.loss.toFixed(1) : emptyText}
              {!isOffline && ping.loss != null && <small>%</small>}
            </strong>
          </div>
          <span className="multi-ping-buckets">
            {isOffline || !shouldRenderPingBars ? (
              <StaleBars />
            ) : (
              <QualityBars
                buckets={pingBuckets}
                redrawKey={redrawKey}
                height={barHeight}
                onHoverIndex={onLossHover}
                keyboardAccessible
              />
            )}
            <HealthBucketTooltip text={lossTip} index={hoveredLoss} count={pingBuckets.length} />
          </span>
        </div>
      </div>
    </div>
  );
});

interface CardProps {
  uuid: string;
  large?: boolean;
  showTodayTraffic: boolean;
  showCosts: boolean;
}

export const CompactNodeCard = React.memo(function CompactNodeCard({
  uuid,
  large = false,
  showTodayTraffic,
  showCosts,
}: CardProps) {
  const {
    themeSettings: settings,
    model,
    offline,
    uptime,
    cardRef,
    todayLabel,
  } = useStyledCard(uuid);
  const yesterday = useNodeYesterdayTraffic(uuid, showTodayTraffic);
  const history = React.useContext(RateHistory)[uuid];
  if (!model.node) {
    return <div className="lp-panel home-skeleton-card" aria-busy />;
  }
  const { node: n, trafficTrend, isOffline } = model;
  const rows = pingRowsOf(model);
  const showUptime = !isOffline && (large || settings.compactShowUptime);
  const showBilling = large || settings.compactShowBilling;
  const showTotal = large || settings.compactShowTrafficTotal;
  const pingDensity = large ? "large" : "compact";
  const tags = large ? model.cardFooterTags : model.compactFooterTags;
  const hasHistory = history != null && history.length > 1;
  const live = trafficTrend.up.map((point, i) => ({
    up: point.value,
    down: trafficTrend.down[i]?.value ?? 0,
    timeMs: i,
  }));
  const hasChips =
    Boolean(n.ipv4 || n.ipv6) ||
    model.carrierRoutes.length > 0 ||
    tags.length > 0 ||
    Boolean(model.subtitle);
  const hasExpire = Boolean(model.expire.value && model.expire.value !== "—");

  return (
    <article ref={cardRef} className="lp-node lp-panel" data-offline={isOffline}>
      <div className="lp-logo">
        <span className="lp-id">
          <span className="lp-flag">
            <Flag region={n.region} size={28} />
          </span>
        </span>
        <div className="lp-identity">
          <Link to={`/instance/${encodeURIComponent(uuid)}`} className="lp-name" title={n.name}>
            {n.name || uuid}
          </Link>
          <div className="lp-meta">
            {model.osName} · {n.cpu_cores || "—"} 核 · {formatBytes(n.ramTotal)}
          </div>
        </div>
        {!offline && <NodeState model={model} rows={rows} />}
        {offline && <OfflineBadge display={offline} variant="compact" />}
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={uuid} size={15} />}
        <Link
          className="lp-link"
          aria-label={`查看 ${n.name} 详情`}
          to={`/instance/${encodeURIComponent(uuid)}`}
        >
          <ChevronRight size={17} />
        </Link>
      </div>
      {hasChips && (
        <div className="lp-tags lp-card-chips">
          <IpStackBadges ipv4={n.ipv4} ipv6={n.ipv6} uuid={uuid} />
          <CarrierRouteBadge routes={model.carrierRoutes} />
          <RouteIconPopover routes={model.carrierRoutes} />
          <TagChips tags={tags} max={large ? 8 : 3} />
          {model.subtitle && (
            <span className="lp-subtitle" title={model.subtitle}>
              {model.subtitle}
            </span>
          )}
        </div>
      )}
      {offline && <StaleNote uuid={uuid} lastSeen={offline.lastSeenLabel} />}
      <NodeResources node={n} />
      <div className="lp-net">
        <div className="lp-split">
          <span className="lp-row">
            <RateArrow up />
            {isOffline ? "—" : formatByteRateLabel(n.netUp)}
          </span>
          <span className="lp-row">
            <RateArrow />
            {isOffline ? "—" : formatByteRateLabel(n.netDown)}
          </span>
        </div>
        {!isOffline && <RatePlot points={hasHistory ? history : live} timed={hasHistory} />}
      </div>
      <UsageMeter
        model={model}
        showTotal={showTotal}
        todayLabel={showTodayTraffic ? todayLabel : null}
        yesterday={showTodayTraffic ? yesterdayUsage(yesterday) : null}
      />
      <div className="lp-ping-section">
        {!isOffline && model.homepagePingLines.length === HOMEPAGE_MULTI_PING_TASK_COUNT ? (
          <MultiPingStatus lines={model.homepagePingLines} density={pingDensity} />
        ) : (
          <SinglePingQuality
            ping={model.ping}
            pingBuckets={model.pingBuckets}
            latencyColor={model.latencyColor}
            lossColor={model.lossColor}
            hasRealHomepagePingBinding={model.hasRealHomepagePingBinding}
            shouldRenderPingBars={model.shouldRenderPingBars}
            pingLoading={model.pingLoading}
            pingError={model.pingError}
            isOffline={isOffline}
            density={pingDensity}
          />
        )}
      </div>
      {(uptime || showUptime || showBilling) && (
        <div className="lp-foot">
          {uptime && (
            <span>
              24h 可用率 <UptimeBadge uuid={uuid} summary={uptime} density="compact" />
            </span>
          )}
          {showUptime && (
            <span>
              {uptime && (
                <span className="lp-sep" aria-hidden>
                  ·
                </span>
              )}
              在线{" "}
              <b className="lp-foot-val">
                {model.uptime.value}
                {model.uptime.unit}
              </b>
            </span>
          )}
          {showBilling && (
            <span className="lp-expire">
              {showCosts && model.renewalPrice && (
                <>
                  <span className="lp-price">{model.renewalPrice}</span>
                  {hasExpire && (
                    <span className="lp-sep" aria-hidden>
                      ·
                    </span>
                  )}
                </>
              )}
              <span style={{ color: model.expireColor }}>
                {model.expire.value}
                {model.expire.unit}
                {model.expire.unit ? "后到期" : ""}
              </span>
            </span>
          )}
        </div>
      )}
    </article>
  );
});
