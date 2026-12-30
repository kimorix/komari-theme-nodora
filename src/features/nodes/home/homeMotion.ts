import { flushSync } from "react-dom";
import { prefersReducedMotion } from "@/utils/mediaQuery";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { fadeAppearance } from "./appearanceFade";
import "./styles/home-motion.css";

// 只截取可见区域，限制迷你视图下同时分配的快照数量。
const MAX_SNAPSHOTS = 24;

interface RunningMotion {
  animation: ViewTransition;
  updated: boolean;
  finish: () => void;
}

let running: RunningMotion | null = null;

function canTransition() {
  return typeof document.startViewTransition === "function" && !prefersReducedMotion() &&
    !document.hidden && !document.documentElement.dataset.homeMotion;
}

function transition(kind: string, update: () => void, cleanup: () => void) {
  document.documentElement.dataset.homeMotion = kind;
  const animation = document.startViewTransition(() => {
    motion.updated = true;
    update();
  });
  const motion: RunningMotion = {
    animation,
    updated: false,
    finish: () => {
      if (running === motion) {
        running = null;
        cleanup();
        delete document.documentElement.dataset.homeMotion;
      }
    },
  };
  running = motion;
  // 快速切换或页面离开可跳过动画，浏览器仍会执行更新回调。
  void animation.ready.catch(() => undefined);
  void animation.finished.then(motion.finish, motion.finish);
}

/** 连续点选时立即收掉上一段，从当前结果接着动；上一段还没提交时排在它后面。 */
function interrupt(update: () => void): boolean {
  if (document.documentElement.dataset.homeMotion !== "layout" || !running) {
    return false;
  }
  if (!running.updated) {
    void running.animation.updateCallbackDone.then(update, update);
    return true;
  }
  running.animation.skipTransition();
  running.finish();
  return false;
}

export function revealAppearance(current: "light" | "dark", update: () => void) {
  if (typeof document.startViewTransition !== "function" && !prefersReducedMotion() && !document.hidden) {
    fadeAppearance(update);
    return;
  }
  if (!canTransition()) {
    update();
    return;
  }
  // 依据切换前实际显示的配色选择对角起点，跟随系统时也保持同一方向。
  const origin = current === "dark" ? "100% 0%" : "0% 100%";
  const radius = Math.hypot(innerWidth, innerHeight);
  document.documentElement.style.setProperty("--wave-origin", origin);
  document.documentElement.style.setProperty("--wave-radius", `${Math.ceil(radius)}px`);
  transition("theme", () => flushSync(update), () => {
    document.documentElement.style.removeProperty("--wave-origin");
    document.documentElement.style.removeProperty("--wave-radius");
  });
}

function visibleNodes() {
  const visible = new Map<string, HTMLElement>();
  for (const element of document.querySelectorAll<HTMLElement>(`.node-view-host [${SCROLL_ANCHOR_ATTR}]`)) {
    const box = element.getBoundingClientRect();
    if (box.height && box.bottom > 0 && box.top < innerHeight) {
      visible.set(element.getAttribute(SCROLL_ANCHOR_ATTR)!, element);
    }
    if (visible.size >= MAX_SNAPSHOTS) {
      break;
    }
  }
  return visible;
}

/** 留在屏幕内的卡片变形，新出现的上浮，离开的淡出。 */
type RowRole = "nodora-row" | "nodora-enter" | "nodora-leave";

function markRow(element: HTMLElement, name: string, role: RowRole) {
  element.style.viewTransitionName = name;
  element.style.viewTransitionClass = role;
}

/** 两次提交之间以节点标识配对，换视图和换风格共用。 */
export function morphNodeView(update: () => void) {
  if (interrupt(update)) {
    return;
  }
  // 模态抽屉画在页面快照里，卡片快照会盖住它，此时直接替换。
  if (!canTransition() || document.querySelector('[aria-modal="true"]')) {
    update();
    return;
  }
  const before = visibleNodes();
  if (!before.size) {
    update();
    return;
  }
  // 此后重建的卡片不再播放进度条入场。
  document.documentElement.dataset.nodesSettled = "";
  const elements = new Set(before.values());
  let index = 0;
  for (const element of elements) {
    markRow(element, `nodora-row-${index++}`, "nodora-leave");
  }
  transition("layout", () => {
    flushSync(update);
    for (const [id, element] of visibleNodes()) {
      const prev = before.get(id);
      if (prev) {
        markRow(element, prev.style.viewTransitionName, "nodora-row");
      } else {
        markRow(element, `nodora-row-${index++}`, "nodora-enter");
      }
      elements.add(element);
    }
  }, () => {
    for (const el of elements) {
      el.style.removeProperty("view-transition-name");
      el.style.removeProperty("view-transition-class");
    }
  });
}
