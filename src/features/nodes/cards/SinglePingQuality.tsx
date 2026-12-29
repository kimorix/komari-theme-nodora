import * as React from "react";
import { clsx } from "clsx";
import { StaleBars } from "@/features/nodes/badges/StaleBars";
import { useMetricColorsVersion } from "@/features/nodes/hooks/appliedPalette";
import { usePreferences } from "@/hooks/usePreferences";
import {
  hasStalePing,
  PING_STALE_TITLE,
  PingChart,
  PingChartTooltip,
  pingMetricOf,
  usePingHover,
  type PingHover,
  type PingKind,
  type PingQuality,
} from "./pingQuality";

const KINDS: readonly PingKind[] = ["latency", "loss"];
const BAR_HEIGHT = { large: 11, compact: 9 } as const;

interface SinglePingQualityProps extends PingQuality {
  density: keyof typeof BAR_HEIGHT;
}

/** 经典大卡 / 小卡的单条 Ping：延迟与丢包各占一列，与三网版 MultiPingStatus 同一排版。 */
export const SinglePingQuality = React.memo(function SinglePingQuality({
  density,
  ...quality
}: SinglePingQualityProps) {
  const { resolvedAppearance } = usePreferences();
  const redrawKey = `${resolvedAppearance}:${useMetricColorsVersion()}`;
  const hover = usePingHover();
  return (
    <div
      className={clsx("multi-ping-status", `is-${density}`, "lp-single-ping")}
      role="group"
      aria-label="延迟与丢包"
      title={hasStalePing(quality) ? PING_STALE_TITLE : undefined}
    >
      <div className="multi-ping-columns">
        {KINDS.map((kind) => (
          <PingColumn
            key={kind}
            kind={kind}
            quality={quality}
            hover={hover}
            redrawKey={redrawKey}
            barHeight={BAR_HEIGHT[density]}
          />
        ))}
      </div>
    </div>
  );
});

interface PingColumnProps {
  kind: PingKind;
  quality: PingQuality;
  hover: PingHover;
  redrawKey: string;
  barHeight: number;
}

function PingColumn({ kind, quality, hover, redrawKey, barHeight }: PingColumnProps) {
  const { Icon, label, value, unit, ink, empty } = pingMetricOf(quality, kind);
  const { isOffline, pingBuckets, shouldRenderPingBars } = quality;
  const known = !isOffline && value != null;
  const text = isOffline ? "—" : (value ?? empty.text);
  return (
    <div className="multi-ping-metric-row">
      <div className="multi-ping-metric-head">
        <span className="multi-ping-name-wrap">
          <Icon size={11} />
          <span className="multi-ping-name">{label}</span>
        </span>
        <strong
          className="multi-ping-value tabular"
          style={{ color: known ? ink : "var(--text-tertiary)" }}
          title={value == null ? empty.title : undefined}
        >
          {text}
          {known && <small>{unit}</small>}
        </strong>
      </div>
      <span className="multi-ping-buckets">
        {isOffline || !shouldRenderPingBars ? (
          <StaleBars />
        ) : (
          <PingChart
            kind={kind}
            buckets={pingBuckets}
            hover={hover}
            redrawKey={redrawKey}
            height={barHeight}
          />
        )}
        <PingChartTooltip kind={kind} buckets={pingBuckets} hover={hover} />
      </span>
    </div>
  );
}
