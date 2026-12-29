import { memo, useCallback, useMemo, useState } from "react";
import "@/features/nodes/list/styles/node-list.css";
import { Link } from "react-router";
import { ArrowDown, ArrowUp, CircleAlert, CircleDollarSign } from "lucide-react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { useNodeCardModel } from "@/features/nodes/hooks/useNodeCardModel";
import { usePreferences } from "@/hooks/usePreferences";
import { useMetricColorsVersion } from "@/features/nodes/hooks/useMetricColors";
import { useMinuteClock } from "@/hooks/useClock";
import { useTodayTrafficStats } from "@/features/traffic/hooks/useTodayTrafficStats";
import { useYesterdayTrafficStats } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { type WindowTrafficResult } from "@/features/traffic/model/yesterdayCoverage";
import { TrafficCompareBadge } from "@/features/traffic/TrafficCompareBadge";
import type { TodayTrafficStat } from "@/features/traffic/model/trafficStats";
import { useOfflineDisplay } from "@/features/nodes/hooks/useOfflineDisplay";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { formatBytes } from "@/utils/format";
import { clamp01 } from "@/utils/numbers";
import { speedRateInk } from "@/features/nodes/model/metricTone";
import { CanvasStrip } from "@/features/charts/CanvasStrip";
import { fillRoundedRect } from "@/features/charts/canvasShapes";
import { safeCanvasColor } from "@/features/charts/canvasColors";
import { LatencyBars } from "@/features/ping/LatencyBars";
import { HealthBucketTooltip } from "@/features/ping/HealthBucketTooltip";
import {
  formatOsLabel,
  joinTagTitle,
  nodeDetailLinkLabels,
} from "@/features/nodes/cards/nodeCardShared";
import { formatHealthBucketTooltip } from "@/features/ping/pingBucketText";
import type { PingOverviewTaskLoadState } from "@/types/komari";

const GAUGE_SEGMENTS = 14;
// 列表网络列的延迟柱数:比卡片(24)少,配窄列宽,柱子仍清晰可读。
const LIST_PING_BUCKETS = 12;

function pctText(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return "0";
  }
  return value >= 10 ? Math.round(value).toString() : value.toFixed(1);
}

type ListPingState = PingOverviewTaskLoadState | "unconfigured";

export function resolveListPingState(
  loadState: PingOverviewTaskLoadState | undefined,
  hasRealHomepagePingBinding: boolean,
  pingIsAssigned: boolean,
): ListPingState {
  if (!hasRealHomepagePingBinding && !pingIsAssigned) {
    return "unconfigured";
  }
  return loadState ?? (pingIsAssigned ? "ready" : "pending");
}

export function formatListPingStatus(
  latency: number | null,
  state: ListPingState,
  isOffline = false,
) {
  // 节点离线时不再展示最后一次延迟:大卡/小卡都显示“离线”,列表保持一致,免得离线节点看着像在线。
  if (isOffline) {
    return {
      visibleText: "离线",
      title: "节点离线",
      ariaText: "节点离线",
    };
  }
  const roundedLatency = latency == null ? null : Math.round(latency);
  const value = roundedLatency == null ? null : `${roundedLatency} 毫秒`;
  if (value != null) {
    if (state === "error") {
      return {
        visibleText: `${roundedLatency}`,
        title: "首页 Ping 刷新失败，显示上次数据",
        ariaText: `${value}，首页 Ping 刷新失败，显示上次数据`,
      };
    }
    if (state === "pending") {
      return {
        visibleText: `${roundedLatency}`,
        title: "首页 Ping 正在刷新，显示上次数据",
        ariaText: `${value}，首页 Ping 正在刷新，显示上次数据`,
      };
    }
    return {
      visibleText: `${roundedLatency}`,
      title: `${value}`,
      ariaText: value,
    };
  }

  switch (state) {
    case "unconfigured":
      return {
        visibleText: "未配置",
        title: "未配置首页 Ping",
        ariaText: "未配置首页 Ping",
      };
    case "pending":
      return {
        visibleText: "加载中",
        title: "正在加载首页 Ping",
        ariaText: "首页 Ping 加载中",
      };
    case "error":
      return {
        visibleText: "加载失败",
        title: "首页 Ping 加载失败",
        ariaText: "首页 Ping 加载失败",
      };
    default:
      return {
        visibleText: "无样本",
        title: "暂无有效 Ping 样本",
        ariaText: "无样本",
      };
  }
}

