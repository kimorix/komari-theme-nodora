import { memo, type ReactNode } from "react";
import { Link } from "react-router";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, CircleDollarSign } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import {
  formatOsLabel,
  joinTagTitle,
  nodeDetailLinkLabels,
} from "@/features/nodes/cards/nodeCardShared";
import { resourcesOf, type ReadyCardModel } from "@/features/nodes/cards/styledReadings";
import { useMetricColorsVersion } from "@/features/nodes/hooks/useMetricColors";
import { useNodeCardModel } from "@/features/nodes/hooks/useNodeCardModel";
import { useOfflineDisplay } from "@/features/nodes/hooks/useOfflineDisplay";
import {
  formatListPingStatus,
  resolveListPingState,
  type ListPingStatus,
} from "@/features/nodes/model/listPing";
import { speedRateInk } from "@/features/nodes/model/metricTone";
import { usePreferences } from "@/hooks/usePreferences";
import type { ByteRateDisplay } from "@/utils/format";
import { clamp01 } from "@/utils/numbers";
import { ListGauge } from "./ListGauge";
import { ListLatency } from "./ListLatency";
import { ListTrafficTable } from "./ListTrafficTable";
import type { NodeListRowProps } from "./useListTraffic";

// 列表网络列的延迟柱数：比卡片（24）少，配窄列宽，柱子仍清晰可读。
const LIST_PING_BUCKETS = 12;

function pctText(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return "0";
  }
  return value >= 10 ? Math.round(value).toString() : value.toFixed(1);
}

function onlineText(online: boolean | null | undefined): string {
  if (online == null) {
    return "状态未知";
  }
  return online ? "在线" : "离线";
}

/** 整行是一个链接，读屏只读 aria-label：把一行的要点读全。 */
function rowLabelOf(model: ReadyCardModel, quota: string, ping: ListPingStatus): string {
  const { node, osName, isOffline, uptime, expire } = model;
  const rate = ({ value, unit }: ByteRateDisplay) => (isOffline ? "—" : `${value}${unit}`);
  return [
    node.name,
    `系统 ${formatOsLabel(osName, node.os)}`,
    `CPU ${pctText(node.cpuPct)}`,
    `内存 ${pctText(node.ramPct)}`,
    `磁盘 ${pctText(node.diskPct)}`,
    `负载 ${node.load1.toFixed(2)}`,
    `上行 ${rate(model.upRate)}`,
    `下行 ${rate(model.downRate)}`,
    `流量使用 ${quota}`,
    `网络延迟 ${ping.ariaText}`,
    onlineText(node.online),
    `运行 ${uptime.value}${uptime.unit}`,
    `到期 ${expire.value}${expire.unit}`,
    "查看详情",
  ].join("，");
}

/** 经典列表的一行。 */
export const NodeListRow = memo(function NodeListRow({
  uuid,
  showCosts,
  dimmed,
  ...daily
}: NodeListRowProps) {
  const { resolvedAppearance } = usePreferences();
  const redrawKey = `${resolvedAppearance}:${useMetricColorsVersion()}`;
  const model = useNodeCardModel(uuid, { pingBucketCount: LIST_PING_BUCKETS });
  const offline = useOfflineDisplay(model.node?.online === false, model.node?.updatedAt);
  if (!model.node) {
    return <div className="node-list-row is-loading" aria-busy />;
  }

  const { node, traffic, ping, uptime, expire, isOffline, osName } = model;
  const pingState = resolveListPingState(
    ping.loadState,
    model.hasRealHomepagePingBinding,
    ping.isAssigned,
  );
  const pingStatus = formatListPingStatus(ping.lastValue, pingState, isOffline);
  const quota = `${Math.round(clamp01(traffic.fraction) * 100)}%`;

  return (
    <Link
      to={`/instance/${encodeURIComponent(uuid)}`}
      data-node-uuid={uuid}
      className={clsx("node-list-row", isOffline && "is-offline", dimmed && "is-hidden-node")}
      title={nodeDetailLinkLabels(node.name, osName).title}
      aria-label={rowLabelOf(model, quota, pingStatus)}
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
          <RowChips price={showCosts ? model.renewalPrice : null} tags={model.footerTags} />
        </div>
      </div>

      <div className="node-list-cell col-os">
        <OsLogo value={node.os} size={16} decorative />
        <span className="node-list-os-name" title={node.os || osName}>
          {formatOsLabel(osName, node.os)}
        </span>
      </div>

      {resourcesOf(model).map(({ key, fraction, color }) => (
        <div
          key={key}
          className={clsx("node-list-cell", key === "load" ? "col-load" : "col-metric")}
        >
          <ListGauge
            value={
              key === "load"
                ? node.load1.toFixed(2)
                : pctText({ cpu: node.cpuPct, memory: node.ramPct, disk: node.diskPct }[key])
            }
            unit={key === "load" ? "" : "%"}
            fraction={fraction}
            paint={color}
            redrawKey={redrawKey}
            stale={isOffline}
          />
        </div>
      ))}

      <div className="node-list-cell col-live node-list-stack">
        <RateLine icon={<ArrowUp size={11} strokeWidth={2.4} />} rate={model.upRate} stale={isOffline} />
        <RateLine
          icon={<ArrowDown size={11} strokeWidth={2.4} />}
          rate={model.downRate}
          stale={isOffline}
        />
      </div>

      <div
        className="node-list-cell col-traffic"
        title={`剩余 ${traffic.remainingLabel} · ${traffic.detail}`}
      >
        <ListTrafficTable model={model} quota={quota} daily={daily} />
      </div>

      <div className="node-list-cell col-net">
        <ListLatency model={model} state={pingState} status={pingStatus} redrawKey={redrawKey} />
      </div>

      <div className="node-list-cell col-life node-list-stack">
        <StackLine {...uptime} color="var(--progress-cpu)" />
        <StackLine {...expire} color={model.expireColor} />
      </div>
    </Link>
  );
});

function RowChips({ price, tags }: { price: string | null; tags: ReadyCardModel["footerTags"] }) {
  if (!price && tags.length === 0) {
    return null;
  }
  return (
    <div className="node-list-chips" title={tags.length > 0 ? joinTagTitle(tags) : undefined}>
      {price && (
        <span className="dstatus-price-chip">
          <CircleDollarSign size={12} strokeWidth={2.2} />
          {price}
        </span>
      )}
      {tags.map((tag, index) => (
        <span key={`${tag.label}-${index}`} className="dstatus-tag-chip" data-tag={tag.color}>
          {tag.label}
        </span>
      ))}
    </div>
  );
}

interface StackLineProps {
  icon?: ReactNode;
  value: string;
  unit?: string;
  color: string;
}

/** 一格两行的小堆叠（实时速率、在线 / 到期共用）：每行“值 + 可选单位”，单独着色。 */
function StackLine({ icon, value, unit, color }: StackLineProps) {
  return (
    <span className="node-list-line" style={{ color }}>
      {icon && <span className="node-list-line-icon">{icon}</span>}
      <span className="node-list-line-value tabular">
        {value}
        {unit && <small>{unit}</small>}
      </span>
    </span>
  );
}

function RateLine({
  icon,
  rate,
  stale,
}: {
  icon: ReactNode;
  rate: ByteRateDisplay;
  stale: boolean;
}) {
  if (stale) {
    return <StackLine icon={icon} value="—" color="var(--stale-fg)" />;
  }
  return <StackLine icon={icon} {...rate} color={speedRateInk(rate.unit)} />;
}
