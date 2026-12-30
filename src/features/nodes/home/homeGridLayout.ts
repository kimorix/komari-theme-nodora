import type { CSSProperties } from "react";
import type { CardStyle } from "@/features/nodes/model/cardStyle";
import type { NodeViewMode } from "@/features/settings/themeSettings";

/** 用网格排列的视图；列表与分栏由各自组件布局。 */
export type GridViewMode = Exclude<NodeViewMode, "list" | "split">;

const GRID_LAYOUT: Record<GridViewMode, { className: string; minColumnWidth: number }> = {
  large: { className: "grid gap-4 xl:gap-5", minColumnWidth: 360 },
  compact: { className: "grid gap-3 xl:gap-4", minColumnWidth: 340 },
  mini: { className: "grid gap-3 xl:gap-3.5 node-grid-mini", minColumnWidth: 260 },
};

export function isGridView(mode: NodeViewMode): mode is GridViewMode {
  return mode !== "list" && mode !== "split";
}

export interface HomeGridLayout {
  className: string;
  style?: CSSProperties;
}

/** 卡片网格与加载骨架共用的列定义；经典大卡/小卡的列宽写在样式表里。 */
export function homeGridLayout(mode: NodeViewMode, style: CardStyle): HomeGridLayout {
  if (!isGridView(mode)) {
    return { className: "" };
  }
  const { className, minColumnWidth } = GRID_LAYOUT[mode];
  if (mode === "mini") {
    return {
      className,
      style: { "--mini-card-min-width": `${minColumnWidth}px` } as CSSProperties,
    };
  }
  if (style === "classic") {
    return { className: "node-grid-classic" };
  }
  return {
    className,
    style: {
      gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${minColumnWidth}px), 1fr))`,
    },
  };
}
