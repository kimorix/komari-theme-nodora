import * as React from "react";
import { clsx } from "clsx";
import { CardFoot } from "@/features/nodes/cards/classic/CardFoot";
import { CardIdentity } from "@/features/nodes/cards/classic/CardIdentity";
import { CardPings } from "@/features/nodes/cards/classic/CardPings";
import { CardQuota, DailyUsage } from "@/features/nodes/cards/classic/CardQuota";
import { CardMeters, CardRates } from "@/features/nodes/cards/classic/CardReadings";
import { useStyledCard } from "@/features/nodes/cards/shared";
import type { TodayTrafficStat } from "@/features/traffic/model/trafficStats";
import { yesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { formatBytes } from "@/utils/format";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { useListTraffic, type NodeListProps, type NodeListRowProps } from "./useListTraffic";
import "@/features/nodes/cards/styles/classic-card.css";
import "@/features/nodes/list/styles/node-list.css";

/** 列表 · 经典风格：一台一行，分区与卡片相同，按宽度逐列收起。 */
export function NodeListView({ uuids, showCosts, hiddenUuids }: NodeListProps) {
  const trafficOf = useListTraffic(uuids);
  return (
    <div className="nl">
      {uuids.map((uuid) => (
        <NodeListRow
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

function usedOn(stat: TodayTrafficStat | null): string | null {
  return stat?.hasSamples ? formatBytes(stat.trafficUp + stat.trafficDown) : null;
}

const NodeListRow = React.memo(function NodeListRow({
  uuid,
  showCosts,
  dimmed,
  today,
  yesterday,
}: NodeListRowProps) {
  const { model, offline, uptime, cardRef } = useStyledCard(uuid, { todayTraffic: false });
  if (!model.node) {
    return <div className="nc is-loading home-skeleton-card" aria-busy />;
  }
  return (
    <article
      ref={cardRef}
      className={clsx("nc", dimmed && "is-dimmed")}
      data-offline={model.isOffline}
      {...{ [SCROLL_ANCHOR_ATTR]: uuid }}
    >
      <CardIdentity model={model} offline={offline} />
      <CardMeters model={model} />
      <CardRates model={model} offline={offline} />
      <CardQuota model={model} withPopover>
        <DailyUsage
          today={usedOn(today)}
          yesterday={yesterday ? yesterdayUsage(yesterday) : null}
        />
      </CardQuota>
      <CardPings model={model} />
      <CardFoot model={model} uptime={uptime} showAge showExpire showCosts={showCosts} />
    </article>
  );
});
