import * as React from "react";
import { NavLink } from "react-router";
import { TriangleAlert, WifiOff } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { RouteIconPopover } from "@/features/nodes/badges/RouteIconPopover";
import { NodeHealthContext } from "@/features/nodes/hooks/useNodeHealth";
import {
  classifyNode,
  describeAlert,
  type HealthReading,
} from "@/features/nodes/model/nodeHealth";
import type { OfflineDisplay } from "@/features/nodes/model/offlineStatus";
import { formatCompactCapacity } from "@/features/nodes/model/capacity";
import { carrierName, pingRowsOf, worstLoss } from "../shared";
import type { ReadyCardModel } from "../styledReadings";

interface CardIdentityProps {
  model: ReadyCardModel;
  offline: OfflineDisplay | null;
}

/** 国旗、名称、配置与状态。只有点名称才进详情，卡片其余位置不跳转。 */
export function CardIdentity({ model, offline }: CardIdentityProps) {
  const { node, osName, carrierRoutes } = model;
  return (
    <div className="nc-id">
      <span className="nc-flag">
        <Flag region={node.region} size={23} />
      </span>
      <div className="nc-namer">
        <h2>
          <NavLink viewTransition to={`/instance/${encodeURIComponent(node.uuid)}`} title={node.name}>
            {node.name || node.uuid}
          </NavLink>
        </h2>
        <div className="nc-spec">
          <span title={osName}>{osName}</span>
          <span>{node.cpu_cores || "—"} 核</span>
          <span>{formatCompactCapacity(node.ramTotal)}</span>
          {(node.ipv4 || node.ipv6) && (
            <span className="nc-stack">
              <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={node.uuid} />
            </span>
          )}
          <RouteIconPopover routes={carrierRoutes} />
        </div>
      </div>
      <span className="nc-state">
        <NodeStatus model={model} offline={offline} />
      </span>
    </div>
  );
}

/** 状态文字：在线、告警原因或离线时长。判定与首页的状态筛选同一份。 */
export function NodeStatus({ model, offline }: CardIdentityProps) {
  const { node } = model;
  const worst = worstLoss(pingRowsOf(model));
  const reading: HealthReading = {
    online: node.online,
    cpuPct: node.cpuPct,
    ramPct: node.ramPct,
    diskPct: node.diskPct,
    loss: worst?.loss ?? null,
  };
  const known = React.useContext(NodeHealthContext).get(node.uuid);
  const { state, hot } = known ?? classifyNode(reading);
  if (state === "offline") {
    return (
      <span className="nc-status" data-state={state} title={offline?.title} role="status">
        <WifiOff size={14} aria-hidden />
        {offline?.compactBadge ?? "离线"}
      </span>
    );
  }
  if (state === "alert") {
    return (
      <span className="nc-status" data-state={state} title={worst?.label}>
        <TriangleAlert size={14} aria-hidden />
        {describeAlert(reading, hot, carrierName(worst?.label ?? ""))}
      </span>
    );
  }
  return (
    <span className="nc-status" data-state={state}>
      <i aria-hidden />
      {state === "ok" ? "在线" : "待上报"}
    </span>
  );
}
