import { flushSync } from "react-dom";

// 不拍快照的明暗切换：记下屏幕内每个元素换色前后的颜色，各自渐变过去。
// 不用 CSS transition：继承来的文字颜色会逐层追赶，越深的元素越慢。

const FADE_MS = 250;
/** 图标转动比换色长，标记要留到它转完。 */
const MARK_MS = 460;
/** 屏幕内元素太多时直接换色，不为动画卡顿。 */
const MAX_ELEMENTS = 2500;
const COLOR_PROPERTIES = ["backgroundColor", "color", "borderColor", "fill", "stroke"] as const;

type Colors = Record<(typeof COLOR_PROPERTIES)[number], string>;

/** 元素本身，或它用来画分隔线、圆点的伪元素。 */
interface Target {
  element: Element;
  pseudo?: "::before" | "::after";
}

let running: Animation[] = [];
let markTimer: number | undefined;

function visibleElements(): Element[] {
  const visible = [...document.body.querySelectorAll("*")].filter((element) => {
    const box = element.getBoundingClientRect();
    // 横线、竖线有一边是 0，也要算进来。
    return box.width + box.height > 0 && box.bottom >= 0 && box.top < innerHeight;
  });
  return [document.documentElement, document.body, ...visible];
}

function fadeTargets(elements: Element[]): Target[] {
  return elements.flatMap((element) => {
    const targets: Target[] = [{ element }];
    for (const pseudo of ["::before", "::after"] as const) {
      const { content } = getComputedStyle(element, pseudo);
      if (content && content !== "none" && content !== "normal") {
        targets.push({ element, pseudo });
      }
    }
    return targets;
  });
}

function readColors({ element, pseudo }: Target): Colors {
  const style = getComputedStyle(element, pseudo);
  const hasBorder = parseFloat(style.borderTopWidth) > 0 || parseFloat(style.borderBottomWidth) > 0;
  return {
    backgroundColor: style.backgroundColor,
    color: style.color,
    borderColor: hasBorder ? style.borderColor : "",
    fill: style.fill,
    stroke: style.stroke,
  };
}

function fadeTarget(target: Target, from: Colors, to: Colors) {
  const changed = COLOR_PROPERTIES.filter((key) => from[key] && to[key] && from[key] !== to[key]);
  if (changed.length === 0) {
    return;
  }
  const pick = (colors: Colors) => Object.fromEntries(changed.map((key) => [key, colors[key]]));
  running.push(target.element.animate([pick(from), pick(to)], {
    duration: FADE_MS,
    easing: "ease-out",
    pseudoElement: target.pseudo,
  }));
}

export function fadeAppearance(update: () => void) {
  const elements = visibleElements();
  if (elements.length > MAX_ELEMENTS || typeof document.body.animate !== "function") {
    update();
    return;
  }
  // 先读颜色再取消上一段：连续点按时从当前画面接着变。
  const targets = fadeTargets(elements);
  const before = targets.map(readColors);
  running.forEach((animation) => animation.cancel());
  running = [];
  const root = document.documentElement;
  root.dataset.themeFade = "";
  flushSync(update);
  // 全部读完再播：边播边读会读到父元素动画中的颜色，还会反复计算样式。
  const after = targets.map(readColors);
  targets.forEach((target, index) => {
    if (target.element.isConnected) {
      fadeTarget(target, before[index], after[index]);
    }
  });
  window.clearTimeout(markTimer);
  markTimer = window.setTimeout(() => {
    running = [];
    delete root.dataset.themeFade;
  }, MARK_MS);
}
