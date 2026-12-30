import * as React from "react";
import { useViewMode, DESKTOP_VIEW_MODES, MOBILE_VIEW_MODES } from "./useViewMode";
import {
  readVisitorCardStyleMap,
  useCardStyle,
  writeVisitorCardStyleMap,
  type CardStyleController,
} from "./useCardStyle";
import { showUndoToast } from "@/features/nodes/hooks/undoToastStore";
import { morphNodeView } from "@/features/nodes/home/homeMotion";
import { captureScrollAnchor } from "@/utils/scrollAnchor";
import {
  CARD_STYLE_LABELS,
  CARD_STYLE_VIEW_LABELS,
  isCardStyleView,
  joinViewLabels,
  type CardStyle,
  type CardStyleMap,
  type CardStyleView,
} from "@/features/nodes/model/cardStyle";
import type { NodeViewMode } from "@/features/settings/themeSettings";

// 撤销提示的存活时间内连续操作（键盘一路按方向键）合并成一串：只提示最后一次，
// 撤销回到这一串开始之前。与 UndoToast 的 4 秒一致。
const BURST_WINDOW_MS = 4_000;

interface Snapshot {
  mode: NodeViewMode;
  map: CardStyleMap;
}

let burst: { snapshot: Snapshot; at: number } | null = null;

function takeBurstSnapshot(current: Snapshot): Snapshot {
  const now = Date.now();
  if (!burst || now - burst.at > BURST_WINDOW_MS) {
    burst = { snapshot: current, at: now };
  } else {
    burst.at = now;
  }
  return burst.snapshot;
}

export function cardStyleViewOf(mode: NodeViewMode): CardStyleView | null {
  return isCardStyleView(mode) ? mode : null;
}

export interface ViewStyleSwitch {
  device: "desktop" | "mobile";
  mode: NodeViewMode;
  /** 当前设备可选的视图（手机没有列表和分栏）。 */
  views: readonly NodeViewMode[];
  cardStyle: CardStyleController;
  selectView: (next: NodeViewMode) => void;
  selectStyle: (view: CardStyleView, style: CardStyle) => void;
  applyToAll: (style: CardStyle) => void;
  resetView: (view: CardStyleView) => void;
  resetAll: () => void;
}

/**
 * 视图 + 风格切换的唯一动作层：桌面弹层、手机抽屉都调这里。每个动作都先记滚动锚点
 * （NodeGrid 提交后恢复），再改状态，最后出“已切换 · 撤销”提示。
 */
export function useViewStyleSwitch(): ViewStyleSwitch {
  const { device, mode, setMode } = useViewMode();
  const cardStyle = useCardStyle();
  const views = device === "mobile" ? MOBILE_VIEW_MODES : DESKTOP_VIEW_MODES;
  const styleViews = React.useMemo(
    () => views.map(cardStyleViewOf).filter((v): v is CardStyleView => v != null),
    [views],
  );

  const toast = React.useCallback(
    (message: string, snapshot: Snapshot, always = false) => {
      // 手机的视图与风格都是一点即换，换回去同样一点，不再弹提示遮住顶栏。
      if (device === "mobile" && !always) {
        return;
      }
      showUndoToast({
        message,
        undo: () => {
          burst = null;
          captureScrollAnchor();
          morphNodeView(() => {
            setMode(snapshot.mode);
            writeVisitorCardStyleMap(snapshot.map);
          });
        },
      });
    },
    [device, setMode],
  );

  const current = React.useCallback(
    (): Snapshot => ({ mode, map: readVisitorCardStyleMap() }),
    [mode],
  );

  // 手机单次切换不弹提示，也就不并入连续操作，否则撤销“用于全部”会多退一步。
  const beginChange = React.useCallback(
    () => (device === "mobile" ? current() : takeBurstSnapshot(current())),
    [current, device],
  );

  const selectView = React.useCallback(
    (next: NodeViewMode) => {
      if (next === mode) {
        return;
      }
      const snapshot = beginChange();
      captureScrollAnchor();
      morphNodeView(() => setMode(next));
      const styleView = cardStyleViewOf(next);
      const styleLabel =
        styleView && cardStyle.allowVisitor ? ` · ${CARD_STYLE_LABELS[cardStyle.styleFor(styleView)]}` : "";
      toast(`已切换到「${viewLabel(next)}${styleLabel}」`, snapshot);
    },
    [beginChange, cardStyle, mode, setMode, toast],
  );

  const selectStyle = React.useCallback(
    (view: CardStyleView, style: CardStyle) => {
      if (!cardStyle.isAvailable(view, style) || cardStyle.styleFor(view) === style) {
        return;
      }
      const snapshot = beginChange();
      captureScrollAnchor();
      morphNodeView(() => cardStyle.set(view, style));
      toast(`${CARD_STYLE_VIEW_LABELS[view]}已切换到「${CARD_STYLE_LABELS[style]}」`, snapshot);
    },
    [beginChange, cardStyle, toast],
  );

  const applyToAll = React.useCallback(
    (style: CardStyle) => {
      const snapshot = beginChange();
      captureScrollAnchor();
      const result = cardStyle.applyToAll(style, styleViews);
      const skipped =
        result.skipped.length > 0
          ? `；${joinViewLabels(result.skipped)}没有${CARD_STYLE_LABELS[style]}，保持原样`
          : "";
      toast(`已把「${CARD_STYLE_LABELS[style]}」应用到 ${result.applied.length} 个视图${skipped}`, snapshot, true);
    },
    [beginChange, cardStyle, styleViews, toast],
  );

  const resetView = React.useCallback(
    (view: CardStyleView) => {
      if (cardStyle.visitorMap[view] == null) {
        return;
      }
      const snapshot = beginChange();
      captureScrollAnchor();
      morphNodeView(() => cardStyle.resetView(view));
      toast(`${CARD_STYLE_VIEW_LABELS[view]}已恢复站长默认（${CARD_STYLE_LABELS[cardStyle.siteDefaultFor(view)]}）`, snapshot);
    },
    [beginChange, cardStyle, toast],
  );

  const resetAll = React.useCallback(() => {
    const snapshot = beginChange();
    captureScrollAnchor();
    morphNodeView(cardStyle.resetAll);
    toast("全部视图已恢复站长默认风格", snapshot);
  }, [beginChange, cardStyle, toast]);

  return { device, mode, views, cardStyle, selectView, selectStyle, applyToAll, resetView, resetAll };
}

export const NODE_VIEW_LABELS: Record<NodeViewMode, string> = {
  large: "大卡",
  compact: "小卡",
  mini: "迷你",
  list: "列表",
  split: "分栏",
};

function viewLabel(mode: NodeViewMode) {
  return NODE_VIEW_LABELS[mode];
}
