/** 声明顺序即选择器顺序。只保存视图元数据，图标和懒加载组件由界面层提供。 */
export const NODE_VIEWS = {
  large: { label: "大卡", settingsLabel: "大卡片", mobile: true },
  compact: { label: "小卡", settingsLabel: "小卡片", mobile: true },
  mini: { label: "迷你", settingsLabel: "迷你卡片", mobile: true },
  list: { label: "列表", settingsLabel: "列表", mobile: true },
  split: { label: "分栏", settingsLabel: "分栏", mobile: false },
} as const;

export type NodeViewMode = keyof typeof NODE_VIEWS;
export type StoredNodeViewMode = NodeViewMode | "stack" | "deck";
export type ViewModeDevice = "desktop" | "mobile";

export const DESKTOP_VIEW_MODES: readonly NodeViewMode[] = Object.keys(NODE_VIEWS) as NodeViewMode[];
export const MOBILE_VIEW_MODES = DESKTOP_VIEW_MODES.filter((mode) => NODE_VIEWS[mode].mobile);

export const CARD_STYLES = ["classic", "clean", "data"] as const;
export type CardStyle = (typeof CARD_STYLES)[number];
export type CardStyleMap = Partial<Record<NodeViewMode, CardStyle>>;

export function isNodeViewMode(value: unknown): value is NodeViewMode {
  return typeof value === "string" && Object.hasOwn(NODE_VIEWS, value);
}

/** 移动端的站点默认设置与本地视图偏好遵循同一设备限制。 */
export function normalizeViewModeForDevice(
  mode: NodeViewMode,
  device: ViewModeDevice,
  fallback: NodeViewMode = "compact",
): NodeViewMode {
  return device === "mobile" && !NODE_VIEWS[mode].mobile ? fallback : mode;
}