// 细 canvas 分段条 + 百分比,与大卡 MetricBar 同一视觉语言,但压成一格(数值在上、细条在下)。
function ListGauge({
  value,
  fraction,
  paint,
  redrawKey,
  unit = "%",
  stale = false,
}: {
  value: string;
  fraction: number;
  paint: string;
  redrawKey: string;
  unit?: string;
  /** 离线节点的最后已知值:条用 --stale-bar,数值置灰。 */
  stale?: boolean;
}) {
  const barPaint = stale ? "var(--stale-bar)" : paint;
  const activeSegments = clamp01(fraction) * GAUGE_SEGMENTS;
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const inactive = safeCanvasColor("var(--progress-bg)");
      const active = safeCanvasColor(barPaint);
      const gap = 2;
      const segWidth = Math.max(1, (width - gap * (GAUGE_SEGMENTS - 1)) / GAUGE_SEGMENTS);
      for (let i = 0; i < GAUGE_SEGMENTS; i += 1) {
        const x = i * (segWidth + gap);
        const fill = clamp01(activeSegments - i);
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = inactive;
        fillRoundedRect(ctx, x, 0, segWidth, height, 2);
        if (fill > 0) {
          ctx.globalAlpha = 0.42 + fill * 0.56;
          ctx.fillStyle = active;
          fillRoundedRect(ctx, x, 0, segWidth, height, 2);
        }
      }
      ctx.globalAlpha = 1;
    },
    [activeSegments, barPaint],
  );
  return (
    <div className={stale ? "node-list-gauge is-stale" : "node-list-gauge"}>
      <span className="node-list-gauge-value tabular">
        {value}
        {unit && <small>{unit}</small>}
      </span>
      <CanvasStrip className="node-list-gauge-track" height={8} redrawKey={redrawKey} draw={draw} />
    </div>
  );
}

// 一格两行的小堆叠(实时速率/在线到期共用):每行「值 + 可选单位」,可单独着色。
function StackLine({
  icon,
  value,
  unit,
  color,
}: {
  icon?: React.ReactNode;
  value: string;
  unit?: string;
  color?: string;
}) {
  return (
    <span className="node-list-line" style={color ? { color } : undefined}>
      {icon && <span className="node-list-line-icon">{icon}</span>}
      <span className="node-list-line-value tabular">
        {value}
        {unit && <small>{unit}</small>}
      </span>
    </span>
  );
}

