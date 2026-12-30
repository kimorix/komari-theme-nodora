import type { HealthCounts, NodeHealth } from "./nodeHealth";

export interface RingArc {
  state: NodeHealth;
  /** 起点与长度，单位是度，从 12 点方向顺时针。 */
  start: number;
  length: number;
}

/** 顺时针的先后：正常打头，问题集中在末尾，一眼能看出占了多少。 */
const RING_ORDER: readonly NodeHealth[] = ["ok", "alert", "offline", "pending"];
/** 台数太多时一格一台会糊成一片，改为每种状态一整段。 */
const MAX_SEGMENTS = 48;
const FULL_CIRCLE = 360;
const MAX_GAP = 4;

/** 总览圆环的分段：每台一格，按状态归在一起。 */
export function ringArcs(counts: HealthCounts): RingArc[] {
  const total = RING_ORDER.reduce((sum, state) => sum + counts[state], 0);
  if (total === 0) {
    return [];
  }
  const perNode = total <= MAX_SEGMENTS;
  const pieces = RING_ORDER.filter((state) => counts[state] > 0).flatMap((state) =>
    perNode
      ? Array.from({ length: counts[state] }, () => ({ state, nodes: 1 }))
      : [{ state, nodes: counts[state] }],
  );
  const gap = pieces.length > 1 ? Math.min(MAX_GAP, (FULL_CIRCLE / total) * 0.24) : 0;
  let start = 0;
  return pieces.map(({ state, nodes }) => {
    const span = (FULL_CIRCLE * nodes) / total;
    const arc = { state, start: start + gap / 2, length: Math.max(0.5, span - gap) };
    start += span;
    return arc;
  });
}
