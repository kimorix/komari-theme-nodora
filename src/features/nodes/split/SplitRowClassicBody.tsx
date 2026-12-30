import { clsx } from "clsx";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { formatPercentValue } from "@/features/nodes/cards/nodeCardShared";
import { inkVar, uptimeInkTone, usageInkTone } from "@/features/nodes/model/metricTone";
import { formatUptimePercent } from "@/features/nodes/model/uptime";
import { formatCompactBytes } from "@/utils/format";
import type { SplitRowBodyProps } from "./SplitRowBody";

type SplitNode = SplitRowBodyProps["node"];

function cpuInk(node: SplitNode) {
  const tone = usageInkTone(node.cpuPct);
  return tone ? { color: inkVar(tone) } : undefined;
}

/**
 * 经典行：状态点 · 旗 · 名称 / 地区 | CPU 短条 + 数字 | ↑↓ 速率 | 24h 可用率。
 * 离线行把 CPU 与速率合成“最后 hh:mm”，名称与旗灰化。
 */
export function SplitRowClassicBody({
  node,
  subtitle,
  offline,
  offlineBadge,
  lastSeenLabel,
  uptimePct,
}: SplitRowBodyProps) {
  return (
    <>
      <span className={clsx("node-split-dot", offline && "is-off")} aria-hidden />
      <span className="node-split-row-id">
        <span className="node-split-row-name">
          <Flag region={node.region} size={14} decorative />
          <span className="node-split-row-title" title={node.name}>
            {node.name}
          </span>
        </span>
        <span className="node-split-row-sub">
          {offline ? (
            <span className="node-split-off">{offlineBadge ?? "离线"}</span>
          ) : (
            <span className="node-split-region">{subtitle}</span>
          )}
        </span>
      </span>
      {offline ? (
        <span className="node-split-offcell">{lastSeenLabel ? `最后 ${lastSeenLabel}` : ""}</span>
      ) : (
        <RowMetrics node={node} />
      )}
      <span
        className="node-split-uptime tabular"
        style={uptimePct == null ? undefined : { color: inkVar(uptimeInkTone(uptimePct)) }}
        title="24 小时可用率"
      >
        {uptimePct == null ? "—" : formatUptimePercent(uptimePct)}
      </span>
    </>
  );
}

function RowMetrics({ node }: { node: SplitNode }) {
  return (
    <>
      <span className="node-split-cpu">
        <span className="node-split-minibar" aria-hidden>
          <i style={{ width: `${Math.max(2, Math.min(100, node.cpuPct))}%` }} />
        </span>
        <b className="tabular" style={cpuInk(node)}>
          {formatPercentValue(node.cpuPct)}
          <small>%</small>
        </b>
      </span>
      <span className="node-split-rate tabular">
        <span>
          <ArrowUp size={10} aria-hidden className="node-split-up" />
          {formatCompactBytes(node.netUp)}
        </span>
        <span>
          <ArrowDown size={10} aria-hidden className="node-split-dn" />
          {formatCompactBytes(node.netDown)}
        </span>
      </span>
    </>
  );
}
