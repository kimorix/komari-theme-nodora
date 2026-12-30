import { flushSync } from "react-dom";
import { prefersReducedMotion } from "@/utils/mediaQuery";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import "./styles/home-motion.css";

// 只截取可见区域，限制迷你视图下同时分配的快照数量。
const MAX_SNAPSHOTS = 24;

function canTransition() {
  return typeof document.startViewTransition === "function" && !prefersReducedMotion() &&
    !document.hidden && !document.documentElement.dataset.homeMotion;
}

function transition(kind: string, update: () => void, cleanup: () => void, ready?: () => void) {
  document.documentElement.dataset.homeMotion = kind;
  const animation = document.startViewTransition(update);
  // 快速切换或页面离开可跳过动画，浏览器仍会执行更新回调。
  void animation.ready.then(ready, () => undefined);
  const finish = () => {
    cleanup();
    delete document.documentElement.dataset.homeMotion;
  };
  void animation.finished.then(finish, finish);
}

export function revealAppearance(button: HTMLElement, update: () => void) {
  if (!canTransition()) {
    update();
    return;
  }
  const box = button.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.documentElement.style.setProperty("--wave-origin", `${x}px ${y}px`);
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

interface MotionRow {
  name: string;
  from: DOMRect;
  to: DOMRect;
}

// 只改变独立快照的尺寸。先压到行高，再对齐各行，最后横向展开，反向切换镜像播放。
function animateRows(rows: MotionRow[]) {
  if (typeof KeyframeEffect === "undefined" || !("pseudoElement" in KeyframeEffect.prototype)) {
    return;
  }
  const frame = (x: number, y: number, width: number, height: number) => ({
    transform: `translate(${x}px, ${y}px)`, width: `${width}px`, height: `${height}px`,
  });
  rows.forEach(({ name, from, to }, i) => {
    const reverse = from.width > to.width;
    const card = reverse ? to : from;
    const row = reverse ? from : to;
    if (row.width < card.width * 1.4) {
      return;
    }
    const frames = [
      frame(card.x, card.y, card.width, card.height),
      frame(card.x, card.y, card.width, row.height),
      frame(card.x, row.y, card.width, row.height),
      frame(row.x, row.y, row.width, row.height),
    ];
    document.documentElement.animate(reverse ? frames.reverse() : frames, {
      pseudoElement: `::view-transition-group(${name})`,
      duration: 590, delay: Math.min(6, i) * 16, fill: "backwards", easing: "ease-in-out",
    });
  });
}

function markRow(element: HTMLElement, name: string) {
  element.style.viewTransitionName = name;
  element.style.viewTransitionClass = "nodora-row";
}

/** 两次提交之间以节点标识配对；离开首屏或尚未加载的节点随背景淡出。 */
export function morphNodeView(update: () => void) {
  if (!canTransition()) {
    update();
    return;
  }
  const before = visibleNodes();
  if (!before.size) {
    update();
    return;
  }
  const elements = new Set(before.values());
  const boxes = new Map<HTMLElement, DOMRect>();
  const rows: MotionRow[] = [];
  for (const element of elements) {
    boxes.set(element, element.getBoundingClientRect());
  }
  let index = 0;
  for (const element of elements) {
    markRow(element, `nodora-row-${index++}`);
  }
  transition("layout", () => {
    flushSync(update);
    for (const [id, element] of visibleNodes()) {
      const prev = before.get(id);
      if (prev) {
        const name = prev.style.viewTransitionName;
        rows.push({ name, from: boxes.get(prev)!, to: element.getBoundingClientRect() });
        markRow(element, name);
        elements.add(element);
      }
    }
  }, () => {
    for (const el of elements) {
      el.style.removeProperty("view-transition-name");
      el.style.removeProperty("view-transition-class");
    }
  }, () => animateRows(rows));
}
