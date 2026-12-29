import { memo, useCallback, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  Cpu,
  Gauge,
  MemoryStick,
  HardDrive,
  Globe,
  ArrowDown,
  ArrowUp,
  Clock3,
  Unplug,
  Network,
  History,
} from "lucide-react";
import { useNodeCardModel } from "@/features/nodes/hooks/useNodeCardModel";
import { useNodeTodayTraffic } from "@/features/traffic/hooks/useTodayTrafficStats";
import { usePreferences } from "@/hooks/usePreferences";
import { useMetricColorsVersion } from "@/features/nodes/hooks/useMetricColors";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useInViewOnce } from "@/hooks/useInViewOnce";
import { useOfflineDisplay } from "@/features/nodes/hooks/useOfflineDisplay";
import { useUptimeSummary } from "@/features/nodes/hooks/useUptimeSummary";
import { resolveLastSeenAt, type OfflineDisplay } from "@/features/nodes/model/offlineStatus";
import type { UptimeSummary } from "@/features/nodes/model/uptime";
import { formatBytes } from "@/utils/format";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import { speedRateColor, speedRateInk } from "@/features/nodes/model/metricTone";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { MetricBar } from "./MetricBar";
import { FooterStat, NodeCardFooter } from "./NodeCardFooter";
import { NodeTrafficQuota, trafficQuotaLitCount } from "./NodeTrafficQuota";
import { LatencyBars } from "@/features/ping/LatencyBars";
import { QualityBars } from "@/features/ping/QualityBars";
import { CanvasStrip } from "@/features/charts/CanvasStrip";
import { mixSrgbTowardWhite, safeCanvasColor } from "@/features/charts/canvasColors";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { NodeQuotaDailyStats } from "./NodeQuotaDailyStats";
import { expireBadgeLabel, formatPercentValue, pingEmptyLabels } from "./nodeCardShared";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { RouteIconPopover } from "@/features/nodes/badges/RouteIconPopover";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { StaleBars } from "@/features/nodes/badges/StaleBars";
import { HealthBucketTooltip } from "@/features/ping/HealthBucketTooltip";
import { MultiPingStatus } from "@/features/ping/MultiPingStatus";
import { formatHealthBucketTooltip } from "@/features/ping/pingBucketText";
import { clsx } from "clsx";
import type {
  NodeInfo,
  NodeMetrics,
  PingOverviewBucket,
  PingOverviewItem,
  TrafficTrendSample,
} from "@/types/komari";
import type { ByteRateDisplay } from "@/utils/format";
import type { CarrierRoute } from "@/features/ping/carrierRoutes";

type NodeCardNode = NodeInfo & NodeMetrics;