// 流量列：累计 / 当期 / 今日 / 昨日 四行 × 标签 · 上行 · 下行 · 附注 四列对齐的小表，单行不换行。
// 附注列：累计行放配额占比，今日行放较昨日对比，昨日不完整时标签旁一个小图标（title 说明）。
// 累计是 vnstat 真累计（cumulativeUp/cumulativeDown），当期是本计费周期用量
// （node.trafficUp/trafficDown），两者不能混用。
function ListTrafficTable({
  cumulativeUp,
  cumulativeDown,
  periodUp,
  periodDown,
  quota,
  quotaColor,
  today,
  yesterday,
  yesterdayFailed = false,
}: {
  cumulativeUp: number;
  cumulativeDown: number;
  periodUp: number;
  periodDown: number;
  quota: string;
  quotaColor: string;
  today: TodayTrafficStat | null;
  yesterday: WindowTrafficResult | null;
  /** 昨日批量查询里该节点失败：无数据时显示“查询失败”，与“暂无数据”区分。 */
  yesterdayFailed?: boolean;
}) {
  const todayReady = today?.hasSamples === true;
  const yStat = yesterday?.stat;
  const yesterdayReady = yStat?.hasSamples === true;
  const incomplete = yesterdayReady && yesterday?.incomplete === true;
  return (
    <div className="node-list-traffic-table">
      <span className="node-list-traffic-label">累计</span>
      <span className="node-list-traffic-num">{formatBytes(cumulativeUp)}</span>
      <span className="node-list-traffic-num">{formatBytes(cumulativeDown)}</span>
      <span className="node-list-traffic-extra" style={{ color: quotaColor }} title="流量配额已用">
        {quota}
      </span>

      <span className="node-list-traffic-label">当期</span>
      <span className="node-list-traffic-num">{formatBytes(periodUp)}</span>
      <span className="node-list-traffic-num">{formatBytes(periodDown)}</span>
      <span className="node-list-traffic-extra" />

      <span className="node-list-traffic-label">今日</span>
      <span className="node-list-traffic-num">{todayReady ? formatBytes(today.trafficUp) : "—"}</span>
      <span className="node-list-traffic-num">{todayReady ? formatBytes(today.trafficDown) : "—"}</span>
      <span className="node-list-traffic-extra">
        {todayReady && yesterdayReady ? (
          <TrafficCompareBadge
            today={today.trafficUp + today.trafficDown}
            yesterday={yStat.trafficUp + yStat.trafficDown}
            incomplete={incomplete}
          />
        ) : null}
      </span>

      <span className="node-list-traffic-label">
        昨日
        {incomplete && (
          <span
            className="node-list-traffic-warn"
            title="昨日采样覆盖不足一整天，数据不完整，仅供参考"
            aria-label="昨日数据不完整，仅供参考"
            role="img"
          >
            <CircleAlert size={10} strokeWidth={2.4} aria-hidden />
          </span>
        )}
      </span>
      <span
        className="node-list-traffic-num is-muted"
        title={yesterdayFailed && !yesterdayReady ? "昨日流量查询失败，不是该节点无流量" : undefined}
      >
        {yesterdayReady
          ? formatBytes(yStat.trafficUp)
          : yesterdayFailed
            ? "查询失败"
            : "—"}
      </span>
      <span className="node-list-traffic-num is-muted">
        {yesterdayReady ? formatBytes(yStat.trafficDown) : "—"}
      </span>
      <span className="node-list-traffic-extra" />
    </div>
  );
}

