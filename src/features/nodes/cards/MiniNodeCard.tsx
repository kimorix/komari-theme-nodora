import * as React from "react";
import type { CSSProperties, PointerEvent, ReactNode } from "react";
import "@/features/nodes/cards/styles/mini-node-card.css";
import { NavLink } from "react-router";
import { clsx } from "clsx";
import {
  ArrowDown,
  ArrowUp,
  CircleDollarSign,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  type LucideIcon,
} from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { StaleBars } from "@/features/nodes/badges/StaleBars";
import { useNodeCardModel } from "@/features/nodes/hooks/useNodeCardModel";
import { useOfflineDisplay } from "@/features/nodes/hooks/useOfflineDisplay";
import { speedRateInk } from "@/features/nodes/model/metricTone";
import type { OfflineDisplay } from "@/features/nodes/model/offlineStatus";
import { HealthBucketTooltip } from "@/features/ping/HealthBucketTooltip";
import { formatHealthBucketTooltip } from "@/features/ping/pingBucketText";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import type { PingOverviewBucket } from "@/types/komari";
import { formatBytes, type ByteRateDisplay } from "@/utils/format";
import { supportsFineHover } from "@/utils/mediaQuery";
import { clamp01 } from "@/utils/numbers";
import { DayPairs } from "./MiniPairs";
import {
  getBarSlot,
  healthBarSlotModel,
  joinTagTitle,
  nodeDetailLinkLabels,
} from "./nodeCardShared";
import {
  hasStalePing,
  PING_STALE_TITLE,
  pingMetricOf,
  pingQualityOf,
  type PingKind,
  type PingQuality,
} from "./pingQuality";
import type { StyledCardProps } from "./shared";
import {
  resourceReading,
  resourcesOf,
  type ReadyCardModel,
  type ResourceKey,
  type ResourceMetric,
} from "./styledReadings";

const HEALTH_BAR_COUNT = 24;

/** 迷你 · 经典风格：固定的巡检布局，不跟随小卡的可选指标开关；数据仍走共享模型。 */
export const MiniNodeCard = React.memo(function MiniNodeCard({
  uuid,
  showTodayTraffic,
  showCosts,
}: StyledCardProps) {
  const model = useNodeCardModel(uuid, { pingBucketCount: HEALTH_BAR_COUNT });
  const offline = useOfflineDisplay(model.node?.online === false, model.node?.updatedAt);
  if (!model.node) {
    return <article className="mini-node-card animate-pulse" aria-busy />;
  }
  const { isOffline } = model;
  return (
    <article className={clsx("mini-node-card", isOffline && "is-offline")}>
      <MiniHeader model={model} showTodayTraffic={showTodayTraffic} offline={offline} />
      <MiniChips model={model} price={showCosts ? model.renewalPrice : null} />
      <div className="mini-node-vitals">
        {resourcesOf(model).map((metric) => (
          <MiniMetricBar key={metric.key} metric={metric} stale={isOffline} />
        ))}
      </div>
      <MiniFlow model={model} />
      {showTodayTraffic && (
        <div className="mini-pairs">
          <DayPairs uuid={uuid} />
        </div>
      )}
      <MiniHealth {...pingQualityOf(model)} />
    </article>
  );
});

interface MiniHeaderProps {
  model: ReadyCardModel;
  showTodayTraffic: boolean;
  offline: OfflineDisplay | null;
}

function MiniHeader({ model, showTodayTraffic, offline }: MiniHeaderProps) {
  const { node, osName } = model;
  const detailLabels = nodeDetailLinkLabels(node.name, osName);
  const detailHref = `/instance/${encodeURIComponent(node.uuid)}`;
  return (
    <header className="mini-node-header">
      <Flag region={node.region} size={14} />
      <NavLink viewTransition to={detailHref} className="mini-node-title" title={node.name}>
        {node.name}
      </NavLink>
      {offline && <OfflineBadge display={offline} variant="short" />}
      {showTodayTraffic && <NodeTodayTrafficPopover uuid={node.uuid} size={13} />}
      <NavLink viewTransition
        to={detailHref}
        className="mini-node-os"
        title={detailLabels.title}
        aria-label={detailLabels.ariaLabel}
      >
        <OsLogo value={node.os} size={14} decorative />
      </NavLink>
    </header>
  );
}

