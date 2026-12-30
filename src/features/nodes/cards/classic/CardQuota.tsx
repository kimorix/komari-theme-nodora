import type { CSSProperties, PropsWithChildren } from "react";
import { usageInkTone } from "@/features/nodes/model/metricTone";
import { NodeTodayTrafficPopover } from "@/features/traffic/NodeTodayTrafficPopover";
import type { YesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { clamp01 } from "@/utils/numbers";
import { quotaParts, type ReadyCardModel } from "../styledReadings";

/** 上限通常是整数，“4.00 TB”写成“4 TB”。 */
const TRAILING_ZEROS = /\.0+(?=\s)/;

interface CardQuotaProps {
  model: ReadyCardModel;
  /** 已用量当按钮：点开今日 / 昨日的分时统计。 */
  withPopover: boolean;
  /** 在剩余量后面写几天后重置；别处已有重置日时不用。 */
  showReset?: boolean;
}

/** 当期流量：已用 / 上限、剩余与进度条；children 是条下面的补充读数。 */
export function CardQuota({
  model,
  withPopover,
  showReset = false,
  children,
}: PropsWithChildren<CardQuotaProps>) {
  const { node, traffic, trafficReset, monthly, isOffline } = model;
  const { used, limit: rawLimit } = quotaParts(traffic);
  const limit = rawLimit.replace(TRAILING_ZEROS, "");
  const label = monthly ? "月流量" : "计费用量";
  const level = isOffline ? null : usageInkTone(traffic.fraction * 100);
  const hint = [
    traffic.typeLabel,
    monthly ? null : "暂无当期基线，按累计计费",
    trafficReset?.title,
  ]
    .filter(Boolean)
    .join(" · ");
  const reading = (
    <>
      {label} <b>{used}</b> / {limit}
    </>
  );
  return (
    <section className="nc-quota" title={hint} data-level={level ?? undefined}>
      <div className="nc-quota-text">
        {withPopover ? (
          <NodeTodayTrafficPopover
            uuid={node.uuid}
            className="nc-quota-trigger"
            label={`流量统计，${label} ${used} / ${limit}`}
          >
            {reading}
          </NodeTodayTrafficPopover>
        ) : (
          <span>{reading}</span>
        )}
        <span>
          剩余 <b>{traffic.remainingLabel}</b>
          {showReset && trafficReset && <span className="nc-reset">{trafficReset.label}</span>}
        </span>
      </div>
      <i
        aria-hidden
        className="nc-line"
        style={{ "--fraction": `${clamp01(traffic.fraction) * 100}%` } as CSSProperties}
      />
      {children && <div className="nc-usage">{children}</div>}
    </section>
  );
}

interface DailyUsageProps {
  today: string | null;
  yesterday: YesterdayUsage | null;
  total?: string | null;
}

/** 今日、昨日与历史累计；没有采样的那项不显示。 */
export function DailyUsage({ today, yesterday, total }: DailyUsageProps) {
  return (
    <>
      {today && (
        <span>
          今日 <b>{today}</b>
        </span>
      )}
      {yesterday && (
        <span title={yesterday.incomplete ? "昨日采样不足一整天，实际用量可能更高" : "昨日全天用量"}>
          昨日{" "}
          <b>
            {yesterday.incomplete && "≥ "}
            {yesterday.label}
          </b>
        </span>
      )}
      {total && (
        <span>
          累计 <b>{total}</b>
        </span>
      )}
    </>
  );
}

export function ResetNote({ model }: { model: ReadyCardModel }) {
  const { trafficReset, traffic } = model;
  return (
    <span title={trafficReset?.title}>{trafficReset ? trafficReset.label : traffic.typeLabel}</span>
  );
}