export const NodeCard = memo(function NodeCard({
  uuid,
  showTodayTraffic = true,
  showCosts = true,
  variant = "default",
}: {
  uuid: string;
  showTodayTraffic?: boolean;
  showCosts?: boolean;
  // sheet:分栏右侧的节点摘要（NodeSummary）,分区带小标题、留白更足,读起来像一页摘要。
  variant?: NodeCardVariant;
}) {
  const { resolvedAppearance } = usePreferences();
  const themeSettings = useThemeSettings();
  // 自定义配色改动时 version 自增，拼进 redrawKey 让 canvas 进度条即时重画（含离线静态卡）。
  // 单色开关同样改写 canvas 读到的 CSS 变量，但不改变 draw 回调的入参，不拼进 key 的话
  // 磁盘这种不常变的条会一直沿用旧色，直到下次数值变化才重画。
  const colorsVersion = useMetricColorsVersion();
  const redrawKey = `${resolvedAppearance}:${colorsVersion}:${themeSettings.monoMetrics ? "mono" : "color"}`;
  const model = useNodeCardModel(uuid, { includeMultiPing: true });
  // 今日用量行（大卡）与详情 sheet 的 NodeQuotaDailyStats 同源（useNodeTodayTraffic）；
  // 大卡挂载即查，sheet 里 NodeQuotaDailyStats 自己查同一查询键，缓存共享、不重复请求。
  // 主题开关关掉时不查——这是调用方传给查询的 enabled，不是激活注册表。
  const sheet = variant === "sheet";
  const todayTraffic = useNodeTodayTraffic(uuid, showTodayTraffic && !sheet);
  const showUptimeBadge = themeSettings.isReady && themeSettings.showUptimeBadge;
  const [cardRef, inView] = useInViewOnce<HTMLElement>(showUptimeBadge);
  const nodeOffline = model.node?.online === false;
  const offline = useOfflineDisplay(nodeOffline, model.node?.updatedAt);
  const uptimeSummary = useUptimeSummary(
    uuid,
    showUptimeBadge && inView,
    nodeOffline ? resolveLastSeenAt(model.node?.updatedAt) : null,
  );

  if (!model.node) {
    return (
      <div
        className={clsx("server-card animate-pulse", variant === "sheet" && "is-sheet")}
        style={{ minHeight: 438 }}
        aria-busy
      />
    );
  }

  const {
    node,
    traffic,
    cumulativeLabel,
    trafficReset,
    trafficTrend,
    ping,
    pingBuckets,
    homepagePingLines,
    cardFooterTags: footerTags,
    carrierRoutes,
    subtitle,
    expire,
    expireColor,
    uptime,
    renewalPrice,
    latencyColor,
    lossColor,
    loadFraction,
    upRate,
    downRate,
    hasRealHomepagePingBinding,
    shouldRenderPingBars,
    pingLoading,
    pingError,
    isOnline,
    isOffline,
    osName,
  } = model;
  const showConnections = themeSettings.isReady && themeSettings.showConnections;
  // 今日用量行只在大卡显示；sheet 里 NodeQuotaDailyStats 已有今日行，不重复。
  // 与弹层/详情页同一口径：有采样才算就绪，加载中、失败、无采样一律显示 —。
  const todayStat = todayTraffic.stat;
  const todayReady =
    !sheet && todayStat != null && todayStat.hasSamples;
  const todayUp = todayReady ? todayStat.trafficUp : null;
  const todayDown = todayReady ? todayStat.trafficDown : null;

  return (
    <article
      ref={cardRef}
      className={clsx("server-card", isOffline && "is-offline", variant === "sheet" && "is-sheet")}
    >
      <div className="server-card-content">
        <NodeCardHeader
          node={node}
          subtitle={subtitle}
          carrierRoutes={carrierRoutes}
          osName={osName}
          showTodayTraffic={showTodayTraffic}
          expire={expire}
          expireColor={expireColor}
          offline={offline}
          uptimeSummary={showUptimeBadge ? uptimeSummary : null}
          expireInTagRow={showUptimeBadge || isOffline}
        />

        <div className="server-card-stack">
          <CardSection title="资源" enabled={sheet} aside={isOffline ? "最后已知" : undefined}>
          {isOffline && !sheet && (
            <div className="offline-stale-caption">
              <History size={13} strokeWidth={2} />
              <span>以下为离线前最后已知值</span>
              <span className="offline-stale-caption-tag">最后已知</span>
            </div>
          )}
          <NodeMetricSection
            node={node}
            loadFraction={loadFraction}
            redrawKey={redrawKey}
            stale={isOffline}
          />
          </CardSection>

          <CardSection title="网络" enabled={sheet}>
          <NodeTrafficSection
            node={node}
            upRate={upRate}
            downRate={downRate}
            trafficTrend={trafficTrend}
            isOnline={isOnline}
            isOffline={isOffline}
            redrawKey={redrawKey}
          />
          </CardSection>

          <CardSection title="流量额度" enabled={sheet}>
          <NodeTrafficQuota
            litCount={trafficQuotaLitCount(traffic.fraction)}
            remainingLabel={traffic.remainingLabel}
            detail={traffic.detail}
            usageCompact={traffic.usageCompact}
            typeLabel={traffic.typeLabel}
            reset={trafficReset}
            todayUp={todayUp}
            todayDown={todayDown}
            cumulativeLabel={cumulativeLabel}
            showTodayUsage={!sheet}
          />
          {sheet && (
            <NodeQuotaDailyStats
              uuid={node.uuid}
              enabled={showTodayTraffic}
              trafficLimitType={node.traffic_limit_type}
              trafficLimit={node.traffic_limit}
              trafficUp={node.trafficUp}
              trafficDown={node.trafficDown}
              trafficReset={trafficReset}
            />
          )}
          </CardSection>

          {showConnections && (
            <CardSection title="连接" enabled={sheet}>
            <div className="card-metric-section server-card-meta-grid">
              <FooterStat
                icon={<Network size={13} strokeWidth={2} />}
                label="TCP 连接"
                value={node.connectionsTcp.toLocaleString()}
                color="var(--progress-network)"
              />
              <FooterStat
                icon={<Network size={13} strokeWidth={2} />}
                label="UDP 连接"
                value={node.connectionsUdp.toLocaleString()}
                color="var(--progress-network)"
              />
            </div>
            </CardSection>
          )}

          <CardSection title="网络质量" enabled={sheet}>
          {!isOffline && homepagePingLines.length === HOMEPAGE_MULTI_PING_TASK_COUNT ? (
            <MultiPingStatus
              lines={homepagePingLines}
              density="large"
              className="card-metric-section"
            />
          ) : (
            <NodeHealthSection
              ping={ping}
              pingBuckets={pingBuckets}
              redrawKey={redrawKey}
              hasRealHomepagePingBinding={hasRealHomepagePingBinding}
              shouldRenderPingBars={shouldRenderPingBars}
              pingLoading={pingLoading}
              pingError={pingError}
              latencyColor={latencyColor}
              lossColor={lossColor}
              isOffline={isOffline}
            />
          )}
          </CardSection>
        </div>

        <NodeCardFooter
          expire={expire}
          expireColor={expireColor}
          uptime={uptime}
          footerTags={footerTags}
          renewalPrice={showCosts ? renewalPrice : null}
        />
      </div>
    </article>
  );
});

