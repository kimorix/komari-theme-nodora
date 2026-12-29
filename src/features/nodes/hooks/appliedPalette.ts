import { useSyncExternalStore } from "react";
import { clearCssColorCache } from "@/features/charts/canvasColors";
import {
  DEFAULT_DARK_DEPTH,
  METRIC_COLOR_META,
  normalizeDarkDepth,
  toInputHex,
  type MetricColorKey,
  type MetricColors,
  type PaletteDraft,
} from "@/features/nodes/model/metricColors";

const DARK_DEPTH_CACHE_KEY = "komaritheme:dark-depth";

// ---- 已应用配色：写 CSS 变量 + 维护 version 让 canvas 卡片即时重绘 ----
let version = 0;
let appliedSig = "__init__";
let appliedDarkDepth: number | null = null;
let rafId: number | null = null;
const listeners = new Set<() => void>();

function bumpVersionThrottled() {
  // 合并同一帧的取色事件，避免重复重绘所有卡片。
  if (rafId != null) {
    return;
  }
  rafId = requestAnimationFrame(() => {
    rafId = null;
    version += 1;
    for (const l of listeners) {
      l();
    }
  });
}

/** 把一组配色应用到 <html>（CSS 变量即时覆盖；canvas 经 version 重绘）。相同配色不重复应用。 */
function applyMetricColors(colors: MetricColors) {
  const sig = JSON.stringify(colors ?? {});
  if (sig === appliedSig) {
    return;
  }
  appliedSig = sig;
  const root = document.documentElement;
  for (const { key, cssVar } of METRIC_COLOR_META) {
    const v = colors[key];
    if (v) {
      root.style.setProperty(cssVar, v);
    } else {
      root.style.removeProperty(cssVar);
    }
  }
  clearCssColorCache();
  bumpVersionThrottled();
}

/** 只设置强度变量；亮色 token 不引用它，因此调整不会污染浅色模式。 */
function applyDarkDepth(value: number) {
  const depth = normalizeDarkDepth(value);
  if (depth === appliedDarkDepth) {
    return;
  }
  appliedDarkDepth = depth;
  const root = document.documentElement;
  if (depth === DEFAULT_DARK_DEPTH) {
    root.style.removeProperty("--dark-depth");
  } else {
    root.style.setProperty("--dark-depth", String(depth));
  }
  clearCssColorCache();
  bumpVersionThrottled();
  try {
    if (depth === DEFAULT_DARK_DEPTH) {
      localStorage.removeItem(DARK_DEPTH_CACHE_KEY);
    } else {
      localStorage.setItem(DARK_DEPTH_CACHE_KEY, String(depth));
    }
  } catch {
    // 首帧缓存失败不影响当前预览与后端设置。
  }
}

/** 把整份配色应用到页面；与当前相同的部分不重复写。 */
export function applyPalette(palette: PaletteDraft) {
  const root = document.documentElement;
  const mono = palette.monoMetrics === true;
  if (mono !== (root.dataset.monoMetrics === "true")) {
    if (mono) {
      root.dataset.monoMetrics = "true";
    } else {
      delete root.dataset.monoMetrics;
    }
    clearCssColorCache();
    bumpVersionThrottled();
  }
  applyMetricColors(palette.colors);
  applyDarkDepth(palette.darkDepth);
}

/** 供 canvas 卡片（NodeCard）订阅：配色变化时拼进 redrawKey 触发重绘。 */
export function useMetricColorsVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => version,
    () => version,
  );
}

/** 读取每个指标当前生效的 hex（含默认 token），供取色器显示初值。 */
export function readEffectiveColors(): Record<MetricColorKey, string> {
  const styles = getComputedStyle(document.documentElement);
  const out = {} as Record<MetricColorKey, string>;
  for (const { key, cssVar } of METRIC_COLOR_META) {
    out[key] = toInputHex(styles.getPropertyValue(cssVar));
  }
  return out;
}
