import * as React from "react";
import { LayoutGrid, List, SlidersHorizontal } from "lucide-react";
import { useDisclosure } from "@/features/nodes/hooks/useDisclosure";
import { useToolbarPlacement } from "@/features/nodes/hooks/useToolbarPlacement";
import { NODE_VIEWS } from "@/types/nodeView";
import type { ViewStyleSwitch } from "@/features/nodes/hooks/useViewStyleSwitch";
import { isGridView } from "@/features/nodes/home/homeGridLayout";
import { runWhenIdle } from "@/utils/idle";
import { ViewStylePanel } from "./controlPanels";

interface LayoutControlsProps {
  ctl: ViewStyleSwitch;
  /** 中等宽度把完整的布局选项放进筛选抽屉，这里只留两个快捷按钮。 */
  withPanel: boolean;
}

/** 工具行最右侧：卡片 / 列表快捷切换，以及完整的视图与风格弹层。 */
export function LayoutControls({ ctl, withPanel }: LayoutControlsProps) {
  const { mode, selectView } = ctl;
  const cards = isGridView(mode);
  return (
    <div className="tb-layout" role="group" aria-label="布局">
      <button
        type="button"
        aria-label="卡片视图"
        title="卡片视图"
        aria-pressed={cards}
        // 已经是某种卡片时不动，免得把大卡、迷你换成小卡。
        onClick={() => !cards && selectView("compact")}
      >
        <LayoutGrid size={16} aria-hidden />
      </button>
      <button
        type="button"
        aria-label="列表视图"
        title="列表视图"
        aria-pressed={mode === "list"}
        onClick={() => selectView("list")}
      >
        <List size={17} aria-hidden />
      </button>
      {withPanel && <LayoutPopover ctl={ctl} />}
    </div>
  );
}

function LayoutPopover({ ctl }: { ctl: ViewStyleSwitch }) {
  const menu = useDisclosure();
  const [expanded, setExpanded] = React.useState(false);
  useToolbarPlacement(menu, expanded);
  React.useEffect(() => runWhenIdle(ViewStylePanel.preload), []);
  const label = `布局，当前${NODE_VIEWS[ctl.mode].label}`;
  return (
    <details
      className="tb-pop"
      ref={menu}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary aria-label={label} title={label}>
        <SlidersHorizontal size={16} aria-hidden />
      </summary>
      {expanded && (
        <React.Suspense fallback={null}>
          <div className="tb-panel tb-view" role="dialog" aria-label="视图与卡片风格">
            <ViewStylePanel ctl={ctl} variant="popover" />
          </div>
        </React.Suspense>
      )}
    </details>
  );
}
