import * as React from "react";
import { prefersReducedMotion } from "@/utils/mediaQuery";

// 只在首次拿到有效采样时描绘一次；隐身页和屏外卡片不产生逐帧开销。
const TRACE_MS = 1260;
const FADE_MS = 210;
const TRACE_DELAY_MS = 110;

export type PlotCoordinate = { x: number; up: number; down: number };

function runTrace(host: HTMLElement, points: PlotCoordinate[], delay: number) {
  const start = points[0].x;
  const end = points[points.length - 1].x;
  if (end <= start || points.some((p, i) => !Number.isFinite(p.x) || (i > 0 && p.x < points[i - 1].x))) {
    return [];
  }
  const timing = { duration: TRACE_MS, delay, fill: "backwards" as const };
  const traces = host.querySelector<SVGElement>(".lp-traces");
  if (typeof traces?.animate !== "function") {
    return [];
  }
  const reveal = traces.animate(
    [start, end].map((x) => ({ clipPath: `inset(-12px ${(1 - x) * 100}% -12px -10px)` })),
    timing,
  );
  const animations = [reveal];
  for (const key of ["up", "down"] as const) {
    const tip = host.querySelector<HTMLElement>(`.lp-tracer.lp-${key}`)!;
    const frames = points.map((p) => ({
      transform: `translate(${p.x * 100}%, ${p[key] * 100}%)`,
      offset: Math.max(0, Math.min(1, (p.x - start) / (end - start))),
    }));
    // 尾点淡出时保持原位，结束后释放位移动画。
    const motion = tip.animate(frames, { ...timing, fill: "both" });
    const fade = tip.animate(
      [{ opacity: 0 }, { opacity: 1, offset: .08 }, { opacity: 1, offset: .84 }, { opacity: 0 }],
      { duration: TRACE_MS + FADE_MS, delay },
    );
    fade.onfinish = () => motion.cancel();
    animations.push(motion, fade);
  }
  return animations;
}

export function usePlotTrace(
  ref: React.RefObject<HTMLDivElement | null>,
  coords: PlotCoordinate[],
  large: boolean,
) {
  const ready = coords.length > 1;
  const initial = React.useRef<PlotCoordinate[]>([]);
  React.useLayoutEffect(() => {
    if (!ready) {
      initial.current = [];
    } else if (!initial.current.length) {
      initial.current = coords;
    }
  }, [coords, ready]);
  React.useLayoutEffect(() => {
    const host = ref.current;
    if (!ready || !host?.animate || document.hidden || prefersReducedMotion()) {
      return;
    }
    // 换视图、换风格会重建卡片，曲线直接画好，不再从头描一遍。
    if (document.documentElement.dataset.homeMotion === "layout") {
      return;
    }
    const bounds = host.getBoundingClientRect();
    if (bounds.top >= innerHeight || bounds.bottom <= 0) {
      return;
    }
    const delay = large ? 0 : TRACE_DELAY_MS + Math.round(bounds.top / innerHeight * TRACE_DELAY_MS);
    const animations = runTrace(host, initial.current, delay);
    const cancel = () => animations.forEach((animation) => animation.cancel());
    host.addEventListener("pointerenter", cancel, { once: true });
    host.addEventListener("focus", cancel, { once: true });
    return () => {
      host.removeEventListener("pointerenter", cancel);
      host.removeEventListener("focus", cancel);
      cancel();
    };
  }, [ready, large, ref]);
}
