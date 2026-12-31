// 卡片风格（经典 / 清爽 / 数据）按视图各记一个。所有入口（桌面弹层、手机抽屉、URL 参数、
// 站长设置页）都只经过这里的纯函数解析，避免“站长改了默认后访客旧键”“应用到全部遇到缺失风格”
// 这类组合状态各写一套。规则见 DESIGN.md §4.1。

import { isRecord } from "@/utils/guards";
import {
  CARD_STYLES,
  DESKTOP_VIEW_MODES,
  isNodeViewMode,
  NODE_VIEWS,
  type CardStyle,
  type CardStyleMap,
  type NodeViewMode,
} from "@/types/nodeView";

export { CARD_STYLES, type CardStyle, type CardStyleMap };
export const DEFAULT_CARD_STYLE: CardStyle = "classic";

export const CARD_STYLE_LABELS: Record<CardStyle, string> = {
  classic: "经典",
  clean: "清爽",
  data: "数据",
};

/** 视图分段上的一个字角标。 */
export const CARD_STYLE_SHORT_LABELS: Record<CardStyle, string> = {
  classic: "经",
  clean: "清",
  data: "数",
};

export const CARD_STYLE_DESCRIPTIONS: Record<CardStyle, string> = {
  classic: "现在的样子，信息最全",
  clean: "对齐网格，去掉装饰图标",
  data: "数字优先，一眼看全",
};

/** 所有视图默认支持全部风格。 */
export const CARD_STYLE_AVAILABILITY = Object.fromEntries<readonly CardStyle[]>(
  DESKTOP_VIEW_MODES.map((view) => [view, CARD_STYLES]),
) as Record<NodeViewMode, readonly CardStyle[]>;

export function isCardStyle(value: unknown): value is CardStyle {
  return CARD_STYLES.some((style) => style === value);
}

export function isCardStyleAvailable(
  view: NodeViewMode,
  style: CardStyle,
  availability: Record<NodeViewMode, readonly CardStyle[]> = CARD_STYLE_AVAILABILITY,
): boolean {
  return availability[view].includes(style);
}

export function normalizeCardStyle(value: unknown, fallback: CardStyle = DEFAULT_CARD_STYLE): CardStyle {
  return isCardStyle(value) ? value : fallback;
}

/**
 * 站长按视图覆盖表：非对象 → {}；未知视图键、非法值、与总默认相同的值都丢掉，保持稀疏
 * （保存时也按这个写回）。以后新增视图会自动跟随总默认，不用补键。
 */
export function normalizeCardStyleByView(raw: unknown, defaultStyle: CardStyle): CardStyleMap {
  if (!isRecord(raw)) {
    return {};
  }
  const out: CardStyleMap = {};
  for (const view of DESKTOP_VIEW_MODES) {
    const value = raw[view];
    if (isCardStyle(value) && value !== defaultStyle) {
      out[view] = value;
    }
  }
  return out;
}

export interface CardStyleSiteSettings {
  defaultCardStyle: CardStyle;
  cardStyleByView: CardStyleMap;
  allowVisitorCardStyle: boolean;
}

/** 站长给某视图定的默认风格（不考虑是否已实现）。 */
export function siteCardStyleFor(view: NodeViewMode, settings: Pick<CardStyleSiteSettings, "defaultCardStyle" | "cardStyleByView">): CardStyle {
  return settings.cardStyleByView[view] ?? settings.defaultCardStyle ?? DEFAULT_CARD_STYLE;
}

/**
 * 访客本机存储 `komaritheme:card-style`：JSON map，只含改过的视图。
 * 解析失败、不是对象、未知键、非法值一律忽略（读时不回写，避免多标签页互相覆盖）。
 * 保险起见，读到裸字符串（v1 设想过的格式）时当作“所有视图都是它”。
 */