type NodeCardVariant = "default" | "sheet";

// 摘要(sheet)里给每个分区加一个小标题;普通网格卡原样输出,不多包一层,原有分隔线规则不受影响。
function CardSection({
  title,
  enabled,
  aside,
  children,
}: {
  title: string;
  enabled: boolean;
  /** 标题右侧的弱化注记,例如离线时资源区的“最后已知”。 */
  aside?: string;
  children: ReactNode;
}) {
  if (!enabled) {
    return <>{children}</>;
  }
  return (
    <section className="sheet-section" aria-label={title}>
      <h3 className="sheet-section-title">
        {title}
        {aside && <span className="sheet-section-aside">{aside}</span>}
      </h3>
      {children}
    </section>
  );
}

function NodeCardHeader({
  node,
  subtitle,
  carrierRoutes,
  osName,
  showTodayTraffic,
  expire,
  expireColor,
  offline,
  uptimeSummary,
  expireInTagRow,
}: {
  node: NodeCardNode;
  subtitle: string;
  carrierRoutes: CarrierRoute[];
  osName: string;
  showTodayTraffic: boolean;
  expire: { value: string; unit: string };
  expireColor: string;
  offline: OfflineDisplay | null;
  uptimeSummary: UptimeSummary | null;
  /** 右上角有可用率角标或离线徽标时,到期提示移到标签行,避免标题行拥挤。 */
  expireInTagRow: boolean;
}) {
  const expireBadge = expireBadgeLabel(expire);
  const expireNode = expireBadge && (
    <span
      className="server-card-expire-badge"
      style={{ color: expireColor }}
      title={`到期：${expireBadge}`}
    >
      {expireBadge}
    </span>
  );
  return (
    <>
    <header className="server-card-header">
      <div className="server-card-title-block">
        <div className="server-card-title-row">
          <Flag region={node.region} size={15} />
          <Link
            to={`/instance/${encodeURIComponent(node.uuid)}`}
            className="server-card-title-link"
            title={node.name}
          >
            {node.name}
          </Link>
          {offline && <OfflineBadge display={offline} />}
          {!expireInTagRow && expireNode}
        </div>
        {(subtitle ||
          node.ipv4 ||
          node.ipv6 ||
          carrierRoutes.length > 0 ||
          (expireInTagRow && expireNode)) && (
          <div className="server-card-subtitle-row">
            {subtitle && (
              <span className="server-card-subtitle" title={subtitle}>
                {subtitle}
              </span>
            )}
            <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={node.uuid} />
            <CarrierRouteBadge routes={carrierRoutes} />
            <RouteIconPopover routes={carrierRoutes} />
            {expireInTagRow && expireNode}
          </div>
        )}
      </div>
      <div className="server-card-actions">
        {uptimeSummary && (
          // 离线卡标题旁已有时长徽标,角标收成单段,给名称留位置。
          <UptimeBadge
            uuid={node.uuid}
            summary={uptimeSummary}
            density={offline ? "compact" : "default"}
          />
        )}
        {showTodayTraffic && <NodeTodayTrafficPopover uuid={node.uuid} />}
        {/* 系统图标仅作展示,不跳转(节点名已是详情入口)。 */}
        <span className="server-card-os-icon" title={osName} aria-hidden="true">
          <OsLogo value={node.os} size={15} />
        </span>
      </div>
    </header>
    {offline?.lastSeenLabel && (
      <div className="server-card-offline-note">
        <span>
          最后上报 <strong className="tabular">{offline.lastSeenLabel}</strong>
        </span>
        <Link
          to={`/instance/${encodeURIComponent(node.uuid)}`}
          className="server-card-offline-link"
        >
          查看历史 →
        </Link>
      </div>
    )}
    </>
  );
}

