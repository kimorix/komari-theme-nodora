import { useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation, useNavigationType } from "react-router";

// 记录「从首页进入详情页」这一跳：首页当时的查询参数（筛选）与它在 history 里的下标。
// 详情页「返回全部节点」据此决定用 navigate(-1)（回到带筛选、带滚动位置的首页）还是跳 "/"。
// 存 sessionStorage：刷新详情页后 history 栈仍在，返回依然可以 -1。

interface DetailOrigin {
  /** 首页离开时的 search（含 ?） */
  search: string;
  /** 首页那一条 history 记录的 react-router idx；拿不到为 null */
  idx: number | null;
}

const STORAGE_KEY = "komaritheme:detail-origin";
const listeners = new Set<() => void>();
let current: DetailOrigin | null = readStored();

function parseStored(raw: string | null): DetailOrigin | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DetailOrigin>;
    if (typeof parsed.search !== "string") {
      return null;
    }
    return {
      search: parsed.search,
      idx: typeof parsed.idx === "number" ? parsed.idx : null,
    };
  } catch {
    return null;
  }
}

function readStored(): DetailOrigin | null {
  if (typeof window === "undefined") {
    return null;
  }
  return parseStored(window.sessionStorage.getItem(STORAGE_KEY));
}

function setOrigin(next: DetailOrigin | null) {
  if (current === next) {
    return;
  }
  current = next;
  try {
    if (next) {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
    else {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // 隐私模式等写不进去时只保留内存态
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => current;

export function useDetailOrigin(): DetailOrigin | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function readHistoryIdx(): number | null {
  const state = window.history.state as { idx?: unknown } | null;
  return typeof state?.idx === "number" ? state.idx : null;
}

function isHomeDashboard(pathname: string, search: string) {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  return normalized === "/" && new URLSearchParams(search).get("view") !== "theme-manage";
}

function isInstancePath(pathname: string) {
  return /^\/instance\/[^/]+/i.test(pathname);
}

/** 挂在 AppShell：观察路由跳转，维护来源记录。 */
export function useDetailOriginTracker() {
  const { pathname, search, key } = useLocation();
  const navigationType = useNavigationType();
  const previousRef = useRef<{ pathname: string; search: string } | null>(null);

  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = { pathname, search };
    if (!isInstancePath(pathname)) {
      // 离开详情页（回首页或去别的页面）后来源作废。
      setOrigin(null);
      return;
    }
    if (
      previous &&
      navigationType === "PUSH" &&
      isHomeDashboard(previous.pathname, previous.search)
    ) {
      const idx = readHistoryIdx();
      setOrigin({ search: previous.search, idx: idx == null ? null : idx - 1 });
    }
    // key 变化才代表一次导航；pathname/search 由同一次 location 带来
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
