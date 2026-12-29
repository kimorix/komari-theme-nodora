import * as React from "react";
import type { ReadyCardModel } from "@/features/nodes/cards/styledReadings";
import type { ListPingState, ListPingStatus } from "@/features/nodes/model/listPing";
import { HealthBucketTooltip } from "@/features/ping/HealthBucketTooltip";
import { LatencyBars } from "@/features/ping/LatencyBars";
import { formatHealthBucketTooltip } from "@/features/ping/pingBucketText";

interface ListLatencyProps {
  model: ReadyCardModel;
  state: ListPingState;
  status: ListPingStatus;
  redrawKey: string;
}

/** 网络列：当前延迟在上，聚合延迟柱状图在下（热力着色，与大卡同一视觉语言）。 */
export function ListLatency({ model, state, status, redrawKey }: ListLatencyProps) {
  const { ping, pingBuckets, latencyColor, isOffline } = model;
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);
  const hoveredBucket = hoveredIndex == null ? null : pingBuckets[hoveredIndex];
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
        {ping.lastValue != null && !isOffline && <small>ms</small>}
      </span>
      <span className="node-list-latency-bars">
        <LatencyBars
          buckets={pingBuckets}
          redrawKey={redrawKey}
          height={14}
          onHoverIndex={setHoveredIndex}
        />
        <HealthBucketTooltip
          text={hoveredBucket ? formatHealthBucketTooltip(hoveredBucket, "latency") : null}
          index={hoveredIndex}
          count={pingBuckets.length}
        />
      </span>
    </div>
  );
}
