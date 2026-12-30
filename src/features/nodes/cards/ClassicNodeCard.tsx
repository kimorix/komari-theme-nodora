import * as React from "react";
import type { ReactNode } from "react";
import { clsx } from "clsx";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { useNodeYesterdayTraffic } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { yesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { CardFoot } from "./classic/CardFoot";
import { CardIdentity } from "./classic/CardIdentity";
import { CardPings } from "./classic/CardPings";
import { CardQuota, DailyUsage, ResetNote } from "./classic/CardQuota";
import { CardMeters, CardRates } from "./classic/CardReadings";
import { TagChips, useStyledCard, type StyledCardProps } from "./shared";
import type { ReadyCardModel } from "./styledReadings";
import "@/features/nodes/cards/styles/classic-card.css";

interface ClassicNodeCardProps extends StyledCardProps {
  /** 大卡：不受小卡的显示开关限制，并多出路线、标签、备注与重置日。 */
  large?: boolean;
}

const MAX_TAGS = 8;

/** 大卡 / 小卡 · 经典风格：身份、资源、速率、月流量、线路延迟、可用率与续费。 */
export const ClassicNodeCard = React.memo(function ClassicNodeCard({
  uuid,
  large = false,
  showTodayTraffic,
  showCosts,
}: ClassicNodeCardProps) {
  const { themeSettings, model, offline, uptime, cardRef, todayLabel } = useStyledCard(uuid);
  const yesterday = useNodeYesterdayTraffic(uuid, showTodayTraffic);
  if (!model.node) {
    return <div className="nc is-loading home-skeleton-card" aria-busy />;
  }
  const showTotal = large || themeSettings.compactShowTrafficTotal;
  return (
    <article
      ref={cardRef}
      className={clsx("nc", large && "is-large")}
      data-offline={model.isOffline}
    >
      <CardIdentity model={model} offline={offline} />
      {large && <CardNotes model={model} />}
      <CardMeters model={model} />
      <CardRates model={model} offline={offline} />
      <CardQuota model={model} withPopover={showTodayTraffic} showReset={!large}>
        <DailyUsage
          today={showTodayTraffic ? todayLabel : null}
          yesterday={showTodayTraffic ? yesterdayUsage(yesterday) : null}
          total={showTotal ? model.cumulativeLabel : null}
        />
        {large && <ResetNote model={model} />}
      </CardQuota>
      <CardPings model={model} />
      <CardFoot
        model={model}
        uptime={uptime}
        showAge={large || themeSettings.compactShowUptime}
        showExpire={large || themeSettings.compactShowBilling}
        showCosts={showCosts}
      />
    </article>
  );
});

/** 大卡才有的一行：三网路线、标签与公开备注；都没有时不占位。 */
function CardNotes({ model }: { model: ReadyCardModel }): ReactNode {
  const { carrierRoutes, cardFooterTags, subtitle } = model;
  if (carrierRoutes.length === 0 && cardFooterTags.length === 0 && !subtitle) {
    return null;
  }
  return (
    <div className="nc-notes">
      <CarrierRouteBadge routes={carrierRoutes} />
      <TagChips tags={cardFooterTags} max={MAX_TAGS} />
      {subtitle && <span title={subtitle}>{subtitle}</span>}
    </div>
  );
}
