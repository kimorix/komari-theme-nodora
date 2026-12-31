import * as React from "react";
import type { ViewStyleSwitch } from "@/features/nodes/hooks/useViewStyleSwitch";
import { CARD_STYLE_LABELS, CARD_STYLES, type CardStyle } from "@/features/nodes/model/cardStyle";
import { NODE_VIEWS, type NodeViewMode } from "@/types/nodeView";
import { haptic } from "@/utils/haptics";
import { SlidingSegments } from "./SlidingSegments";
import { VIEW_ICONS } from "./viewIcons";

/** 手机工具行的视图与风格：展开状态由分段、图标和面板共用。 */
export function useMobileViewPicker(ctl: ViewStyleSwitch) {
  const [open, setOpen] = React.useState(false);
  const panelId = React.useId();
  return { ctl, open, panelId, toggle: () => setOpen((value) => !value) };
}

type Picker = ReturnType<typeof useMobileViewPicker>;

/** 四种视图；再点一次当前视图，展开它的卡片风格。 */
export function MobileViewTabs({ picker, expandable }: { picker: Picker; expandable: boolean }) {
  const { ctl, open, panelId, toggle } = picker;
  const canExpand = expandable && ctl.cardStyle.allowVisitor;
  const pick = (view: NodeViewMode) => {
    if (view !== ctl.mode) {
      haptic("light");
      ctl.selectView(view);
    } else if (canExpand) {
      toggle();
    }
  };
  return (
    <SlidingSegments
      label="视图"
      items={ctl.views.map((view) => ({ value: view, label: NODE_VIEWS[view].label }))}
      value={ctl.mode}
      onPick={pick}
      disclosure={canExpand ? { open, controls: panelId } : undefined}
    />
  );
}

/** 左侧被分组占用时，用一个图标展开视图与风格。 */
export function MobileViewButton({ picker }: { picker: Picker }) {
  const { ctl, open, panelId, toggle } = picker;
  const Icon = VIEW_ICONS[ctl.mode];
  const label = `视图与风格，当前${NODE_VIEWS[ctl.mode].label}`;
  return (
    <button
      type="button"
      className="tb-icon"
      aria-label={label}
      title={label}
      aria-expanded={open}
      aria-controls={panelId}
      onClick={toggle}
    >
      <Icon size={19} aria-hidden />
    </button>
  );
}

/** 工具行下沿的展开区：不遮住卡片，点选立即看到效果。 */
export function MobileViewPanel({ picker, withViews }: { picker: Picker; withViews: boolean }) {
  const { ctl, open, panelId } = picker;
  return (
    <div id={panelId} className="tb-drop" data-open={open} inert={!open}>
      <div>
        {withViews && <MobileViewTabs picker={picker} expandable={false} />}
        {ctl.cardStyle.allowVisitor && <StyleRow ctl={ctl} />}
      </div>
    </div>
  );
}

function StyleRow({ ctl }: { ctl: ViewStyleSwitch }) {
  const { cardStyle, mode, views } = ctl;
  const current = cardStyle.styleFor(mode);
  const uniform = views.every((item) => cardStyle.styleFor(item) === current);
  const pick = (style: CardStyle) => {
    if (style !== current) {
      haptic("light");
      ctl.selectStyle(mode, style);
    }
  };
  return (
    <div className="tb-style-row">
      <SlidingSegments
        label={`${NODE_VIEWS[mode].label}的卡片风格`}
        items={CARD_STYLES.map((style) => ({
          value: style,
          label: CARD_STYLE_LABELS[style],
          disabled: !cardStyle.isAvailable(mode, style),
        }))}
        value={current}
        onPick={pick}
      />
      <button type="button" className="tb-apply" disabled={uniform} onClick={() => ctl.applyToAll(current)}>
        {uniform ? "全部视图一致" : "用于全部视图"}
      </button>
    </div>
  );
}
