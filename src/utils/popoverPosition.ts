/**
 * 小弹窗定位（今日流量弹窗、可用率角标弹窗、通用 NodePopover 共用）：
 * 优先弹在触发元素下方，空间不足翻到上方；左右按视口边缘收敛。
 * 三处原来各写了一份同样的翻转 + 收敛算术，抽到这里以便改一处即三处一致。
 * 注意：top 的翻转判断用 `below + height > bottomLimit`；left 两种写法
 * `min(max(p, anchor), max(p, maxLeft))` 与 `max(p, min(anchor, maxLeft))`
 * 在 lo <= hi 时是同一钳制，算术等价。
 */

export interface PopoverAnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
}

export function computePopoverPosition({
  rect,
  width,
  height,
  gap = 8,
  viewportPadding = 8,
  viewportWidth,
  viewportHeight,
  align = "center",
  bottomLimit,
}: {
  rect: PopoverAnchorRect;
  width: number;
  height: number;
  gap?: number;
  viewportPadding?: number;
  viewportWidth: number;
  viewportHeight: number;
  /** center：触发元素水平居中；right：右对齐到触发元素右缘。 */
  align?: "center" | "right";
  /** 下方可用空间的下边界，默认视口底边减 padding；底部有悬浮栏时传栏顶。 */
  bottomLimit?: number;
}): { top: number; left: number } {
  const limit = bottomLimit ?? viewportHeight - viewportPadding;
  const below = rect.bottom + gap;
  const top =
    below + height > limit
      ? Math.max(viewportPadding, rect.top - height - gap)
      : below;
  const anchorX =
    align === "right" ? rect.right - width : rect.left + rect.width / 2 - width / 2;
  const left = Math.min(
    Math.max(viewportPadding, anchorX),
    Math.max(viewportPadding, viewportWidth - width - viewportPadding),
  );
  return { top, left };
}
