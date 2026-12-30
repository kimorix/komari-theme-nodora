import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import type { UptimeSummary } from "@/features/nodes/model/uptime";
import { formatUptimeDays } from "@/utils/format";
import type { ReadyCardModel } from "../styledReadings";

const URGENT_EXPIRE_TONE = "critical";

interface CardFootProps {
  model: ReadyCardModel;
  uptime: UptimeSummary | null;
  /** 显示已接入天数；离线时改为掉线前连续运行的时长。 */
  showAge: boolean;
  showExpire: boolean;
  showCosts: boolean;
}

export function CardFoot({ model, uptime, showAge, showExpire, showCosts }: CardFootProps) {
  if (!uptime && !showAge && !showExpire) {
    return null;
  }
  return (
    <div className="nc-foot">
      <div>
        {uptime && (
          <span>
            <span className="nc-foot-label">24h 可用率</span>{" "}
            <UptimeBadge uuid={model.node.uuid} summary={uptime} density="compact" />
          </span>
        )}
        {showAge && <NodeAge model={model} />}
      </div>
      {showExpire && <Billing model={model} price={showCosts ? model.renewalPrice : null} />}
    </div>
  );
}

export function NodeAge({ model }: { model: ReadyCardModel }) {
  const { isOffline, node } = model;
  const age = isOffline ? formatUptimeDays(node.uptime) : model.uptime;
  if (age.unit === "") {
    return null;
  }
  return (
    <span className="nc-age">
      {isOffline ? "上次运行" : "已接入"}{" "}
      <b>
        {age.value} {age.unit}
      </b>
    </span>
  );
}

/** “24 天后到期”；没有到期日或长期有效时也说清楚。 */
export function expireText({ value, unit }: ReadyCardModel["expire"]): string {
  if (unit) {
    return `${value} ${unit}后到期`;
  }
  if (value === "—") {
    return "无到期日";
  }
  return value === "今日" ? "今日到期" : value;
}

function Billing({ model, price }: { model: ReadyCardModel; price: string | null }) {
  const { expire } = model;
  return (
    <div className="nc-billing">
      {price && <span>{price}</span>}
      <span data-urgent={expire.tone === URGENT_EXPIRE_TONE}>{expireText(expire)}</span>
    </div>
  );
}
