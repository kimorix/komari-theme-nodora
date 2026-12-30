import { Grid3x3, LayoutGrid, List, PanelLeft, Rows3 } from "lucide-react";
import type { NodeViewMode } from "@/features/settings/themeSettings";

export const VIEW_ICONS: Record<NodeViewMode, typeof LayoutGrid> = {
  large: LayoutGrid,
  compact: Rows3,
  mini: Grid3x3,
  list: List,
  split: PanelLeft,
};
