import * as React from "react";
import { clearCssColorCache } from "@/features/charts/canvasColors";
import { usePublicConfig } from "@/features/settings/usePublicConfig";

// 深色背景的加深程度（0 灰黑 – 100 纯黑）。调整界面已在 0.1.22 移除，
// 这里只继续应用站点早先存下的值，让已有站点的深色外观保持不变。

export const DEFAULT_DARK_DEPTH = 0;
const CACHE_KEY = "komaritheme:dark-depth";

let version = 0;
let applied: number | null = null;
const listeners = new Set<() => void>();

/** 从 theme_settings 读出加深程度，非法值按默认处理。 */
export function readDarkDepth(settings: Record<string, unknown> | undefined): number {
  const parsed = Number(settings?.darkDepth ?? DEFAULT_DARK_DEPTH);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_DARK_DEPTH;
  }
  return Math.min(100, Math.max(0, Math.round(parsed)));
}

/** 只写强度变量；浅色不引用它。同时缓存一份，供 index.html 首帧恢复。 */
export function applyDarkDepth(depth: number) {
  if (depth === applied) {
    return;
  }
  applied = depth;
  const isDefault = depth === DEFAULT_DARK_DEPTH;
  const { style } = document.documentElement;
  if (isDefault) {
    style.removeProperty("--dark-depth");
  } else {
    style.setProperty("--dark-depth", String(depth));
  }
  try {
    if (isDefault) {
      localStorage.removeItem(CACHE_KEY);
    } else {
      localStorage.setItem(CACHE_KEY, String(depth));
    }
  } catch {
    // 缓存失败只影响下次首帧。
  }
  clearCssColorCache();
  version += 1;
  for (const listener of listeners) {
    listener();
  }
}

/** 把站点保存的加深程度应用到页面（在 AppShell 挂载一次）。 */
export function useDarkDepthSync() {
  const { data: config } = usePublicConfig();
  const depth = config ? readDarkDepth(config.theme_settings) : null;
  React.useEffect(() => {
    // 配置返回前保留 index.html 恢复的首帧缓存。
    if (depth != null) {
      applyDarkDepth(depth);
    }
  }, [depth]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** 画布读的是 CSS 变量，变量变化后靠它触发重绘。 */
export function useDarkDepthVersion(): number {
  return React.useSyncExternalStore(subscribe, () => version, () => version);
}
