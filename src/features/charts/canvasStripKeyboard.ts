/**
 * 大卡延迟/丢包历史条的键盘导航（与 CompactNodeCard 的 HealthBars 同语义）：
 * 左右方向键逐格移动，Home 到首格、End 到末格；未选中时默认末格（最新一格），
 * 与聚焦时自动选中最新一格的行为一致。其他按键返回 null，调用方不处理。
 * 纯函数，单测覆盖；CanvasStrip 只负责把它接到 canvas 的键盘事件上。
 */
export function moveCanvasStripIndex(
  current: number | null,
  key: string,
  count: number,
): number | null {
  if (count <= 0) {
    return null;
  }
  const last = count - 1;
  const anchor = current ?? last;
  if (key === "ArrowLeft") {
    return Math.max(0, anchor - 1);
  }
  if (key === "ArrowRight") {
    return Math.min(last, anchor + 1);
  }
  if (key === "Home") {
    return 0;
  }
  if (key === "End") {
    return last;
  }
  return null;
}
