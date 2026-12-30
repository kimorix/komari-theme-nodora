import * as React from "react";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { MOBILE_VIEWPORT_QUERY, prefersReducedMotion } from "@/utils/mediaQuery";
import type { BusiestRow } from "./useBusiestRanking";

// 浏览器完成新排序后再按旧位置回推。绝对名次不变时不重播。
const RANK_MOVE_MS = 510;
export function useRankMotion(rows: readonly BusiestRow[]) {
  const ref = React.useRef<HTMLOListElement>(null);
  const previous = React.useRef(new Map<string, number>());
  const order = JSON.stringify(rows.map((row) => row.uuid));
  React.useLayoutEffect(() => {
    const next = new Map<string, number>();
    for (const item of Array.from(ref.current?.children ?? [])) {
      if (!(item instanceof HTMLElement)) {
        continue;
      }
      const id = item.dataset.rankId!;
      const top = item.offsetTop;
      const old = previous.current.get(id);
      next.set(id, top);
      if (old == null || old === top || !item.animate || prefersReducedMotion()) {
        continue;
      }
      const lift = old > top;
      item.animate([
        { transform: `translateY(${old - top}px)` },
        { transform: `translateY(${(old - top) / 2}px) scale(${lift ? 1.025 : .965})`,
          background: lift ? "var(--tint)" : "var(--surface-elev)", offset: .44 },
        { transform: "none" },
      ], { duration: RANK_MOVE_MS, easing: "cubic-bezier(.34,.08,.18,1)" });
    }
    previous.current = next;
  }, [order]);
  return ref;
}

// 收起排行后，将榜首速率引到同一节点的名称。筛选掉或不在屏幕内时不移动页面。
const RELAY_MS = 760;
function relayPath(svg: SVGSVGElement, uuid: string) {
  const source = svg.parentElement?.querySelector('.tn-reading[data-live="true"] .tabular');
  const target = document.querySelector(
    `.node-view-host [${SCROLL_ANCHOR_ATTR}="${CSS.escape(uuid)}"] .nc-namer a`,
  );
  if (!source || !target) {
    return;
  }
  const start = source.getBoundingClientRect();
  const end = target.getBoundingClientRect();
  if (!start.width || !end.width || start.top < 0 || end.bottom > innerHeight || end.top <= start.bottom) {
    return;
  }
  const box = svg.getBoundingClientRect();
  const x = start.right - box.left;
  const y = start.top + start.height / 2 - box.top;
  const left = end.left - box.left;
  const top = end.top + end.height / 2 - box.top;
  return `M${x},${y} C${box.width + 20},${y} ${box.width},${top} ${left},${top}`;
}

export function useRankRelay(open: boolean, uuid?: string) {
  const ref = React.useRef<SVGSVGElement>(null);
  const wasOpen = React.useRef(false);
  // 离开首页时榜单会一并收起，不算用户主动收起，回来不播放。
  React.useLayoutEffect(() => () => { wasOpen.current = false; }, []);
  React.useLayoutEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    const svg = ref.current;
    if (!closed || !uuid || !svg?.animate || !window.matchMedia?.(MOBILE_VIEWPORT_QUERY).matches ||
      prefersReducedMotion() || document.hidden) {
      return;
    }
    const path = relayPath(svg, uuid);
    if (!path) {
      return;
    }
    const animations = Array.from(svg.querySelectorAll("path"), (line, i) => {
      line.setAttribute("d", path);
      const tail = i === 0 ? 13 : 0;
      return line.animate([
        { strokeDashoffset: tail, opacity: 0 },
        { opacity: 1, offset: .16 },
        { opacity: 1, offset: .8 },
        { strokeDashoffset: tail - 100, opacity: 0 },
      ], { duration: RELAY_MS, easing: "cubic-bezier(.38,.07,.16,1)" });
    });
    const stop = () => animations.forEach((animation) => animation.cancel());
    window.addEventListener("scroll", stop, { once: true });
    window.addEventListener("resize", stop, { once: true });
    return () => {
      window.removeEventListener("scroll", stop);
      window.removeEventListener("resize", stop);
      stop();
    };
  }, [open, uuid]);
  return ref;
}
