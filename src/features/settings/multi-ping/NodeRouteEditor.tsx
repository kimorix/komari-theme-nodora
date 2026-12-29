import { ChevronRight } from "lucide-react";
import { CARRIERS, OUTBOUND_SLOT_OFFSET } from "@/features/ping/carrierRoutes";
import { RouteField } from "@/features/settings/RouteLineSelect";
import type { AdminClient } from "@/types/komari";

interface NodeRouteEditorProps {
  client: AdminClient;
  routes: readonly string[] | undefined;
  onPatch: (slot: number, value: string) => void;
}

/** 三网线路：回程常显，去程默认收起。 */
export function NodeRouteEditor({ client, routes, onPatch }: NodeRouteEditorProps) {
  const outboundConfiguredCount = (routes ?? [])
    .slice(OUTBOUND_SLOT_OFFSET)
    .filter((route) => route.trim() !== "").length;

  return (
    <div className="multi-ping-config-routes">
      <div className="multi-ping-config-routes-head">
        <span className="text-[13px] font-medium text-[var(--text-primary)]">
          三网线路
        </span>
        <span className="multi-ping-config-routes-node">{client.name}</span>
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
        显示在卡片 V4 / V6 旁，卡片只显示回程。三个栏位共用全量线路表,可跨运营商选择;选自动识别则从节点标签、公开备注自动识别;选其他则不展示该运营商。
      </p>
      <div className="route-field-group">
        <div className="route-field-group-title">回程</div>
        <div className="route-field-list">
          {CARRIERS.map(({ name }, slot) => (
            <RouteField
              key={name}
              directionName={name}
              value={routes?.[slot] ?? ""}
              onCommit={(next) => onPatch(slot, next)}
            />
          ))}
        </div>
      </div>
      {/* 去程放在回程下面、默认收起:多数人只看回程。key 按服务器,换服务器时重新收起。 */}
      <details key={client.uuid} className="route-field-group route-field-collapse">
        <summary className="route-field-group-title">
          <ChevronRight size={13} className="route-field-collapse-icon" aria-hidden />
          去程（可选）
          {outboundConfiguredCount > 0 && (
            <span className="route-field-collapse-count">已填 {outboundConfiguredCount}</span>
          )}
        </summary>
        <p className="route-field-collapse-hint">
          多数人只看回程；去程仅在详情与悬停中显示。自动识别认标签 / 备注里的「去程CN2 GIA」。
        </p>
        <div className="route-field-list">
          {CARRIERS.map(({ name }, slot) => (
            <RouteField
              key={name}
              leg="out"
              directionName={name}
              value={routes?.[slot + OUTBOUND_SLOT_OFFSET] ?? ""}
              onCommit={(next) => onPatch(slot + OUTBOUND_SLOT_OFFSET, next)}
            />
          ))}
        </div>
      </details>
      <p className="multi-ping-config-routes-foot">
        回程主线决定卡片上的颜色与等级；去程与回程不同时胶囊右上角有个小圆点，转接只在悬停与详情里显示
      </p>
    </div>
  );
}
