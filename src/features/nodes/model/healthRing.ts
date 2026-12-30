import type { NodeHealth } from "./nodeHealth";

export interface RingArc {
  /** 一台一格时是节点 uuid，合并成整段时是状态名。 */
  key: string;
  uuids: readonly string[];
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
export function ringArcs(health: ReadonlyMap<string, NodeHealth>): RingArc[] {
  const total = health.size;
  if (total === 0) {
    return [];
  }
  const pieces = RING_ORDER.flatMap((state) => {
    const uuids = [...health.keys()].filter((uuid) => health.get(uuid) === state);
    if (total <= MAX_SEGMENTS) {
      return uuids.map((uuid) => ({ key: uuid, state, uuids: [uuid] }));
    }
    return uuids.length > 0 ? [{ key: state, state, uuids }] : [];
  });
  const gap = pieces.length > 1 ? Math.min(MAX_GAP, (FULL_CIRCLE / total) * 0.24) : 0;
  let start = 0;
  return pieces.map((piece) => {
    const span = (FULL_CIRCLE * piece.uuids.length) / total;
    const arc = { ...piece, start: start + gap / 2, length: Math.max(0.5, span - gap) };
    start += span;
    return arc;
  });
}

/** 某个角度落在哪一格；落在缝里算离得近的那格。 */
export function arcAt(arcs: readonly RingArc[], angle: number): RingArc | undefined {
  const distance = ({ start, length }: RingArc) => {
    const off = Math.abs(((angle - start - length / 2 + 540) % FULL_CIRCLE) - 180);
    return Math.max(0, off - length / 2);
  };
  return arcs.reduce<RingArc | undefined>(
    (best, arc) => (best && distance(best) <= distance(arc) ? best : arc),
    undefined,
  );
}

/** 没有指定位置时先看有问题的一格。 */
export function firstArcToShow(arcs: readonly RingArc[]): RingArc | undefined {
  return arcs.find((arc) => arc.state === "offline" || arc.state === "alert") ?? arcs[0];
}