function NodeMetricSection({
  node,
  loadFraction,
  redrawKey,
  stale,
}: {
  node: NodeCardNode;
  loadFraction: number;
  redrawKey: string;
  stale: boolean;
}) {
  return (
    <div className="card-metric-section server-metric-grid">
      <MetricBar
        icon={<Cpu size={13} strokeWidth={2} />}
        label="CPU"
        valueText={formatPercentValue(node.cpuPct)}
        unit="%"
        detailText={`${node.cpu_cores || 0} 核`}
        fraction={node.cpuPct / 100}
        redrawKey={redrawKey}
        stale={stale}
        paint="var(--progress-cpu)"
      />
      <MetricBar
        icon={<MemoryStick size={13} strokeWidth={2} />}
        label="内存"
        valueText={formatPercentValue(node.ramPct)}
        unit="%"
        detailText={`${formatBytes(node.ramUsed)} / ${formatBytes(node.ramTotal)}`}
        fraction={node.ramPct / 100}
        redrawKey={redrawKey}
        stale={stale}
        paint="var(--progress-memory)"
      />
      <MetricBar
        icon={<HardDrive size={13} strokeWidth={2} />}
        label="磁盘"
        valueText={formatPercentValue(node.diskPct)}
        unit="%"
        detailText={`${formatBytes(node.diskUsed)} / ${formatBytes(node.diskTotal)}`}
        fraction={node.diskPct / 100}
        redrawKey={redrawKey}
        stale={stale}
        paint="var(--progress-disk)"
      />
      <MetricBar
        icon={<Gauge size={13} strokeWidth={2} />}
        label="负载"
        valueText={node.load1.toFixed(2)}
        fraction={loadFraction}
        redrawKey={redrawKey}
        stale={stale}
        paint="var(--progress-load)"
      />
    </div>
  );
}

