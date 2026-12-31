import { TriangleAlert } from "lucide-react";
import { percentage, resourceLabel } from "@/features/nodes/model/dashboard";
import { usageInkTone } from "@/features/nodes/model/metricTone";
import type { YesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { Resource } from "./TrafficChart";
import type { StyledCardModel } from "@/features/nodes/hooks/useStyledCard";
import { describeAlert, type HealthVerdict } from "@/features/nodes/model/nodeHealth";

interface Readings {
  model: StyledCardModel;
}

/** 在线节点的状态文字，判定与首页一致。 */
export function NodeState({ model, verdict }: Readings & { verdict: HealthVerdict | undefined }) {
  if (!model.node || !model.isOnline) {
    return <span className="lp-status">待上报</span>;
  }
  if (verdict?.state === "alert") {
    const { label, title } = describeAlert(verdict, model.node);
    return (
      <span className="lp-status is-alert" title={title}>
        <TriangleAlert size={14} aria-hidden /> {label}
      </span>
    );
  }
  return (
    <span className="lp-status">
      <i className="lp-dot" />
      在线
    </span>
  );
}

export function NodeResources({ node: n }: { node: NonNullable<StyledCardModel["node"]> }) {
  return (
    <div className="lp-tiles">
      <Resource tone="cpu" label="CPU" value={n.cpuPct} detail={`${n.cpu_cores || "—"} 核`} />
      <Resource
        tone="ram"
        label="内存"
        value={percentage(n.ramUsed, n.ramTotal)}
        detail={resourceLabel(n.ramUsed, n.ramTotal)}
      />
      <Resource
        tone="disk"
        label="磁盘"
        value={percentage(n.diskUsed, n.diskTotal)}
        detail={resourceLabel(n.diskUsed, n.diskTotal)}
      />
    </div>
  );
}

interface UsageProps extends Readings {
  showTotal?: boolean;
  expanded?: boolean;
  todayLabel?: string | null;
  yesterday?: YesterdayUsage | null;
}

export function UsageMeter({
  model,
  showTotal = true,
  expanded = false,
  todayLabel,
  yesterday,
}: UsageProps) {
  if (!model.node) {
    return null;
  }
  const { traffic, trafficReset, monthly, cumulativeLabel } = model;
  const [used, limit] = traffic.detail.split(" / ");
  const total = showTotal && (
    <span>
      累计 <b>{cumulativeLabel}</b>
    </span>
  );
  const label = monthly ? "月流量" : "计费用量";
  const hint = monthly ? traffic.typeLabel : `${traffic.typeLabel} · 暂无当期基线，按累计计费`;
  return (
    <section className="lp-usage" title={hint}>
      {expanded && (
        <h2>
          {label}
          {trafficReset && <small title={trafficReset.title}>每月 {trafficReset.day} 日重置</small>}
        </h2>
      )}
      <div className="lp-split">
        <span>
          {!expanded && label} <b>{used}</b> / {limit}
        </span>
        {!expanded && total}
      </div>
      <div className="lp-bar" data-level={usageInkTone(traffic.fraction * 100)} aria-hidden>
        <i style={{ width: `${traffic.fraction * 100}%` }} />
      </div>
      {expanded ? (
        <div className="lp-split">
          <span>
            剩余 <b>{traffic.remainingLabel}</b>
          </span>
          {total}
        </div>
      ) : (
        <div className="lp-usage-sub">
          <span className="lp-usage-sub-left">
            {todayLabel && (
              <>
                <span>
                  今日 <b>{todayLabel}</b>
                </span>
                <span className="lp-sep" aria-hidden>
                  ·
                </span>
              </>
            )}
            {yesterday && (
              <>
                <span title={yesterday.hint}>
                  昨日{" "}
                  <b>
                    {yesterday.text}
                  </b>
                </span>
                <span className="lp-sep" aria-hidden>
                  ·
                </span>
              </>
            )}
            <span>
              剩余 <b>{traffic.remainingLabel}</b>
            </span>
          </span>
          <span
            className="lp-usage-sub-right"
            title={`${traffic.typeLabel}${trafficReset ? ` · ${trafficReset.title}` : ""}`}
          >
            {trafficReset ? trafficReset.label : traffic.typeLabel}
          </span>
        </div>
      )}
    </section>
  );
}
