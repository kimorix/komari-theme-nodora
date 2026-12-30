import { clsx } from "clsx";
import { isResetSoon } from "@/features/nodes/model/styledViews";
import type { YesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { NumUnit } from "./cleanShared";
import { QuotaBar } from "./shared";
import { quotaParts, type ReadyCardModel } from "./styledReadings";
import "@/features/nodes/cards/styles/quota-block.css";

interface QuotaBlockProps {
  model: ReadyCardModel;
  todayLabel: string | null;
  /** 没有昨日采样时为 null，整项不显示。 */
  yesterday: YesterdayUsage | null;
  showTotal?: boolean;
}

/** 流量区：条上面是今日、昨日与累计，条下面是当期已用 / 上限、剩余与重置日，两端对齐。 */
export function QuotaBlock({ model, todayLabel, yesterday, showTotal = true }: QuotaBlockProps) {
  const { traffic, trafficReset, isOffline } = model;
  const { used, limit, usedStyle } = quotaParts(traffic);
  return (
    <div className="qb">
      <div className="qb-row">
        <span>
          今日 <NumUnit text={todayLabel ?? "—"} />
        </span>
        {yesterday && (
          <span title={yesterday.hint}>
            昨日 <NumUnit text={yesterday.text} />
          </span>
        )}
        {showTotal && (
          <span>
            累计 <NumUnit text={model.cumulativeLabel} />
          </span>
        )}
      </div>
      <QuotaBar fraction={traffic.fraction} stale={isOffline} />
      <div className="qb-row">
        <span title={traffic.detail}>
          <b className="sc-num" style={usedStyle}>
            {used}
          </b>
          {` / ${limit}`}
        </span>
        <span>
          剩余 <NumUnit text={traffic.remainingLabel} />
          <span className="qb-sep">·</span>
          <span className={clsx(isResetSoon(trafficReset?.label) && "is-warn")}>
            {trafficReset ? trafficReset.label : traffic.typeLabel}
          </span>
        </span>
      </div>
    </div>
  );
}