function NodeTrafficSection({
  node,
  upRate,
  downRate,
  trafficTrend,
  isOnline,
  isOffline,
  redrawKey,
}: {
  node: NodeCardNode;
  upRate: ByteRateDisplay;
  downRate: ByteRateDisplay;
  trafficTrend: { up: TrafficTrendSample[]; down: TrafficTrendSample[] };
  isOnline: boolean;
  isOffline: boolean;
  redrawKey: string;
}) {
  return (
    <div className="card-metric-section server-traffic-section">
      <TrafficStat
        direction="上行"
        totalLabel="出站"
        rate={upRate}
        total={formatBytes(node.trafficUp)}
        samples={trafficTrend.up}
        live={isOnline}
        offline={isOffline}
        active={node.netUp > 0}
        redrawKey={redrawKey}
        color="var(--traffic-up)"
        icon={<ArrowUp size={15} strokeWidth={2.4} />}
      />
      <TrafficStat
        direction="下行"
        totalLabel="入站"
        rate={downRate}
        total={formatBytes(node.trafficDown)}
        samples={trafficTrend.down}
        live={isOnline}
        offline={isOffline}
        active={node.netDown > 0}
        redrawKey={redrawKey}
        color="var(--traffic-down)"
        icon={<ArrowDown size={15} strokeWidth={2.4} />}
      />
    </div>
  );
}