/** 价格胶囊排最前保底；标签放不下时整枚隐藏，完整列表保留在 tooltip。 */
function MiniChips({ model, price }: { model: ReadyCardModel; price: string | null }) {
  const { node, footerTags: tags } = model;
  if (!price && tags.length === 0 && !node.ipv4 && !node.ipv6) {
    return null;
  }
  return (
    <div className="mini-node-chip-row">
      {price && (
        <span className="mini-node-price-tag" title={`续费价格 ${price}`}>
          <CircleDollarSign size={11} strokeWidth={2.2} />
          {price}
        </span>
      )}
      <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={node.uuid} />
      {tags.length > 0 && (
        <div className="mini-node-tag-lane" title={joinTagTitle(tags)}>
          {tags.map((tag, index) => (
            <span key={`${tag.label}-${index}`} className="mini-node-tag" data-tag={tag.color}>
              {tag.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const RESOURCE_ICON: Record<ResourceKey, LucideIcon> = {
  cpu: Cpu,
  memory: MemoryStick,
  disk: HardDrive,
  load: Gauge,
};

function MiniMetricBar({ metric, stale }: { metric: ResourceMetric; stale: boolean }) {
  const Icon = RESOURCE_ICON[metric.key];
  const { value, unit } = resourceReading(metric);
  const style = {
    "--mini-metric-fill": `${clamp01(metric.fraction) * 100}%`,
    "--mini-metric-color": stale ? "var(--stale-bar)" : metric.color,
  } as CSSProperties;
  return (
    <div className={clsx("metric-item", stale && "is-stale")}>
      <div className="mini-metric-head">
        <span className="mini-metric-label">
          <Icon size={12} strokeWidth={2} />
          {metric.label}
        </span>
        <span
          className="mini-metric-value tabular"
          title={`${metric.label} ${value}${unit}${stale ? " · 最后已知" : ""}`}
        >
          <strong>{value}</strong>
          {unit && <small>{unit}</small>}
        </span>
      </div>
      <span className="mini-metric-track" style={style} aria-hidden />
    </div>
  );
}

/** 左栏实时速率，右栏累计流量；每栏均按上行、下行排列。 */
function MiniFlow({ model }: { model: ReadyCardModel }) {
  const { node, isOffline } = model;
  return (
    <div className="mini-node-flow">
      <div className="mini-node-flow-group" aria-label="实时网速">
        <MiniRateRow
          icon={<ArrowUp size={12} strokeWidth={2.4} />}
          rate={model.upRate}
          stale={isOffline}
          title="实时上行"
        />
        <MiniRateRow
          icon={<ArrowDown size={12} strokeWidth={2.4} />}
          rate={model.downRate}
          stale={isOffline}
          title="实时下行"
        />
      </div>
      <div className="mini-node-flow-group" aria-label="累计流量">
        <MiniFlowRow
          icon={<ArrowUp size={12} strokeWidth={2.2} />}
          value={formatBytes(node.cumulative.up)}
          title="累计上行"
        />
        <MiniFlowRow
          icon={<ArrowDown size={12} strokeWidth={2.2} />}
          value={formatBytes(node.cumulative.down)}
          title="累计下行"
        />
      </div>
    </div>
  );
}

interface MiniFlowRowProps {
  icon: ReactNode;
  value: string;
  unit?: string;
  color?: string;
  title: string;
}

function MiniFlowRow({ icon, value, unit = "", color, title }: MiniFlowRowProps) {
  return (
    <span
      className="mini-node-flow-row"
      style={color ? { color } : undefined}
      title={title}
      aria-label={`${title} ${value}${unit}`}
    >
      <span className="mini-node-flow-arrow">{icon}</span>
      <strong className="tabular">
        {value}
        {unit && <small>{unit}</small>}
      </strong>
    </span>
  );
}

interface MiniRateRowProps extends Pick<MiniFlowRowProps, "icon" | "title"> {
  rate: ByteRateDisplay;
  stale: boolean;
}

function MiniRateRow({ rate, stale, ...row }: MiniRateRowProps) {
  if (stale) {
    return <MiniFlowRow {...row} value="—" color="var(--stale-fg)" />;
  }
  return <MiniFlowRow {...row} {...rate} color={speedRateInk(rate.unit)} />;
}

/** 延迟 / 丢包必显；用内联 SVG，避免每张迷你卡创建 Canvas 与观察器。 */
const MiniHealth = React.memo(function MiniHealth(quality: PingQuality) {
  return (
    <div
      className="mini-node-health"
      data-ping-state={quality.ping.loadState ?? "ready"}
      title={hasStalePing(quality) ? PING_STALE_TITLE : undefined}
    >
      <MiniHealthItem kind="latency" quality={quality} />
      <MiniHealthItem kind="loss" quality={quality} />
    </div>
  );
});

function MiniHealthItem({ kind, quality }: { kind: PingKind; quality: PingQuality }) {
  const { Icon, label, value, unit, ink, empty } = pingMetricOf(quality, kind);
  if (quality.isOffline) {
    return (
      <MiniHealthFrame icon={<Icon size={12} strokeWidth={2} />} label={label} ink="var(--stale-fg)" value="—">
        <StaleBars count={HEALTH_BAR_COUNT} className="mini-stale-bars" />
      </MiniHealthFrame>
    );
  }
  return (
    <MiniHealthFrame
      icon={<Icon size={12} strokeWidth={2} />}
      label={label}
      ink={ink}
      value={
        value == null ? (
          <span className="mini-node-health-empty">{empty.text}</span>
        ) : (
          <>
            {value}
            <small>{unit}</small>
          </>
        )
      }
    >
      <MiniHealthBars kind={kind} buckets={quality.pingBuckets} />
    </MiniHealthFrame>
  );
}

interface MiniHealthFrameProps {
  icon: ReactNode;
  label: string;
  ink: string;
  value: ReactNode;
  children: ReactNode;
}

function MiniHealthFrame({ icon, label, ink, value, children }: MiniHealthFrameProps) {
  return (
    <div className="mini-node-health-item">
      <div className="mini-node-health-head">
        <span className="mini-node-health-label">
          {icon}
          {label}
        </span>
        <strong className="mini-node-health-value tabular" style={{ color: ink }}>
          {value}
        </strong>
      </div>
      {children}
    </div>
  );
}

const BAR_SLOT = 4;
const BAR_WIDTH = 3;
const BAR_VIEW_HEIGHT = 16;

function MiniHealthBars({ buckets, kind }: { buckets: PingOverviewBucket[]; kind: PingKind }) {
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);
  const hoveredBucket = hoveredIndex == null ? null : buckets[hoveredIndex];
  const width = Math.max(1, buckets.length * BAR_SLOT - (BAR_SLOT - BAR_WIDTH));

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!supportsFineHover(event.pointerType)) {
      setHoveredIndex(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setHoveredIndex(getBarSlot(event.clientX - rect.left, rect.width, buckets.length));
  };

  return (
    <div className="mini-health-chart-wrap">
      <svg
        className="mini-health-bars"
        viewBox={`0 0 ${width} ${BAR_VIEW_HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHoveredIndex(null)}
      >
        {buckets.map((bucket, index) => {
          const slot = healthBarSlotModel(bucket, kind);
          const barHeight = BAR_VIEW_HEIGHT * slot.heightFraction;
          return (
            <rect
              key={bucket.index}
              className="mini-health-bar"
              x={index * BAR_SLOT}
              y={BAR_VIEW_HEIGHT - barHeight}
              width={BAR_WIDTH}
              height={barHeight}
              rx="1.25"
              fill={slot.color}
              opacity={slot.alpha}
            />
          );
        })}
      </svg>
      <HealthBucketTooltip
        text={hoveredBucket ? formatHealthBucketTooltip(hoveredBucket, kind) : null}
        index={hoveredIndex}
        count={buckets.length}
      />
    </div>
  );
}
