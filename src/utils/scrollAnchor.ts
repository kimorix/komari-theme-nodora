// 切换视图 / 卡片风格时保持“首张可见卡”的位置：不同视图、不同风格的卡片高度不同，
// 只靠浏览器的 overflow-anchor 会跳到别的节点。切换前记下视口里第一张卡的 uuid 和它
// 离视口顶部的距离，React 提交后（useLayoutEffect）把它滚回原来的偏移。

export const SCROLL_ANCHOR_ATTR = "data-node-uuid";

export interface AnchorCandidate {
  uuid: string;
  top: number;
  bottom: number;
}

export interface ScrollAnchor {
  uuid: string;
  /** 卡片顶边相对视口顶部的距离（可为负：卡片上半截已滚出视口）。 */
  offset: number;
}

/**
 * 选锚点：视口顶部 `topInset` 以下第一张“还看得见”的卡（底边在 topInset 之下）。
 * 页面还没滚到卡片区（第一张卡整张在视口下方）时不需要锚点，返回 null。
 */
export function pickScrollAnchor(
  candidates: readonly AnchorCandidate[],
  viewportHeight: number,
  topInset = 0,
): ScrollAnchor | null {
  let best: AnchorCandidate | null = null;
  for (const c of candidates) {
    if (c.bottom <= topInset || c.top >= viewportHeight) {
      continue;
    }
    if (best == null || c.top < best.top) {
      best = c;
    }
  }
  if (!best) {
    return null;
  }
  // 第一张卡还完整地在视口里、且上方还有总览等内容时，切换后内容高度不变，不必纠正。
  if (best.top >= topInset && candidates.every((c) => c.top >= best.top)) {
    return null;
  }
  return { uuid: best.uuid, offset: best.top };
}

/** 恢复时需要滚动的距离：正数向下。 */
export function scrollAnchorDelta(anchor: ScrollAnchor, currentTop: number): number {
  return Math.round(currentTop - anchor.offset);
}

let pending: ScrollAnchor | null = null;

/** 在用户切换视图 / 风格之前调用（手势里）。 */
export function captureScrollAnchor() {
  if (typeof document === "undefined") {
    return;
  }
  const nodes = document.querySelectorAll<HTMLElement>(`[${SCROLL_ANCHOR_ATTR}]`);
  const candidates: AnchorCandidate[] = [];
  nodes.forEach((el) => {
    const uuid = el.getAttribute(SCROLL_ANCHOR_ATTR);
    if (!uuid) {
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.height === 0 && rect.width === 0) {
      return;
    }
    candidates.push({ uuid, top: rect.top, bottom: rect.bottom });
  });
  pending = pickScrollAnchor(candidates, window.innerHeight);
}

/** 提交后调用：把锚点卡滚回原位置；找不到（被筛掉）就放弃。 */
export function restoreScrollAnchor() {
  const anchor = pending;
  pending = null;
  if (!anchor || typeof document === "undefined") {
    return;
  }
  const el = document.querySelector<HTMLElement>(
    `[${SCROLL_ANCHOR_ATTR}="${CSS.escape(anchor.uuid)}"]`,
  );
  if (!el) {
    return;
  }
  const delta = scrollAnchorDelta(anchor, el.getBoundingClientRect().top);
  if (delta !== 0) {
    window.scrollBy({ top: delta, behavior: "instant" as ScrollBehavior });
  }
}
