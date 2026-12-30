/** 找到横坐标离指针最近的采样点；xs 按升序排列，没有点时返回 -1。 */
export function nearestPointIndex(xs: readonly number[], target: number): number {
  let best = -1;
  let distance = Infinity;
  xs.forEach((x, index) => {
    const next = Math.abs(x - target);
    if (next < distance) {
      best = index;
      distance = next;
    }
  });
  return best;
}
