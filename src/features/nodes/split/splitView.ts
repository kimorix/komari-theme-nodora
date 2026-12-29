// 主从分栏（split）视图的纯逻辑：选中项解析、上一台/下一台、键盘映射。组件只负责渲染。
import type { CardStyle } from "@/features/nodes/model/cardStyle";

/** 两种布局：桌面主从并排，手机列表推入摘要。 */
export type SplitDevice = "desktop" | "mobile";

export interface SplitLayoutProps {
  uuids: string[];
  cardStyle: CardStyle;
  showCosts: boolean;
  showTodayTraffic: boolean;
  /** 前台隐藏、仅登录用户可见的节点，列表行灰化。 */
  hiddenUuids: ReadonlySet<string>;
}

/** 选中写在 URL `?sel=<uuid>`（replace）；`node` 已被首页 IP 画像占用。 */
export const SPLIT_SELECTED_PARAM = "sel";

export interface SplitSelection {
  /** 实际高亮 / 右侧展示的节点；列表为空时为 null。 */
  selected: string | null;
  /** 需要把 URL 改写成的值（undefined = 不用动；null = 删掉参数）。 */
  rewrite: string | null | undefined;
}

/**
 * 解析选中项：
 * - 选中的节点还在结果里 → 保持；
 * - 被筛掉 / 无效 → 选结果第一台并改写 URL（结果为空则删参数）；
 * - 桌面缺省 → 默认第一台，但不写 URL（干净的首页链接不带 sel）；
 * - 手机缺省 → 停在列表态（selected = null）。
 */
export function resolveSplitSelection(
  uuids: readonly string[],
  sel: string | null,
  device: SplitDevice,
): SplitSelection {
  if (sel && uuids.includes(sel)) {
    return { selected: sel, rewrite: undefined };
  }
  if (sel) {
    const first = uuids[0] ?? null;
    return { selected: first, rewrite: first };
  }
  return { selected: device === "desktop" ? (uuids[0] ?? null) : null, rewrite: undefined };
}

/** 上一台 / 下一台：只在当前结果里走，到头停住（不循环，与列表的视觉顺序一致）。 */
export function splitNeighbor(uuids: readonly string[], current: string | null, delta: -1 | 1): string | null {
  if (uuids.length === 0) {
    return null;
  }
  const index = current == null ? -1 : uuids.indexOf(current);
  if (index === -1) {
    return uuids[0] ?? null;
  }
  const next = Math.min(uuids.length - 1, Math.max(0, index + delta));
  return next === index ? null : (uuids[next] ?? null);
}

export type SplitKeyAction =
  | { kind: "move"; to: "prev" | "next" | "first" | "last" }
  | { kind: "enter" }
  | { kind: "search" }
  | null;

/** 列表键位：↑↓ / J K / Home End 切换，Enter 进摘要，/ 聚焦搜索。带修饰键的不处理。 */
export function splitKeyAction(key: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean } = {}): SplitKeyAction {
  if (mods.ctrl || mods.meta || mods.alt) {
    return null;
  }
  switch (key) {
    case "ArrowUp":
    case "k":
    case "K":
      return { kind: "move", to: "prev" };
    case "ArrowDown":
    case "j":
    case "J":
      return { kind: "move", to: "next" };
    case "Home":
      return { kind: "move", to: "first" };
    case "End":
      return { kind: "move", to: "last" };
    case "Enter":
      return { kind: "enter" };
    case "/":
      return { kind: "search" };
    default:
      return null;
  }
}

export function splitMoveTarget(
  uuids: readonly string[],
  current: string | null,
  to: "prev" | "next" | "first" | "last",
): string | null {
  if (uuids.length === 0) {
    return null;
  }
  if (to === "first") {
    return uuids[0] ?? null;
  }
  if (to === "last") {
    return uuids[uuids.length - 1] ?? null;
  }
  return splitNeighbor(uuids, current, to === "prev" ? -1 : 1);
}

/** 焦点在输入框 / 可编辑区域时不响应列表快捷键。 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") {
    return false;
  }
  const el = target as HTMLElement;
  return Boolean(el.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']"));
}
