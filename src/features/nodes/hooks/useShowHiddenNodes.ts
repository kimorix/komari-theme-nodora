import { useSyncExternalStore } from "react";

// 临时显示主题级隐藏节点的开关:只在当前会话生效,刷新后仍保留(与视图模式的
// session 覆盖同一个路子),关闭标签页即失效,不会改动主题设置里的隐藏列表本身。
// 注意:它只放行主题级隐藏,后台 hidden 节点本来就只对登录管理员可见,访客侧的
// useVisibleNodes 会把 showHidden 与登录态一起算,未登录时开关不起作用。
const STORAGE_KEY = "komaritheme:show-hidden-nodes-session";

function readStored(): boolean {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

let current: boolean = typeof window === "undefined" ? false : readStored();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function getShowHiddenNodes(): boolean {
  return current;
}

export function setShowHiddenNodes(value: boolean) {
  if (current === value) {
    return;
  }
  current = value;
  try {
    if (value) {
      window.sessionStorage.setItem(STORAGE_KEY, "1");
    }
    else {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // 隐私模式等写不进时仅本次会话内生效,不打断切换。
  }
  emit();
}

export function toggleShowHiddenNodes() {
  setShowHiddenNodes(!current);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useShowHiddenNodes() {
  const showHidden = useSyncExternalStore(subscribe, getShowHiddenNodes, () => false);
  return { showHidden, toggleShowHidden: toggleShowHiddenNodes };
}
