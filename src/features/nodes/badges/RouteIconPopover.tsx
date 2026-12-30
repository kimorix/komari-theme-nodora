import { Route } from "lucide-react";
import { cardCarrierRoutes, formatCarrierRoutesTitle } from "@/features/ping/routeDisplay";
import type { CarrierRoute } from "@/features/ping/carrierRoutes";
import { RouteLegList } from "./CarrierRouteBadge";
import { NodePopover } from "@/components/ui/NodePopover";

/**
 * 极限窄卡上的路线图标:标签放不下时,副标题行里只留这一个图标(和 V4 并排,不另起一行)。
 * 点开出弹窗,每行左边是运营商方向名,右边分行写全「去程 X」「回程 Y」(含转接);
 * 配了去程时标题改为「三网线路」。没有任何方向路线时不渲染;只配了去程的节点也渲染。
 */
export function RouteIconPopover({ routes }: { routes: CarrierRoute[] }) {
  if (cardCarrierRoutes(routes).length === 0) {
    return null;
  }
  const heading = routes.some((route) => route.out) ? "三网线路" : "回程路线";
  return (
    <NodePopover
      label={heading}
      width={260}
      triggerClassName="route-icon-trigger-wrap"
      trigger={
        <button
          type="button"
          className="route-icon-trigger"
          aria-label={`查看${heading}`}
          title={formatCarrierRoutesTitle(routes)}
        >
          <Route size={14} strokeWidth={2.2} aria-hidden />
        </button>
      }
    >
      <div className="node-mini-popover-title">{heading}</div>
      <div className="route-popover-rows">
        {routes.map((route) => {
          return (
            <div key={route.carrier} className="route-popover-row">
              <span className="route-popover-direction">{route.carrierName}方向</span>
              <RouteLegList route={route} />
            </div>
          );
        })}
      </div>
    </NodePopover>
  );
}