// memo:父卡片每 ~1s 指标 tick 重渲染时,这里每个 prop 都是引用稳定的 —— ping 数据
// ~60s 才刷新一次 —— 所以 latency/loss 柱子这棵子树能跳过每个 tick 的工作。
// hover 状态收在本段内(两图互斥),悬停时不再重渲整张卡。
const NodeHealthSection = memo(function NodeHealthSection({
  ping,
  pingBuckets,
  redrawKey,
  hasRealHomepagePingBinding,
  shouldRenderPingBars,
  pingLoading,
  pingError,
  latencyColor,
  lossColor,
  isOffline,
}: {
  ping: PingOverviewItem;
  pingBuckets: PingOverviewBucket[];
  redrawKey: string;
  hasRealHomepagePingBinding: boolean;
  shouldRenderPingBars: boolean;
  pingLoading: boolean;
  pingError: boolean;
  latencyColor: string;
  lossColor: string;
  isOffline?: boolean;
}) {
  const [hoveredLatencyIndex, setHoveredLatencyIndex] = useState<number | null>(null);
  const [hoveredLossIndex, setHoveredLossIndex] = useState<number | null>(null);
  const onLatencyHover = useCallback((index: number | null) => {
    setHoveredLatencyIndex(index);
    if (index != null) {
      setHoveredLossIndex(null);
    }
  }, []);
  const onLossHover = useCallback((index: number | null) => {
    setHoveredLossIndex(index);
    if (index != null) {
      setHoveredLatencyIndex(null);
    }
  }, []);
  const { title: emptyTitle, text: emptyText } = pingEmptyLabels(
    hasRealHomepagePingBinding,
    pingLoading,
    pingError,
  );
  const hoveredLatencyBucket =
    hoveredLatencyIndex == null ? null : (pingBuckets[hoveredLatencyIndex] ?? null);
  const hoveredLossBucket =
    hoveredLossIndex == null ? null : (pingBuckets[hoveredLossIndex] ?? null);
  const latencyTooltip = hoveredLatencyBucket
    ? formatHealthBucketTooltip(hoveredLatencyBucket, "latency")
    : null;
  const lossTooltip = hoveredLossBucket
    ? formatHealthBucketTooltip(hoveredLossBucket, "loss")
    : null;

  return (
    <div className="card-metric-section server-health-grid">
      <div className="server-health-block">
        <div className="server-health-head">
          <div className="server-health-label">
            <Clock3 size={13} strokeWidth={2} />
            <span>延迟</span>
          </div>
          <span
            className="server-health-value tabular"
            style={{ color: latencyColor }}
            title={
              pingError && ping.lastValue != null
                ? "首页 Ping 刷新失败，显示上次数据"
                : undefined
            }
          >
            {isOffline ? (
              <span className="stale-dash" role="img" aria-label="离线">—</span>
            ) : ping.lastValue != null ? (
              <>
                {Math.round(ping.lastValue)}
                <span className="server-health-unit">ms</span>
              </>
            ) : (
              <span className="server-health-empty" title={emptyTitle}>
                {emptyText}
              </span>
            )}
          </span>
        </div>
        <div className="server-health-chart-wrap">
          {isOffline ? (
            <StaleBars />
          ) : shouldRenderPingBars ? (
            <LatencyBars
              buckets={pingBuckets}
              redrawKey={redrawKey}
              onHoverIndex={onLatencyHover}
              keyboardAccessible
            />
          ) : (
            <div className="server-health-placeholder">未配置首页 Ping</div>
          )}
          <HealthBucketTooltip
            text={latencyTooltip}
            index={hoveredLatencyIndex}
            count={pingBuckets.length}
          />
        </div>
      </div>
      <div className="server-health-block">
        <div className="server-health-head">
          <div className="server-health-label">
            <Unplug size={13} strokeWidth={2} />
            <span>丢包率</span>
          </div>
          <span
            className="server-health-value tabular"
            style={{ color: lossColor }}
            title={
              pingError && ping.loss != null
                ? "首页 Ping 刷新失败，显示上次数据"
                : undefined
            }
          >
            {isOffline ? (
              <span className="stale-dash" role="img" aria-label="离线">—</span>
            ) : ping.loss != null ? (
              <>
                {ping.loss.toFixed(1)}
                <span className="server-health-unit">%</span>
              </>
            ) : (
              <span className="server-health-empty" title={emptyTitle}>
                {emptyText}
              </span>
            )}
          </span>
        </div>
        <div className="server-health-chart-wrap">
          {isOffline ? (
            <StaleBars />
          ) : shouldRenderPingBars ? (
            <QualityBars
              buckets={pingBuckets}
              redrawKey={redrawKey}
              onHoverIndex={onLossHover}
              keyboardAccessible
            />
          ) : (
            <div className="server-health-placeholder">未配置首页 Ping</div>
          )}
          <HealthBucketTooltip
            text={lossTooltip}
            index={hoveredLossIndex}
            count={pingBuckets.length}
          />
        </div>
      </div>
    </div>
  );
});

