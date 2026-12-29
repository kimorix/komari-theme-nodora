import { preloadable } from "@/utils/preloadable";
import type { CardStyle } from "@/features/nodes/model/cardStyle";
import type { NodeViewMode } from "@/features/settings/themeSettings";

// 首页只需要当前视图 × 风格的那一份组件与样式，其余拆成分包。
// 经典大卡与经典小卡（桌面和手机默认）留在主包：首次访问要是再等一轮分包，就慢在这一步。
export const MiniNodeCard = preloadable(() =>
  import("@/features/nodes/cards/MiniNodeCard").then((m) => m.MiniNodeCard),
);
export const NodeListView = preloadable(() =>
  import("@/features/nodes/list/NodeListView").then((m) => m.NodeListView),
);
export const NodeSplitView = preloadable(() =>
  import("@/features/nodes/split/NodeSplitView").then((m) => m.NodeSplitView),
);
export const LargeCardClean = preloadable(() =>
  import("@/features/nodes/cards/LargeCardClean").then((m) => m.LargeCardClean),
);
export const LargeCardData = preloadable(() =>
  import("@/features/nodes/cards/LargeCardData").then((m) => m.LargeCardData),
);
export const CompactCardClean = preloadable(() =>
  import("@/features/nodes/cards/CompactCardClean").then((m) => m.CompactCardClean),
);
export const CompactCardData = preloadable(() =>
  import("@/features/nodes/cards/CompactCardData").then((m) => m.CompactCardData),
);
export const MiniCardClean = preloadable(() =>
  import("@/features/nodes/cards/MiniCardClean").then((m) => m.MiniCardClean),
);
export const MiniCardData = preloadable(() =>
  import("@/features/nodes/cards/MiniCardData").then((m) => m.MiniCardData),
);
export const ListViewClean = preloadable(() =>
  import("@/features/nodes/list/ListViewClean").then((m) => m.ListViewClean),
);
export const ListViewData = preloadable(() =>
  import("@/features/nodes/list/ListViewData").then((m) => m.ListViewData),
);
export const SplitSummaryClean = preloadable(() =>
  import("@/features/nodes/split/SplitSummaryClean").then((m) => m.SplitSummaryClean),
);
export const SplitSummaryData = preloadable(() =>
  import("@/features/nodes/split/SplitSummaryData").then((m) => m.SplitSummaryData),
);
export const SplitRowCleanBody = preloadable(() =>
  import("@/features/nodes/split/SplitRowBody").then((m) => m.SplitRowCleanBody),
);
export const SplitRowDataBody = preloadable(() =>
  import("@/features/nodes/split/SplitRowBody").then((m) => m.SplitRowDataBody),
);

type Preloader = { preload: () => void };

const VIEW_PARTS: Record<NodeViewMode, Record<CardStyle, readonly Preloader[]>> = {
  large: { classic: [], clean: [LargeCardClean], data: [LargeCardData] },
  compact: { classic: [], clean: [CompactCardClean], data: [CompactCardData] },
  mini: { classic: [MiniNodeCard], clean: [MiniCardClean], data: [MiniCardData] },
  list: { classic: [NodeListView], clean: [ListViewClean], data: [ListViewData] },
  split: {
    classic: [NodeSplitView],
    clean: [NodeSplitView, SplitSummaryClean, SplitRowCleanBody],
    data: [NodeSplitView, SplitSummaryData, SplitRowDataBody],
  },
};

/** 预取当前视图 × 风格的分包，让它和首屏接口请求并行下载。 */
export function preloadHomeView(mode: NodeViewMode, style: CardStyle): void {
  for (const part of VIEW_PARTS[mode][style]) {
    part.preload();
  }
}

/** 首屏稳定后预热其余视图与风格，切换时不用再等网络。 */
export function preloadAllHomeViews(): void {
  for (const styles of Object.values(VIEW_PARTS)) {
    for (const part of Object.values(styles).flat()) {
      part.preload();
    }
  }
}