export function parseVisitorCardStyleMap(raw: string | null | undefined): CardStyleMap {
  if (raw == null || raw === "") {
    return {};
  }
  if (isCardStyle(raw)) {
    return Object.fromEntries(DESKTOP_VIEW_MODES.map((view) => [view, raw]));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (isCardStyle(parsed)) {
    return Object.fromEntries(DESKTOP_VIEW_MODES.map((view) => [view, parsed]));
  }
  if (!isRecord(parsed)) {
    return {};
  }
  const out: CardStyleMap = {};
  for (const view of DESKTOP_VIEW_MODES) {
    const value = parsed[view];
    if (isCardStyle(value)) {
      out[view] = value;
    }
  }
  return out;
}

export function serializeVisitorCardStyleMap(map: CardStyleMap): string | null {
  const entries = DESKTOP_VIEW_MODES.filter((view) => map[view] != null).map((view) => [view, map[view]]);
  return entries.length === 0 ? null : JSON.stringify(Object.fromEntries(entries));
}

/**
 * URL `?card-style=`：`data` 作用于全部视图，或 `large:data,split:clean`。只用于分享 / 截图，
 * 不写存储。非法片段忽略；整体解析不出任何东西时返回 null（等于没传）。
 */
export function parseCardStyleParam(param: string | null | undefined): CardStyleMap | null {
  const value = param?.trim();
  if (!value) {
    return null;
  }
  if (isCardStyle(value)) {
    return Object.fromEntries(DESKTOP_VIEW_MODES.map((view) => [view, value]));
  }
  const out: CardStyleMap = {};
  for (const part of value.split(",")) {
    const [view, style] = part.split(":").map((s) => s.trim());
    if (isNodeViewMode(view) && isCardStyle(style)) {
      out[view] = style;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

type CardStyleSource = "url" | "visitor" | "site-view" | "site" | "fallback";

export interface ResolvedCardStyle {
  /** 实际渲染的风格（一定已实现）。 */
  style: CardStyle;
  source: CardStyleSource;
  /** 站长给这个视图定的默认（选择器上的“站长默认”标记）。 */
  siteDefault: CardStyle;
  /** 访客是否改过这个视图（角标实心）。 */
  visitorOverride: boolean;
  /** 优先级更高、但这个视图还没实现的风格（选择器里要说明“按经典显示”）；没有则 null。 */
  skipped: CardStyle | null;
}

interface ResolveCardStyleInput {
  view: NodeViewMode;
  urlMap: CardStyleMap | null;
  visitorMap: CardStyleMap;
  settings: CardStyleSiteSettings;
  availability?: Record<NodeViewMode, readonly CardStyle[]>;
}

/**
 * 生效顺序：URL › 访客（站长允许时）› 站长按视图 › 站长总默认 › 经典。
 * 某一级给出的风格这个视图还没实现时跳到下一级，并在 skipped 里记下，交给 UI 明说。
 */
export function resolveCardStyle({
  view,
  urlMap,
  visitorMap,
  settings,
  availability = CARD_STYLE_AVAILABILITY,
}: ResolveCardStyleInput): ResolvedCardStyle {
  const siteDefault = siteCardStyleFor(view, settings);
  const visitorStyle = settings.allowVisitorCardStyle ? visitorMap[view] : undefined;
  const candidates: [CardStyle | undefined, CardStyleSource][] = [
    [urlMap?.[view], "url"],
    [visitorStyle, "visitor"],
    [settings.cardStyleByView[view], "site-view"],
    [settings.defaultCardStyle, "site"],
  ];
  let skipped: CardStyle | null = null;
  for (const [style, source] of candidates) {
    if (style == null) {
      continue;
    }
    if (isCardStyleAvailable(view, style, availability)) {
      return { style, source, siteDefault, visitorOverride: visitorStyle != null, skipped };
    }
    skipped ??= style;
  }
  return {
    style: DEFAULT_CARD_STYLE,
    source: "fallback",
    siteDefault,
    visitorOverride: visitorStyle != null,
    skipped,
  };
}

/** 访客选择某视图的风格：等于站长默认就删键（重新跟随站长），否则写入。返回新 map。 */
export function setVisitorCardStyle(
  map: CardStyleMap,
  view: NodeViewMode,
  style: CardStyle,
  siteDefault: CardStyle,
): CardStyleMap {
  const next: CardStyleMap = { ...map };
  if (style === siteDefault) {
    delete next[view];
  } else {
    next[view] = style;
  }
  return next;
}

export function resetVisitorCardStyle(map: CardStyleMap, view: NodeViewMode): CardStyleMap {
  const next: CardStyleMap = { ...map };
  delete next[view];
  return next;
}

export interface ApplyToAllResult {
  map: CardStyleMap;
  applied: NodeViewMode[];
  skipped: NodeViewMode[];
}

/**
 * 把一个风格应用到全部视图：没实现这个风格的视图跳过、保持原样（交给撤销提示写明）。
 * `views` 是当前设备能看到的视图（手机没有列表）。
 */
export function applyCardStyleToAll(
  map: CardStyleMap,
  style: CardStyle,
  views: readonly NodeViewMode[],
  siteDefaultOf: (view: NodeViewMode) => CardStyle,
  availability: Record<NodeViewMode, readonly CardStyle[]> = CARD_STYLE_AVAILABILITY,
): ApplyToAllResult {
  let next = map;
  const applied: NodeViewMode[] = [];
  const skipped: NodeViewMode[] = [];
  for (const view of views) {
    if (!isCardStyleAvailable(view, style, availability)) {
      skipped.push(view);
      continue;
    }
    next = setVisitorCardStyle(next, view, style, siteDefaultOf(view));
    applied.push(view);
  }
  return { map: next, applied, skipped };
}

/** 访客改过的视图个数（“全部恢复（n 个视图）”）。只数当前设备能看到的视图。 */
export function countVisitorOverrides(map: CardStyleMap, views: readonly NodeViewMode[]): number {
  return views.filter((view) => map[view] != null).length;
}

/** “迷你、列表” 这种顿号串，给提示文案用。 */
export function joinViewLabels(views: readonly NodeViewMode[]): string {
  return views.map((view) => NODE_VIEWS[view].label).join("、");
}
