import * as React from "react";
import type { NodeViewMode } from "@/types/nodeView";
import { useSearchParams } from "react-router";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import {
  applyCardStyleToAll,
  CARD_STYLE_AVAILABILITY,
  parseCardStyleParam,
  parseVisitorCardStyleMap,
  resetVisitorCardStyle,
  resolveCardStyle,
  serializeVisitorCardStyleMap,
  setVisitorCardStyle,
  siteCardStyleFor,
  type ApplyToAllResult,
  type CardStyle,
  type CardStyleMap,
  type ResolvedCardStyle,
} from "@/features/nodes/model/cardStyle";

/** 访客按视图选的风格（JSON map，只含改过的视图）。localStorage 本来就按设备隔离，不分桌面 / 手机。 */
const CARD_STYLE_STORAGE_KEY = "komaritheme:card-style";
const CARD_STYLE_PARAM = "card-style";

const listeners = new Set<() => void>();
let rawSnapshot: string | null = null;
let mapSnapshot: CardStyleMap = {};
let initialized = false;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(CARD_STYLE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function refresh() {
  const raw = readRaw();
  if (initialized && raw === rawSnapshot) {
    return;
  }
  initialized = true;
  rawSnapshot = raw;
  mapSnapshot = parseVisitorCardStyleMap(raw);
}

function getSnapshot(): CardStyleMap {
  if (!initialized) {
    refresh();
  }
  return mapSnapshot;
}

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

// 跨标签同步：别的标签页改了风格，这里跟着变；读时从不回写，避免两个标签互相覆盖。
const onStorage = (event: StorageEvent) => {
  if (event.key !== null && event.key !== CARD_STYLE_STORAGE_KEY) {
    return;
  }
  refresh();
  emit();
};

function subscribe(listener: () => void) {
  if (listeners.size === 0 && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

/** 写入访客 map（只在用户手势里调用）。也用于“撤销”时整体还原。 */
export function writeVisitorCardStyleMap(map: CardStyleMap) {
  const serialized = serializeVisitorCardStyleMap(map);
  try {
    if (serialized == null) {
      window.localStorage.removeItem(CARD_STYLE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(CARD_STYLE_STORAGE_KEY, serialized);
    }
  } catch {
    // 隐私模式写不进去时，本页内存里仍生效。
  }
  initialized = true;
  rawSnapshot = serialized;
  mapSnapshot = parseVisitorCardStyleMap(serialized);
  emit();
}

export function readVisitorCardStyleMap(): CardStyleMap {
  return getSnapshot();
}

export interface CardStyleController {
  /** 站长是否允许访客自选；false 时选择器不显示风格区。 */
  allowVisitor: boolean;
  visitorMap: CardStyleMap;
  /** URL 参数是否在强制某些视图的风格（选择器里提示“链接指定了风格”）。 */
  urlMap: CardStyleMap | null;
  resolve: (view: NodeViewMode) => ResolvedCardStyle;
  styleFor: (view: NodeViewMode) => CardStyle;
  siteDefaultFor: (view: NodeViewMode) => CardStyle;
  isAvailable: (view: NodeViewMode, style: CardStyle) => boolean;
  set: (view: NodeViewMode, style: CardStyle) => void;
  resetView: (view: NodeViewMode) => void;
  resetAll: () => void;
  applyToAll: (style: CardStyle, views: readonly NodeViewMode[]) => ApplyToAllResult;
}

/**
 * 首页卡片风格的唯一入口：网格、分栏、桌面弹层、手机抽屉都从这里读写。
 * 解析全部交给 utils/cardStyle.ts 的纯函数（resolveCardStyle）。
 */
export function useCardStyle(): CardStyleController {
  const settings = useThemeSettings();
  const visitorMap = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [searchParams] = useSearchParams();
  const param = searchParams.get(CARD_STYLE_PARAM);
  const urlMap = React.useMemo(() => parseCardStyleParam(param), [param]);
  const { defaultCardStyle, cardStyleByView, allowVisitorCardStyle } = settings;
  const siteSettings = React.useMemo(
    () => ({ defaultCardStyle, cardStyleByView, allowVisitorCardStyle }),
    [defaultCardStyle, cardStyleByView, allowVisitorCardStyle],
  );

  const resolve = React.useCallback(
    (view: NodeViewMode) => resolveCardStyle({ view, urlMap, visitorMap, settings: siteSettings }),
    [siteSettings, urlMap, visitorMap],
  );
  const styleFor = React.useCallback((view: NodeViewMode) => resolve(view).style, [resolve]);
  const siteDefaultFor = React.useCallback(
    (view: NodeViewMode) => siteCardStyleFor(view, siteSettings),
    [siteSettings],
  );
  const isAvailable = React.useCallback(
    (view: NodeViewMode, style: CardStyle) => CARD_STYLE_AVAILABILITY[view].includes(style),
    [],
  );
  const set = React.useCallback(
    (view: NodeViewMode, style: CardStyle) => {
      if (!CARD_STYLE_AVAILABILITY[view].includes(style)) {
        return;
      }
      writeVisitorCardStyleMap(setVisitorCardStyle(getSnapshot(), view, style, siteDefaultFor(view)));
    },
    [siteDefaultFor],
  );
  const resetView = React.useCallback((view: NodeViewMode) => {
    writeVisitorCardStyleMap(resetVisitorCardStyle(getSnapshot(), view));
  }, []);
  const resetAll = React.useCallback(() => writeVisitorCardStyleMap({}), []);
  const applyToAll = React.useCallback(
    (style: CardStyle, views: readonly NodeViewMode[]) => {
      const result = applyCardStyleToAll(getSnapshot(), style, views, siteDefaultFor);
      writeVisitorCardStyleMap(result.map);
      return result;
    },
    [siteDefaultFor],
  );

  return React.useMemo(
    () => ({
      allowVisitor: allowVisitorCardStyle,
      visitorMap,
      urlMap,
      resolve,
      styleFor,
      siteDefaultFor,
      isAvailable,
      set,
      resetView,
      resetAll,
      applyToAll,
    }),
    [allowVisitorCardStyle, visitorMap, urlMap, resolve, styleFor, siteDefaultFor, isAvailable, set, resetView, resetAll, applyToAll],
  );
}
