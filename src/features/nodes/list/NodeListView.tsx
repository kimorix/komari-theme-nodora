import * as React from "react";
import { clsx } from "clsx";
import { CardFoot } from "@/features/nodes/cards/classic/CardFoot";
import { CardIdentity } from "@/features/nodes/cards/classic/CardIdentity";
import { CardPings } from "@/features/nodes/cards/classic/CardPings";
import { CardQuota, DailyUsage } from "@/features/nodes/cards/classic/CardQuota";
import { CardMeters, CardRates } from "@/features/nodes/cards/classic/CardReadings";
import { useStyledCard } from "@/features/nodes/hooks/useStyledCard";
import { formatDailyUsage } from "@/features/nodes/hooks/useDailyUsage";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { useDailyTrafficLookup } from "@/features/traffic/hooks/useDailyTraffic";
import type { NodeListProps, NodeListRowProps } from "./listTypes";
import "@/features/nodes/cards/styles/classic-card.css";
import "@/features/nodes/list/styles/node-list.css";

/** 列表 · 经典风格：一台一行，分区与卡片相同，按宽度逐列收起。 */
export function NodeListView({ uuids, showCosts, showTodayTraffic, hiddenUuids }: NodeListProps) {
  const trafficOf = useDailyTrafficLookup();
  return (
    <div className="nl">
      {uuids.map((uuid) => (
        <NodeListRow
          key={uuid}
          uuid={uuid}
          showCosts={showCosts}
          dimmed={hiddenUuids.has(uuid)}
          daily={showTodayTraffic ? trafficOf(uuid) : null}
        />
      ))}
    </div>
  );
}

const NodeListRow = React.memo(function NodeListRow({
  uuid,
  showCosts,
  dimmed,
  daily,
}: NodeListRowProps) {
  const { model, offline, uptime, cardRef } = useStyledCard(uuid);
  if (!model.node) {
    return <div className="nc is-loading home-skeleton-card" aria-busy />;
  }
  const usage = daily && formatDailyUsage(daily);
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
      <CardQuota model={model} withPopover={daily != null}>
        {usage && <DailyUsage today={usage.todayLabel} yesterday={usage.yesterday} />}
      </CardQuota>
      <CardPings model={model} />
      <CardFoot model={model} uptime={uptime} showAge showExpire showCosts={showCosts} />
    </article>
  );
});
