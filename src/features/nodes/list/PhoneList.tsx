import * as React from "react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { NumUnit } from "@/features/nodes/cards/cleanShared";
import {
  Bar,
  LossText,
  Ms,
  NameLink,
  pingRowsOf,
  QuotaBar,
  StatusDot,
  useStyledCard,
} from "@/features/nodes/cards/shared";
import {
  LatencyDot,
  quotaParts,
  Rate,
  resourcesOf,
  ResourceValue,
  type ReadyCardModel,
} from "@/features/nodes/cards/styledReadings";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { rowTrafficView } from "./rowTraffic";
import {
  useListTraffic,
  type NodeListProps,
  type NodeListRowProps,
  type RowTraffic,
} from "./useListTraffic";
import "@/features/nodes/list/styles/phone-list.css";

/** 窄屏放不下清爽 / 数据的多列表格：到这个宽度改用 PhoneList。 */
export const PHONE_LIST_QUERY = "(max-width: 960px)";

/** 清爽 / 数据列表的窄屏版：一台四行，名称与速率、资源、用量与线路、额度与到期。 */
export function PhoneList({ uuids, showCosts, hiddenUuids }: NodeListProps) {
  const trafficOf = useListTraffic(uuids);
  return (
    <div className="sc-card pl">
      {uuids.map((uuid) => (
        <PhoneRow
          key={uuid}
          uuid={uuid}
          showCosts={showCosts}
          dimmed={hiddenUuids.has(uuid)}
          {...trafficOf(uuid)}
        />
      ))}
    </div>
  );
}

const PhoneRow = React.memo(function PhoneRow({
  uuid,
  showCosts,
  dimmed,
  ...daily
}: NodeListRowProps) {
  const { model, offline, cardRef } = useStyledCard(uuid, {
    includeMultiPing: false,
    todayTraffic: false,
  });
  if (!model.node) {
    return <div className="pl-row is-loading" aria-busy />;
  }
  const { node, isOffline } = model;
  return (
    <article
      ref={cardRef}
      className={clsx("pl-row", isOffline && "is-offline", dimmed && "is-dimmed")}
      {...{ [SCROLL_ANCHOR_ATTR]: uuid }}
    >
      <div className="pl-line">
        <span className="pl-name">
          <StatusDot offline={isOffline} />
          <Flag region={node.region} size={14} />
          <NameLink uuid={uuid} name={node.name} />
        </span>
        {offline ? (
          <OfflineBadge display={offline} variant="compact" />
        ) : (
          <span className="pl-rates">
            <span className="cc-up" aria-label="上行">
              ↑
            </span>
            <Rate rate={model.upRate} stale={false} />
            <span className="cc-dn" aria-label="下行">
              ↓
            </span>
            <Rate rate={model.downRate} stale={false} />
          </span>
        )}
      </div>
      <div className="pl-res">
        {resourcesOf(model).map((metric) => (
          <span key={metric.key}>
            {metric.label}
            <ResourceValue metric={metric} stale={isOffline} />
            <Bar fraction={metric.fraction} color={metric.color} stale={isOffline} />
          </span>
        ))}
      </div>
      <DailyLine model={model} daily={daily} />
      <QuotaLine model={model} showCosts={showCosts} />
    </article>
  );
});

function DailyLine({ model, daily }: { model: ReadyCardModel; daily: RowTraffic }) {
  const { today, yesterday, yesterdayReady, incomplete } = rowTrafficView(daily);
  const ping = pingRowsOf(model)[0];
  const stale = model.isOffline;
  return (
    <div className="pl-line">
      <span className="pl-pairs">
        <span>
          今日 <NumUnit text={today.total} />
        </span>
        {yesterdayReady && (
          <span>
            昨日 <NumUnit text={incomplete ? `≥ ${yesterday.total}` : yesterday.total} />
          </span>
        )}
      </span>
      {ping && (
        <span className="pl-pairs" title={ping.label}>
          <span>
            <LatencyDot latency={ping.latency} stale={stale} />
            <Ms value={ping.latency} stale={stale} />
          </span>
          <span>
            丢包 <LossText loss={stale ? null : ping.loss} />
          </span>
        </span>
      )}
    </div>
  );
}

function QuotaLine({ model, showCosts }: { model: ReadyCardModel; showCosts: boolean }) {
  const { traffic, trafficReset, expire, expireColor, renewalPrice } = model;
  const { used, limit, usedStyle } = quotaParts(traffic);
  return (
    <>
      <QuotaBar fraction={traffic.fraction} stale={model.isOffline} />
      <div className="pl-line is-sub">
        <span>
          <b className="sc-num" style={usedStyle}>
            {used}
          </b>
          {` / ${limit}`}
          {trafficReset && ` · ${trafficReset.label}`}
        </span>
        <span>
          {showCosts && renewalPrice && `${renewalPrice} · `}
          到期{" "}
          <b className="sc-num" style={{ color: expireColor }}>
            {expire.value}
            <small>{expire.unit}</small>
          </b>
        </span>
      </div>
    </>
  );
}