// 可见 footer 行和屏外测量行共用,免得改样式时两边走样。本身不带 title:可见行的
function TrafficStat({
  direction,
  totalLabel,
  rate,
  total,
  samples,
  live,
  offline = false,
  active,
  redrawKey,
  color,
  icon,
}: {
  direction: "下行" | "上行";
  totalLabel: "入站" | "出站";
  rate: ByteRateDisplay;
  total: string;
  samples: TrafficTrendSample[];
  live: boolean;
  /** 离线:速率显示“—”,累计量保留最后已知值并置灰。 */
  offline?: boolean;
  active: boolean;
  redrawKey: string;
  color: string;
  icon: ReactNode;
}) {
  // 按当前速率单位档取热力色:文字/圆点/实时点都随速度量级变色,图标仍用方向色(color)区分上下行。
  const speedColor = offline ? "var(--stale-fg)" : speedRateColor(rate.unit);
  // 方向字与速率数字是文字，用加深一档的速率墨色；点阵与实时圆点仍用图形色。
  const speedInk = offline ? "var(--stale-fg)" : speedRateInk(rate.unit);
  const liveLabel = live ? (active ? "实时" : "空闲") : "离线";
  return (
    <div className={offline ? "traffic-stat is-stale" : "traffic-stat"}>
      {/* 第一行:方向 + 实时点阵(占满中间) + 速率;实时状态缩成标签旁的一颗状态点,
          不再单独占一整行。第二行:累计出入站总量,弱化。 */}
      <div className="traffic-stat-head">
        <div className="traffic-stat-label">
          <span style={{ color }}>{icon}</span>
          <span style={{ color: speedInk }}>{direction}</span>
          <span
            className="traffic-stat-live"
            data-live={live ? "true" : "false"}
            data-active={live && active ? "true" : "false"}
            title={liveLabel}
            aria-label={liveLabel}
          >
            <span className="traffic-stat-live-dot" style={{ background: speedColor }} />
          </span>
        </div>
        <TrafficDotStrip samples={samples} color={speedColor} redrawKey={redrawKey} />
        <span className="traffic-stat-value tabular" style={{ color: speedInk }}>
          {offline ? (
            <span className="stale-dash" role="img" aria-label="离线,无实时速率">—</span>
          ) : (
            <>
              {rate.value}
              <span className="traffic-stat-unit">{rate.unit}</span>
            </>
          )}
        </span>
      </div>
      <div className="traffic-stat-foot">
        <div className="traffic-stat-total-label">
          <GlobeArrow direction={totalLabel} color={color} />
          <span>{totalLabel}</span>
        </div>
        <span className="tabular">{total}</span>
      </div>
    </div>
  );
}

function TrafficDotStrip({
  samples,
  color,
  redrawKey,
}: {
  samples: TrafficTrendSample[];
  color: string;
  redrawKey: string;
}) {
  // 除非 traffic samples(缓存的 store 快照)或 color 变了,否则保持稳定,
  // 这样 canvas 只在趋势真的变动时才重绘。
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      if (samples.length === 0) {
        return;
      }
      const slotWidth = width / samples.length;
      // 一次性归一化:safeCanvasColor 解析 var() 并把 hsl() 转成 rgb(),所以
      // baseColor/inactiveColor 对 canvas 安全,mixSrgbTowardWhite 的 hex 输出也是 ——
      // 下面循环里不需要再逐点归一化颜色。
      const baseColor = safeCanvasColor(color);
      const inactiveColor = safeCanvasColor("var(--progress-bg)");

      samples.forEach((sample, index) => {
        const hasTraffic = sample.value > 0;
        const scale = hasTraffic ? 0.72 + sample.level * 0.82 : 0.46;
        const radius = 2 * scale;
        // 用 JS 做 sRGB 混色(不用 canvas 的 color-mix() 字符串,老 WebKit 不认)。
        const tone = hasTraffic
          ? mixSrgbTowardWhite(baseColor, (68 + sample.level * 20) / 100)
          : inactiveColor;
        const x = index * slotWidth + slotWidth / 2;
        const y = height / 2;

        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = tone;
        ctx.globalAlpha = hasTraffic ? Math.min(1, sample.opacity + 0.05) : 0.46;
        ctx.fill();
      });

      ctx.globalAlpha = 1;
    },
    [samples, color],
  );

  return (
    <CanvasStrip
      className="traffic-dot-strip"
      height={10}
      redrawKey={redrawKey}
      draw={draw}
    />
  );
}

function GlobeArrow({
  direction,
  color,
}: {
  direction: "入站" | "出站";
  color: string;
}) {
  const isInbound = direction === "入站";
  return (
    <span
      className="relative inline-flex items-center justify-center"
      style={{
        width: 18,
        height: 18,
        color,
      }}
      aria-hidden
    >
      <Globe size={15} strokeWidth={1.9} />
      {isInbound ? (
        <ArrowDown
          size={9}
          strokeWidth={2.4}
          className="absolute -right-[2px] bottom-[-1px]"
        />
      ) : (
        <ArrowUp
          size={9}
          strokeWidth={2.4}
          className="absolute -right-[2px] bottom-[-1px]"
        />
      )}
    </span>
  );
}
