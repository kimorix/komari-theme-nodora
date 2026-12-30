import * as React from "react";
import {
  hasStalePing,
  PING_STALE_TITLE,
  PingChart,
  PingChartTooltip,
  pingMetricOf,
  usePingHover,
  type PingHover,
  type PingKind,
  type PingMetric,
  type PingQuality,
} from "@/features/nodes/cards/pingQuality";
import { StaleBars } from "@/features/nodes/badges/StaleBars";

const KINDS: readonly PingKind[] = ["latency", "loss"];
const LABEL: Record<PingKind, string> = { latency: "延迟", loss: "丢包率" };

interface PingHealthProps extends PingQuality {
  redrawKey: string;
}

/**
 * 网络质量分区：单条 Ping 的延迟与丢包两块。
 * memo：父组件每秒随指标刷新，而 ping 约 60 秒才变，两张图跳过其间的渲染。
 */
export const PingHealth = React.memo(function PingHealth({ redrawKey, ...quality }: PingHealthProps) {
  const hover = usePingHover();
  return (
    <div className="card-metric-section server-health-grid">
      {KINDS.map((kind) => (
        <PingBlock
          key={kind}
          kind={kind}
          quality={quality}
          hover={hover}
          redrawKey={redrawKey}
        />
      ))}
    </div>
  );
});

interface PingBlockProps {
  kind: PingKind;
  quality: PingQuality;
  hover: PingHover;
  redrawKey: string;
}

function PingBlock({ kind, quality, hover, redrawKey }: PingBlockProps) {
  const metric = pingMetricOf(quality, kind);
  const { Icon, value, ink } = metric;
  return (
    <div className="server-health-block">
      <div className="server-health-head">
        <div className="server-health-label">
          <Icon size={13} strokeWidth={2} />
          <span>{LABEL[kind]}</span>
        </div>
        <span
          className="server-health-value tabular"
          style={{ color: ink }}
          title={value != null && hasStalePing(quality) ? PING_STALE_TITLE : undefined}
        >
          <PingValue metric={metric} offline={quality.isOffline} />
        </span>
      </div>
      <div className="server-health-chart-wrap">
        <PingBody kind={kind} quality={quality} hover={hover} redrawKey={redrawKey} />
        <PingChartTooltip kind={kind} buckets={quality.pingBuckets} hover={hover} />
      </div>
    </div>
  );
}

function PingValue({ metric, offline }: { metric: PingMetric; offline: boolean }) {
  if (offline) {
    return (
      <span className="stale-dash" role="img" aria-label="离线">
        —
      </span>
    );
  }
  if (metric.value == null) {
    return (
      <span className="server-health-empty" title={metric.empty.title}>
        {metric.empty.text}
      </span>
    );
  }
  return (
    <>
      {metric.value}
      <span className="server-health-unit">{metric.unit}</span>
    </>
  );
}

function PingBody({ kind, quality, hover, redrawKey }: PingBlockProps) {
  if (quality.isOffline) {
    return <StaleBars />;
  }
  if (!quality.shouldRenderPingBars) {
    return <div className="server-health-placeholder">未配置首页 Ping</div>;
  }
  return (
    <PingChart kind={kind} buckets={quality.pingBuckets} hover={hover} redrawKey={redrawKey} />
  );
}