// 网络列:当前延迟在上,聚合延迟柱状图在下(热力着色,与大卡同一视觉语言)。
function ListLatency({
  latency,
  loadState,
  hasRealHomepagePingBinding,
  pingIsAssigned,
  latencyColor,
  buckets,
  redrawKey,
  isOffline,
}: {
  isOffline: boolean;
  latency: number | null;
  loadState: PingOverviewTaskLoadState | undefined;
  hasRealHomepagePingBinding: boolean;
  pingIsAssigned: boolean;
  latencyColor: string;
  buckets: Parameters<typeof LatencyBars>[0]["buckets"];
  redrawKey: string;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const state = resolveListPingState(
    loadState,
    hasRealHomepagePingBinding,
    pingIsAssigned,
  );
  const status = formatListPingStatus(latency, state, isOffline);
  const showUnit = latency != null && !isOffline;
  const hoveredBucket = hoveredIndex == null ? null : (buckets[hoveredIndex] ?? null);
  const tooltip = hoveredBucket
    ? formatHealthBucketTooltip(hoveredBucket, "latency")
    : null;

  return (
    <div
      className="node-list-latency"
      data-ping-state={state}
      aria-label={`网络延迟 ${status.ariaText}`}
    >
      <span
        className="node-list-latency-value tabular"
        style={{ color: isOffline ? "var(--text-tertiary)" : latencyColor }}
        title={status.title}
      >
        {status.visibleText}
        {showUnit && <small>ms</small>}
      </span>
      <span className="node-list-latency-bars">
        <LatencyBars
          buckets={buckets}
          redrawKey={redrawKey}
          height={14}
          onHoverIndex={setHoveredIndex}
        />
        <HealthBucketTooltip text={tooltip} index={hoveredIndex} count={buckets.length} />
      </span>
    </div>
  );
}

const NodeRow = memo(function NodeRow({
  uuid,
  showCosts,
  dimmed = false,
  today,
  yesterday,
  yesterdayFailed = false,
}: {
  uuid: string;
  showCosts: boolean;
  dimmed?: boolean;
  today: TodayTrafficStat | null;
  yesterday: WindowTrafficResult | null;
  yesterdayFailed?: boolean;
}) {
  const { resolvedAppearance } = usePreferences();
  const colorsVersion = useMetricColorsVersion();
  const redrawKey = `${resolvedAppearance}:${colorsVersion}`;
  const model = useNodeCardModel(uuid, {
    pingBucketCount: LIST_PING_BUCKETS,
  });
  const offline = useOfflineDisplay(model.node?.online === false, model.node?.updatedAt);

  if (!model.node) {
    return <div className="node-list-row is-loading" aria-busy />;
  }

  const {
    node,
    traffic,
    ping,
    pingBuckets,
    footerTags,
    expire,
    expireColor,
    uptime,
    renewalPrice,
    latencyColor,
    hasRealHomepagePingBinding,
    loadFraction,
    upRate,
    downRate,
    isOffline,
    osName,
  } = model;
  const listPingState = resolveListPingState(
    ping.loadState,
    hasRealHomepagePingBinding,
    ping.isAssigned,
  );
  const listPingStatus = formatListPingStatus(ping.lastValue, listPingState, isOffline);
  const detailLabels = nodeDetailLinkLabels(node.name, osName);
  const usedPct = `${Math.round(clamp01(traffic.fraction) * 100)}%`;
  const rowLabel = [
    node.name,
    `系统 ${formatOsLabel(osName, node.os)}`,
    `CPU ${pctText(node.cpuPct)}`,
    `内存 ${pctText(node.ramPct)}`,
    `磁盘 ${pctText(node.diskPct)}`,
    `负载 ${node.load1.toFixed(2)}`,
    isOffline ? "上行 —" : `上行 ${upRate.value}${upRate.unit}`,
    isOffline ? "下行 —" : `下行 ${downRate.value}${downRate.unit}`,
    `流量使用 ${usedPct}`,
    `网络延迟 ${listPingStatus.ariaText}`,
    node.online === true ? "在线" : node.online === false ? "离线" : "状态未知",
    `运行 ${uptime.value}${uptime.unit}`,
    `到期 ${expire.value}${expire.unit}`,
    "查看详情",
  ].join("，");

  return (
    <Link
      to={`/instance/${encodeURIComponent(uuid)}`}
      data-node-uuid={uuid}
      className={clsx(
        "node-list-row",
        isOffline && "is-offline",
        dimmed && "is-hidden-node",
      )}
      title={detailLabels.title}
      aria-label={rowLabel}
    >
      <div className="node-list-cell node-list-node">
        <div className="node-list-node-text">
          <div className="node-list-node-head">
            <Flag region={node.region} size={14} />
            <span className="node-list-name" title={node.name}>
              {node.name}
            </span>
            {offline && <OfflineBadge display={offline} variant="compact" />}
          </div>
          {((showCosts && renewalPrice) || footerTags.length > 0) && (
            <div className="node-list-chips" title={footerTags.length > 0 ? joinTagTitle(footerTags) : undefined}>
              {showCosts && renewalPrice && (
                <span className="dstatus-price-chip">
                  <CircleDollarSign size={12} strokeWidth={2.2} />
                  {renewalPrice}
                </span>
              )}
              {footerTags.map((tag, index) => (
                <span
                  key={`${tag.label}-${index}`}
                  className="dstatus-tag-chip"
                  data-tag={tag.color}
                >
                  {tag.label}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="node-list-cell col-os">
        <OsLogo value={node.os} size={16} decorative />
        <span className="node-list-os-name" title={node.os || osName}>
          {formatOsLabel(osName, node.os)}
        </span>
      </div>

      <div className="node-list-cell col-metric">
        <ListGauge value={pctText(node.cpuPct)} fraction={node.cpuPct / 100} paint="var(--progress-cpu)" redrawKey={redrawKey} stale={isOffline} />
      </div>
      <div className="node-list-cell col-metric">
        <ListGauge value={pctText(node.ramPct)} fraction={node.ramPct / 100} paint="var(--progress-memory)" redrawKey={redrawKey} stale={isOffline} />
      </div>
      <div className="node-list-cell col-metric">
        <ListGauge value={pctText(node.diskPct)} fraction={node.diskPct / 100} paint="var(--progress-disk)" redrawKey={redrawKey} stale={isOffline} />
      </div>

      <div className="node-list-cell col-load">
        <ListGauge
          value={node.load1.toFixed(2)}
          unit=""
          fraction={loadFraction}
          paint="var(--progress-load)"
          redrawKey={redrawKey}
          stale={isOffline}
        />
      </div>

      <div className="node-list-cell col-live node-list-stack">
        <StackLine
          icon={<ArrowUp size={11} strokeWidth={2.4} />}
          value={isOffline ? "—" : upRate.value}
          unit={isOffline ? undefined : upRate.unit}
          color={isOffline ? "var(--stale-fg)" : speedRateInk(upRate.unit)}
        />
        <StackLine
          icon={<ArrowDown size={11} strokeWidth={2.4} />}
          value={isOffline ? "—" : downRate.value}
          unit={isOffline ? undefined : downRate.unit}
          color={isOffline ? "var(--stale-fg)" : speedRateInk(downRate.unit)}
        />
      </div>

      <div
        className="node-list-cell col-traffic"
        title={`剩余 ${traffic.remainingLabel} · ${traffic.detail}`}
      >
        <ListTrafficTable
          cumulativeUp={node.cumulativeUp}
          cumulativeDown={node.cumulativeDown}
          periodUp={node.trafficUp}
          periodDown={node.trafficDown}
          quota={usedPct}
          quotaColor={traffic.color}
          today={today}
          yesterday={yesterday}
          yesterdayFailed={yesterdayFailed}
        />
      </div>

      <div className="node-list-cell col-net">
        <ListLatency
          latency={ping.lastValue}
          loadState={ping.loadState}
          hasRealHomepagePingBinding={hasRealHomepagePingBinding}
          pingIsAssigned={ping.isAssigned}
          latencyColor={latencyColor}
          buckets={pingBuckets}
          redrawKey={redrawKey}
          isOffline={isOffline}
        />
      </div>

      <div className="node-list-cell col-life node-list-stack">
        <StackLine value={uptime.value} unit={uptime.unit} color="var(--progress-cpu)" />
        <StackLine value={expire.value} unit={expire.unit} color={expireColor} />
      </div>
    </Link>
  );
});

export function NodeListView({
  uuids,
  showCosts = true,
  hiddenUuids,
}: {
  uuids: string[];
  showCosts?: boolean;
  hiddenUuids?: ReadonlySet<string>;
}) {
  // 今日 / 昨日流量按整张列表批量查一次（metrics 一次请求，旧后端回退逐节点 records），
  // 行组件只吃结果，避免每行各发今日 + 昨日两次请求。
  const now = useMinuteClock();
  const todayQuery = useTodayTrafficStats(uuids, now, "summary");
  const yesterdayQuery = useYesterdayTrafficStats(uuids);
  const todayByUuid = useMemo(
    () => new Map(todayQuery.data?.rows.map((row) => [row.uuid, row] as const)),
    [todayQuery.data?.rows],
  );
  const yesterdayByUuid = yesterdayQuery.data?.byUuid;
  return (
    <div className="node-list-scroll">
      <div className="node-list">
        <div className="node-list-row node-list-head" aria-hidden>
          <div className="node-list-cell node-list-node">节点</div>
          <div className="node-list-cell col-os">系统</div>
          <div className="node-list-cell col-metric">CPU</div>
          <div className="node-list-cell col-metric">内存</div>
          <div className="node-list-cell col-metric">磁盘</div>
          <div className="node-list-cell col-load">负载</div>
          <div className="node-list-cell col-live">实时</div>
          <div className="node-list-cell col-traffic">
            <span className="node-list-traffic-head">
              <span>流量</span>
              <span className="is-num">
                <ArrowUp size={10} strokeWidth={2.4} aria-hidden />上行
              </span>
              <span className="is-num">
                <ArrowDown size={10} strokeWidth={2.4} aria-hidden />下行
              </span>
              <span />
            </span>
          </div>
          <div className="node-list-cell col-net">网络</div>
          <div className="node-list-cell col-life">在线 / 到期</div>
        </div>
        {uuids.map((uuid) => (
          <NodeRow
            key={uuid}
            uuid={uuid}
            showCosts={showCosts}
            dimmed={hiddenUuids?.has(uuid) ?? false}
            today={todayByUuid.get(uuid) ?? null}
            yesterday={yesterdayByUuid?.[uuid] ?? null}
            yesterdayFailed={Boolean(yesterdayQuery.data?.errors?.[uuid])}
          />
        ))}
      </div>
    </div>
  );
}
