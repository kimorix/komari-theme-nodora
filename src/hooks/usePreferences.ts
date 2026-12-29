import { useCallback, useSyncExternalStore } from "react";
import { subscribeMediaQuery } from "@/utils/mediaQuery";
import {
  persistAppearance as persistAppearanceToStorage,
  readStoredAppearance,
} from "@/utils/appearanceStorage";
import type { Appearance } from "@/features/settings/themeSettings";

type ResolvedAppearance = "light" | "dark";
const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";

interface PrefsState {
  appearance: Appearance;
  resolvedAppearance: ResolvedAppearance;
}

const DEFAULTS: PrefsState = {
  appearance: "system",
  resolvedAppearance: "dark",
};

let themeFlipTimer: number | null = null;
let systemAppearanceMediaQuery: MediaQueryList | null = null;

function getSystemAppearanceMediaQuery() {
  if (typeof window === "undefined" || !window.matchMedia) {
    return null;
  }
  systemAppearanceMediaQuery ??= window.matchMedia(SYSTEM_DARK_QUERY);
  return systemAppearanceMediaQuery;
}

function resolveAppearance(a: Appearance): ResolvedAppearance {
  if (a === "system") {
    return getSystemAppearanceMediaQuery()?.matches ? "dark" : "light";
  }
  return a;
}

function persistAppearance(value: Appearance) {
  // 存成 JSON 字符串,以兼容会解析这个 key 的旧主题包;只写带命名空间的新键。
  persistAppearanceToStorage(localStorage, value);
}

const listeners = new Set<() => void>();
let snapshot: PrefsState = { ...DEFAULTS };

function emit() {
  for (const l of listeners) {
    l();
  }
}

function markThemeFlip() {
  const root = document.documentElement;
  root.classList.add("theme-flip");
  if (themeFlipTimer != null) {
    window.clearTimeout(themeFlipTimer);
  }
  themeFlipTimer = window.setTimeout(() => {
    root.classList.remove("theme-flip");
    themeFlipTimer = null;
  }, 140);
}

function applyResolvedAppearance(resolvedAppearance: ResolvedAppearance) {
  const root = document.documentElement;
  root.dataset.appearance = resolvedAppearance;
  root.style.colorScheme = resolvedAppearance;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content = resolvedAppearance === "dark" ? "#000000" : "#F5F5F7";
  }
}

function commit(next: Partial<PrefsState>) {
  const merged: PrefsState = { ...snapshot, ...next };
  if (next.appearance) {
    merged.resolvedAppearance = resolveAppearance(merged.appearance);
  }
  if (
    snapshot.appearance === merged.appearance &&
    snapshot.resolvedAppearance === merged.resolvedAppearance
  ) {
    return;
  }
  if (snapshot.resolvedAppearance !== merged.resolvedAppearance) {
    markThemeFlip();
  }
  snapshot = merged;
  applyResolvedAppearance(merged.resolvedAppearance);
  emit();
}

function refreshSystemAppearance() {
  if (snapshot.appearance === "system") {
    commit({ appearance: "system" });
  }
}

function handleVisibilityChange() {
  if (!document.hidden) {
    refreshSystemAppearance();
  }
}

let systemListenersAttached = false;
let mediaUnsubscribe: (() => void) | null = null;

function ensureSystemListeners() {
  if (systemListenersAttached || typeof window === "undefined") {
    return;
  }
  systemListenersAttached = true;
  const mediaQuery = getSystemAppearanceMediaQuery();
  if (mediaQuery) {
    mediaUnsubscribe = subscribeMediaQuery(mediaQuery, refreshSystemAppearance);
  }
  window.addEventListener("focus", refreshSystemAppearance);
  document.addEventListener("visibilitychange", handleVisibilityChange);
}

function clearSystemListeners() {
  if (!systemListenersAttached || typeof window === "undefined") {
    return;
  }
  systemListenersAttached = false;
  mediaUnsubscribe?.();
  mediaUnsubscribe = null;
  window.removeEventListener("focus", refreshSystemAppearance);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
}

function initializeAppearance() {
  const stored = readStoredAppearance(localStorage);
  if (stored.hasExplicitPreference) {
    persistAppearance(stored.appearance);
  }
  snapshot = {
    appearance: stored.appearance,
    resolvedAppearance: resolveAppearance(stored.appearance),
  };
  applyResolvedAppearance(snapshot.resolvedAppearance);
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  initializeAppearance();
}

function subscribe(l: () => void) {
  const wasEmpty = listeners.size === 0;
  listeners.add(l);
  if (wasEmpty) {
    ensureSystemListeners();
  }
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) {
      clearSystemListeners();
    }
  };
}

function getSnapshot() {
  return snapshot;
}

export function usePreferences() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const setAppearance = useCallback((a: Appearance) => {
    persistAppearance(a);
    commit({ appearance: a });
  }, []);

  return {
    appearance: state.appearance,
    resolvedAppearance: state.resolvedAppearance,
    setAppearance,
  };
}
