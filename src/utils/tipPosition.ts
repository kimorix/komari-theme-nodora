/**
 * 点按提示框的水平位置（相对锚点左缘的偏移，px）。
 * 默认与锚点左缘对齐；放不下时先往左挪到贴住右边界，再不行就贴住左边界（比边界还宽时以左缘为准，
 * 让开头的字可读）。
 */
export function clampTipOffset({
  anchorLeft,
  width,
  boundaryLeft,
  boundaryRight,
}: {
  anchorLeft: number;
  width: number;
  boundaryLeft: number;
  boundaryRight: number;
}): number {
  let left = anchorLeft;
  if (left + width > boundaryRight) {
    left = boundaryRight - width;
  }
  if (left < boundaryLeft) {
    left = boundaryLeft;
  }
  return left - anchorLeft;
}
