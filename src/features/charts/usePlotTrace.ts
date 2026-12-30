import * as React from "react";
import { prefersReducedMotion } from "@/utils/mediaQuery";

// 只在首次拿到有效采样时描绘一次；隐身页和屏外卡片不产生逐帧开销。
const TRACE_MS = 1260;
const FADE_MS = 210;
const TRACE_DELAY_MS = 110;
/** 与 rate-plot.css 里 .lp-tracer-window 向外扩的距离一致，给光晕留位置。 */
const TRACER_BLEED_PX = 10;

export type PlotCoordinate = { x: number; up: number; down: number };

/** 光点窗口比曲线四周各大 TRACER_BLEED_PX，把曲线内的比例换算成窗口里的位置。 */
function tracerOffset(ratio: number) {
  return `calc(${TRACER_BLEED_PX}px + (100% - ${2 * TRACER_BLEED_PX}px) * ${ratio})`;
}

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
    // 百分比相对曲线自身的外框，历史不满一小时也从头描到尾。
    [100, 0].map((hidden) => ({ clipPath: `inset(-12px ${hidden}% -12px -10px)` })),
    timing,
  );
  const animations = [reveal];
  for (const key of ["up", "down"] as const) {
    const tip = host.querySelector<HTMLElement>(`.lp-tracer.lp-${key}`)!;
    // 用 left / top 而不是 transform：后者在 Safari 里由合成线程播放，主线程一忙就和曲线的裁切错开。
    const frames = points.map((p) => ({
      left: tracerOffset(p.x),
      top: tracerOffset(p[key]),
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
  // 每条曲线只描一次：首页藏起来再回来会重跑副作用，不能跟着重播。
  const drawn = React.useRef(false);
  React.useLayoutEffect(() => {
    if (!ready) {
      initial.current = [];
      drawn.current = false;
    } else if (!initial.current.length) {
      initial.current = coords;
    }
  }, [coords, ready]);
  React.useLayoutEffect(() => {
    const host = ref.current;
    if (!ready || drawn.current || !host?.animate) {
      return;
    }
    if (document.hidden || prefersReducedMotion()) {
      drawn.current = true;
      return;
    }
    // 换视图、换风格会重建卡片，曲线直接画好，不再从头描一遍。
    if (document.documentElement.dataset.homeMotion === "layout") {
      drawn.current = true;
      return;
    }
    const bounds = host.getBoundingClientRect();
    if (bounds.top >= innerHeight || bounds.bottom <= 0) {
      drawn.current = true;
      return;
    }
    const delay = large ? 0 : TRACE_DELAY_MS + Math.round(bounds.top / innerHeight * TRACE_DELAY_MS);
    const animations = runTrace(host, initial.current, delay);
    // 播完或中途取消都算描过；取消是异步通知，不影响严格模式下紧接着的第二次执行。
    const markDrawn = () => {
      drawn.current = true;
    };
    void animations[0]?.finished.then(markDrawn, markDrawn);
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
