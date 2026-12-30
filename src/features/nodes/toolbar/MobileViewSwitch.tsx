import * as React from "react";
import { useDisclosure } from "@/features/nodes/hooks/useDisclosure";
import { useToolbarPlacement } from "@/features/nodes/hooks/useToolbarPlacement";
import { NODE_VIEW_LABELS, type ViewStyleSwitch } from "@/features/nodes/hooks/useViewStyleSwitch";
import type { NodeViewMode } from "@/features/settings/themeSettings";
import { haptic } from "@/utils/haptics";
import { VIEW_ICONS } from "./viewIcons";

interface MobileViewSwitchProps {
  ctl: ViewStyleSwitch;
}

/** 手机工具行左侧没有分组时，把可选视图平铺成文字切换。 */
export function MobileViewTabs({ ctl }: MobileViewSwitchProps) {
  const pick = (view: NodeViewMode) => {
    haptic("light");
    ctl.selectView(view);
  };
  return (
    <div className="tb-views" role="group" aria-label="视图">
      {ctl.views.map((view) => (
        <button key={view} type="button" aria-pressed={view === ctl.mode} onClick={() => pick(view)}>
          <span>{NODE_VIEW_LABELS[view]}</span>
        </button>
      ))}
    </div>
  );
}

/** 左侧被分组占用时，视图收成一个图标，点开选择。 */
export function MobileViewMenu({ ctl }: MobileViewSwitchProps) {
  const menu = useDisclosure();
  const [expanded, setExpanded] = React.useState(false);
  useToolbarPlacement(menu, expanded);
  const CurrentIcon = VIEW_ICONS[ctl.mode];
  const label = `视图，当前${NODE_VIEW_LABELS[ctl.mode]}`;
  const pick = (view: NodeViewMode) => {
    haptic("light");
    if (menu.current) {
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus();
    }
    ctl.selectView(view);
  };
  return (
    <details
      ref={menu}
      className="tb-pop"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="tb-icon" aria-label={label} title={label}>
        <CurrentIcon size={19} aria-hidden />
      </summary>
      <div className="tb-panel tb-view-menu" role="group" aria-label="视图">
        {ctl.views.map((view) => {
          const Icon = VIEW_ICONS[view];
          return (
            <button key={view} type="button" aria-pressed={view === ctl.mode} onClick={() => pick(view)}>
              <Icon size={17} aria-hidden />
              {NODE_VIEW_LABELS[view]}
            </button>
          );
        })}
      </div>
    </details>
  );
}
