/** 网格每行的格子数：256 个地址排成 16×16。 */
export const SEGMENT_COLUMNS = 16;
const SEGMENT_CELLS = 256;

type Move = (active: number, column: number) => number;

const moveUp: Move = (active) => (active >= SEGMENT_COLUMNS ? active - SEGMENT_COLUMNS : active);
const moveDown: Move = (active) =>
  active < SEGMENT_CELLS - SEGMENT_COLUMNS ? active + SEGMENT_COLUMNS : active;

/** 左右键钳制在本行内、上下键不出网格；Home/End 行首行尾；PageUp/PageDown 上下一行。 */
const MOVES: Record<string, Move> = {
  ArrowLeft: (active, column) => (column === 0 ? active : active - 1),
  ArrowRight: (active, column) => (column === SEGMENT_COLUMNS - 1 ? active : active + 1),
  ArrowUp: moveUp,
  ArrowDown: moveDown,
  PageUp: moveUp,
  PageDown: moveDown,
  Home: (active, column) => active - column,
  End: (active, column) => active - column + SEGMENT_COLUMNS - 1,
};

/** 方向键后的新格子；不是导航键时返回 null。 */
export function moveSegmentCell(active: number, key: string): number | null {
  return MOVES[key]?.(active, active % SEGMENT_COLUMNS) ?? null;
}
