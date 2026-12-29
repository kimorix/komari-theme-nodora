import * as React from "react";
import type { ComponentType, ReactNode, RefObject } from "react";
import { clsx } from "clsx";
import { CompactNodeCard } from "@/features/nodes/cards/CompactNodeCard";
import { HomeCardsSkeleton } from "@/features/nodes/cards/HomeCardsSkeleton";
import type { CardStyle } from "@/features/nodes/model/cardStyle";
import type { NodeViewMode } from "@/features/settings/themeSettings";
import { prefersReducedMotion } from "@/utils/mediaQuery";
import { restoreScrollAnchor, SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { homeGridLayout, isGridView, type GridViewMode } from "./homeGridLayout";
import {
  CompactCardClean,
  CompactCardData,
  LargeCardClean,
  LargeCardData,
  ListViewClean,
  ListViewData,
  MiniCardClean,
  MiniCardData,
  MiniNodeCard,
  NodeListView,
  NodeSplitView,
} from "./homeViews";

interface NodeCardProps {
  uuid: string;
  showTodayTraffic: boolean;
  showCosts: boolean;
}

interface NodeListProps {
  uuids: string[];
  showCosts: boolean;
  hiddenUuids: ReadonlySet<string>;
}

function ClassicLargeCard(props: NodeCardProps) {
  return <CompactNodeCard large {...props} />;
}

/**
 * 视图 × 风格 → 组件。风格只换组件，网格列宽与数据不变（DESIGN.md §5）；
 * 没实现的组合由 CARD_STYLE_AVAILABILITY 挡在解析阶段，这里不会拿到。
 */
const CARD_COMPONENTS: Record<GridViewMode, Record<CardStyle, ComponentType<NodeCardProps>>> = {
  large: { classic: ClassicLargeCard, clean: LargeCardClean, data: LargeCardData },
  compact: { classic: CompactNodeCard, clean: CompactCardClean, data: CompactCardData },
  mini: { classic: MiniNodeCard, clean: MiniCardClean, data: MiniCardData },
};

const LIST_COMPONENTS: Record<CardStyle, ComponentType<NodeListProps>> = {
  classic: NodeListView,
  clean: ListViewClean,
  data: ListViewData,
};

interface HomeNodeViewProps {
  uuids: string[];
  mode: NodeViewMode;
  cardStyle: CardStyle;
  isMobile: boolean;
  showCosts: boolean;
  showTodayTraffic: boolean;
  hiddenUuids: ReadonlySet<string>;
  /** 没有节点命中筛选时的提示。 */
  empty: ReactNode;
}

/** 节点区：按视图与风格渲染；切换时恢复滚动位置并短暂淡入。 */
export function HomeNodeView({ empty, ...props }: HomeNodeViewProps) {
  const { uuids, mode, cardStyle } = props;
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const viewKey = `${mode}:${cardStyle}`;
  const lastViewKeyRef = React.useRef(viewKey);
  return (
    <div ref={hostRef} className="node-view-host" data-view={mode} data-card-style={cardStyle}>
      {uuids.length === 0 ? (
        empty
      ) : (
        <React.Suspense
          fallback={
            <HomeCardsSkeleton {...homeGridLayout(mode, cardStyle)} count={uuids.length} />
          }
        >
          <ViewCommitEffect viewKey={viewKey} lastViewKeyRef={lastViewKeyRef} hostRef={hostRef} />
          <NodeView {...props} />
        </React.Suspense>
      )}
    </div>
  );
}

function NodeView({
  uuids,
  mode,
  cardStyle,
  isMobile,
  showCosts,
  showTodayTraffic,
  hiddenUuids,
}: Omit<HomeNodeViewProps, "empty">) {
  if (isGridView(mode)) {
    return (
      <NodeCardGrid
        uuids={uuids}
        mode={mode}
        cardStyle={cardStyle}
        showCosts={showCosts}
        showTodayTraffic={showTodayTraffic}
        hiddenUuids={hiddenUuids}
      />
    );
  }
  if (mode === "split") {
    return (
      <NodeSplitView
        uuids={uuids}
        device={isMobile ? "mobile" : "desktop"}
        cardStyle={cardStyle}
        showCosts={showCosts}
        showTodayTraffic={showTodayTraffic}
        hiddenUuids={hiddenUuids}
      />
    );
  }
  const List = LIST_COMPONENTS[cardStyle];
  return <List uuids={uuids} showCosts={showCosts} hiddenUuids={hiddenUuids} />;
}

interface NodeCardGridProps extends NodeListProps {
  mode: GridViewMode;
  cardStyle: CardStyle;
  showTodayTraffic: boolean;
}

/** 只随节点集合与顺序变化；卡片内部各自订阅实时数据。 */
const NodeCardGrid = React.memo(function NodeCardGrid({
  uuids,
  mode,
  cardStyle,
  showCosts,
  showTodayTraffic,
  hiddenUuids,
}: NodeCardGridProps) {
  const Card = CARD_COMPONENTS[mode][cardStyle];
  return (
    <div {...homeGridLayout(mode, cardStyle)}>
      {uuids.map((uuid) => (
        <div
          key={uuid}
          {...{ [SCROLL_ANCHOR_ATTR]: uuid }}
          className={clsx("min-w-0", hiddenUuids.has(uuid) && "node-grid-hidden-wrap")}
        >
          <Card uuid={uuid} showTodayTraffic={showTodayTraffic} showCosts={showCosts} />
        </div>
      ))}
    </div>
  );
});

interface ViewCommitEffectProps {
  viewKey: string;
  lastViewKeyRef: RefObject<string>;
  hostRef: RefObject<HTMLDivElement | null>;
}

/**
 * 放在 <Suspense> 内部：懒加载视图真正提交 DOM 后，才把首张可见卡滚回原位置
 * （切换前在手势里记下的锚点），再做 120ms 淡入；减动效下直接替换（DESIGN.md §4.5 / §8）。
 */
function ViewCommitEffect({ viewKey, lastViewKeyRef, hostRef }: ViewCommitEffectProps) {
  React.useLayoutEffect(() => {
    if (lastViewKeyRef.current === viewKey) {
      return;
    }
    lastViewKeyRef.current = viewKey;
    restoreScrollAnchor();
    const host = hostRef.current;
    if (typeof host?.animate === "function" && !prefersReducedMotion()) {
      host.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
    }
  }, [hostRef, lastViewKeyRef, viewKey]);
  return null;
}
