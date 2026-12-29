import * as React from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { RateArrow, RatePlot } from "@/features/charts/RatePlot";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { RouteIconPopover } from "@/features/nodes/badges/RouteIconPopover";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { NodeResources, NodeState, UsageMeter } from "@/features/nodes/home/NodeReadings";
import { RateHistory } from "@/features/nodes/hooks/useDashboard";
import type { OfflineDisplay } from "@/features/nodes/model/offlineStatus";
import type { UptimeSummary } from "@/features/nodes/model/uptime";
import { MultiPingStatus } from "@/features/ping/MultiPingStatus";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import { useNodeYesterdayTraffic } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { yesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import { formatByteRateLabel, formatBytes } from "@/utils/format";
import { pingQualityOf } from "./pingQuality";
import { pingRowsOf, StaleNote, TagChips, useStyledCard, type StyledCardProps } from "./shared";
import { SinglePingQuality } from "./SinglePingQuality";
import type { ReadyCardModel } from "./styledReadings";

interface CompactNodeCardProps extends StyledCardProps {
  /** 大卡：不受小卡的显示开关限制，标签与 Ping 图更宽松。 */
  large?: boolean;
}

const LARGE_MAX_TAGS = 8;
const COMPACT_MAX_TAGS = 3;

/** 大卡 / 小卡 · 经典风格：同一套分区，大卡放开小卡的可选项。 */
export const CompactNodeCard = React.memo(function CompactNodeCard({
  uuid,
  large = false,
  showTodayTraffic,
  showCosts,
}: CompactNodeCardProps) {
  const { themeSettings, model, offline, uptime, cardRef, todayLabel } = useStyledCard(uuid);
  const yesterday = useNodeYesterdayTraffic(uuid, showTodayTraffic);
  if (!model.node) {
    return <div className="lp-panel home-skeleton-card" aria-busy />;
  }
  const { node, isOffline, homepagePingLines } = model;
  const density = large ? "large" : "compact";
  const showMultiPing = !isOffline && homepagePingLines.length === HOMEPAGE_MULTI_PING_TASK_COUNT;

  return (
    <article ref={cardRef} className="lp-node lp-panel" data-offline={isOffline}>
      <CardHeader model={model} offline={offline} showTodayTraffic={showTodayTraffic} />
      <CardChips model={model} large={large} />
      {offline && <StaleNote uuid={uuid} lastSeen={offline.lastSeenLabel} />}
      <NodeResources node={node} />
      <LiveRates model={model} />
      <UsageMeter
        model={model}
        showTotal={large || themeSettings.compactShowTrafficTotal}
        todayLabel={showTodayTraffic ? todayLabel : null}
        yesterday={showTodayTraffic ? yesterdayUsage(yesterday) : null}
      />
      <div className="lp-ping-section">
        {showMultiPing ? (
          <MultiPingStatus lines={homepagePingLines} density={density} />
        ) : (
          <SinglePingQuality {...pingQualityOf(model)} density={density} />
        )}
      </div>
      <CardFooter
        model={model}
        uptime={uptime}
        showOnline={!isOffline && (large || themeSettings.compactShowUptime)}
        showExpire={large || themeSettings.compactShowBilling}
        showCosts={showCosts}
      />
    </article>
  );
});

interface CardHeaderProps {
  model: ReadyCardModel;
  offline: OfflineDisplay | null;
  showTodayTraffic: boolean;
}

function CardHeader({ model, offline, showTodayTraffic }: CardHeaderProps) {
  const { node, osName } = model;
  const href = `/instance/${encodeURIComponent(node.uuid)}`;
  return (
    <div className="lp-logo">
      <span className="lp-id">
        <span className="lp-flag">
          <Flag region={node.region} size={28} />
        </span>
      </span>
      <div className="lp-identity">
        <Link to={href} className="lp-name" title={node.name}>
          {node.name || node.uuid}
        </Link>
        <div className="lp-meta">
          {osName} · {node.cpu_cores || "—"} 核 · {formatBytes(node.ramTotal)}
        </div>
      </div>
      {offline ? (
        <OfflineBadge display={offline} variant="compact" />
      ) : (
        <NodeState model={model} rows={pingRowsOf(model)} />
      )}
      {showTodayTraffic && <NodeTodayTrafficPopover uuid={node.uuid} size={15} />}
      <Link className="lp-link" aria-label={`查看 ${node.name} 详情`} to={href}>
        <ChevronRight size={17} />
      </Link>
    </div>
  );
}

function CardChips({ model, large }: { model: ReadyCardModel; large: boolean }) {
  const { node, carrierRoutes, subtitle } = model;
  const tags = large ? model.cardFooterTags : model.compactFooterTags;
  if (!node.ipv4 && !node.ipv6 && carrierRoutes.length === 0 && tags.length === 0 && !subtitle) {
    return null;
  }
  return (
    <div className="lp-tags lp-card-chips">
      <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={node.uuid} />
      <CarrierRouteBadge routes={carrierRoutes} />
      <RouteIconPopover routes={carrierRoutes} />
      <TagChips tags={tags} max={large ? LARGE_MAX_TAGS : COMPACT_MAX_TAGS} />
      {subtitle && (
        <span className="lp-subtitle" title={subtitle}>
          {subtitle}
        </span>
      )}
    </div>
  );
}

/** 实时速率与走势：有历史记录时画带时间的历史，否则画本次会话的实时点。离线不画走势。 */
function LiveRates({ model }: { model: ReadyCardModel }) {
  const { node, trafficTrend, isOffline } = model;
  const history = React.useContext(RateHistory)[node.uuid];
  const hasHistory = history != null && history.length > 1;
  const live = trafficTrend.up.map((point, i) => ({
    up: point.value,
    down: trafficTrend.down[i]?.value ?? 0,
    timeMs: i,
  }));
  return (
    <div className="lp-net">
      <div className="lp-split">
        <span className="lp-row">
          <RateArrow up />
          {isOffline ? "—" : formatByteRateLabel(node.netUp)}
        </span>
        <span className="lp-row">
          <RateArrow />
          {isOffline ? "—" : formatByteRateLabel(node.netDown)}
        </span>
      </div>
      {!isOffline && <RatePlot points={hasHistory ? history : live} timed={hasHistory} />}
    </div>
  );
}

interface CardFooterProps {
  model: ReadyCardModel;
  uptime: UptimeSummary | null;
  showOnline: boolean;
  showExpire: boolean;
  showCosts: boolean;
}

function CardFooter({ model, uptime, showOnline, showExpire, showCosts }: CardFooterProps) {
  if (!uptime && !showOnline && !showExpire) {
    return null;
  }
  return (
    <div className="lp-foot">
      {uptime && (
        <span>
          24h 可用率 <UptimeBadge uuid={model.node.uuid} summary={uptime} density="compact" />
        </span>
      )}
      {showOnline && (
        <span>
          {uptime && <Separator />}
          在线{" "}
          <b className="lp-foot-val">
            {model.uptime.value}
            {model.uptime.unit}
          </b>
        </span>
      )}
      {showExpire && <Renewal model={model} price={showCosts ? model.renewalPrice : null} />}
    </div>
  );
}

function Renewal({ model, price }: { model: ReadyCardModel; price: string | null }) {
  const { expire, expireColor } = model;
  const hasExpire = Boolean(expire.value) && expire.value !== "—";
  return (
    <span className="lp-expire">
      {price && <span className="lp-price">{price}</span>}
      {price && hasExpire && <Separator />}
      <span style={{ color: expireColor }}>
        {expire.value}
        {expire.unit}
        {expire.unit ? "后到期" : ""}
      </span>
    </span>
  );
}

function Separator(): ReactNode {
  return (
    <span className="lp-sep" aria-hidden>
      ·
    </span>
  );
}
