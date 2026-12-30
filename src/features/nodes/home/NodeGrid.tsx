import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { formatCnyMoney } from "@/features/billing/cost";
import { HOME_SORT_NATURAL_DIRECTION } from "@/features/nodes/filters/homeSort";
import { useHomeSort } from "@/features/nodes/filters/useHomeSort";
import { useCardStyle } from "@/features/nodes/hooks/useCardStyle";
import { EMPTY_RATES, RateHistory, useRateHistory } from "@/features/nodes/hooks/useDashboard";
import { useHomeNodeOrder } from "@/features/nodes/hooks/useHomeNodeOrder";
import { NodeHealthContext, useNodeHealth } from "@/features/nodes/hooks/useNodeHealth";
import { useViewMode } from "@/features/nodes/hooks/useViewMode";
import { cardStyleViewOf } from "@/features/nodes/hooks/useViewStyleSwitch";
import { countHealth } from "@/features/nodes/model/nodeHealth";
import { HomeHeader } from "@/features/nodes/toolbar/HomeHeader";
import { useHomepagePingOverview } from "@/features/ping/usePingOverview";
import { HomeAlerts } from "@/features/reminders/HomeAlerts";
import { RenewalReminder } from "@/features/reminders/RenewalReminder";
import type { RenewalReminderSource } from "@/features/reminders/renewalModel";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import {
  preloadTodayTrafficStats,
  useTodayTrafficStats,
} from "@/features/traffic/hooks/useTodayTrafficStats";
import { useHourlyClock } from "@/hooks/useClock";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useNodeStoreStatus } from "@/hooks/useNode";
import { runWhenIdle } from "@/utils/idle";
import { COMPACT_TOOLBAR_QUERY, MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { BusiestPopover } from "./BusiestPopover";
import { HomeFilterBar } from "./HomeFilterBar";
import { HomeNodeView } from "./HomeNodeView";
import { HomeOverviewCards } from "./HomeOverviewCards";
import { HomeFilterEmpty, HomeLoading, HomeNoNodes } from "./HomeStates";
import { NodeListLoadError } from "./NodeListLoadError";
import { YesterdayTopNode } from "./YesterdayTopNode";
import { homeGridLayout } from "./homeGridLayout";
import { preloadAllHomeViews } from "./homeViews";
import { useHomeCosts } from "./useHomeCosts";
import { useHomeFiltering } from "./useHomeFiltering";
import { useHomeNodes } from "./useHomeNodes";
import "@/features/nodes/home/styles/dashboard.css";

// 标准 UUID 不含逗号，可安全拼成稳定签名。
const UUID_KEY_SEPARATOR = ",";
const EMPTY_RENEWAL_NODES: RenewalReminderSource[] = [];

/** 成员与顺序都没变时沿用同一个数组，实时数据每 2 秒跳动不会重渲染整片卡片。 */
function useStableUuids(nodes: { uuid: string }[]): string[] {
  const key = nodes.map((node) => node.uuid).join(UUID_KEY_SEPARATOR);
  return React.useMemo(() => (key ? key.split(UUID_KEY_SEPARATOR) : []), [key]);
}

/** 当日上行 + 下行；与详情页、昨日最多轮播共用同一份“summary”查询，不新增请求。 */
function useTodayTrafficByUuid(uuids: string[], now: number) {
  const { data } = useTodayTrafficStats(uuids, now, "summary");
  const rows = data?.rows;
  return React.useMemo(
    () =>
      new Map(
        rows?.map((row) => [row.uuid, row.hasSamples ? row.trafficUp + row.trafficDown : null]),
      ),
    [rows],
  );
}

interface NodeGridProps {
  /** 预取资产页分包；由页面层传入，功能目录不反向依赖路由。 */
  preloadAssets: () => void;
}

/** 首页：顶栏、总览、筛选与节点区的组合。 */
export function NodeGrid({ preloadAssets }: NodeGridProps) {
  const now = useHourlyClock();
  const queryClient = useQueryClient();
  const settings = useThemeSettings();
  const { hydrated, nodeInfoError } = useNodeStoreStatus();
  const { mode } = useViewMode();
  const { styleFor } = useCardStyle();
  const styleView = cardStyleViewOf(mode);
  const cardStyle = styleView ? styleFor(styleView) : "classic";
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY, true);
  const compactToolbar = useMediaQuery(COMPACT_TOOLBAR_QUERY, true);
  const ready = settings.isReady && hydrated;
  // 经典列表和卡片一样显示三网，按卡片的口径取数；清爽、数据列表仍只看单条线路。
  useHomepagePingOverview(mode === "list" && cardStyle === "classic" ? "compact" : mode);
  React.useEffect(() => (hydrated ? runWhenIdle(preloadAllHomeViews) : undefined), [hydrated]);

  const nodes = useHomeNodes(now);
  const { visibleMeta, visibleNodes, trafficUuids, renewalNodes, hiddenUuids } = nodes;
  const hasNodes = visibleMeta.length > 0;

  const sort = useHomeSort();
  const costs = useHomeCosts({
    nodes: visibleMeta,
    now,
    sortByPrice: sort.field === "price",
    preloadAssets,
  });
  const verdicts = useNodeHealth(trafficUuids);
  const health = React.useMemo(
    () => new Map([...verdicts].map(([uuid, { state }]) => [uuid, state])),
    [verdicts],
  );
  const healthCounts = React.useMemo(() => countHealth(health), [health]);
  const filtering = useHomeFiltering(nodes, health, ready);
  // 费用不公开时不能通过相对顺序推断价格；存量的价格排序偏好回退到默认权重顺序。
  const hidePriceSort = !costs.costsVisible && sort.field === "price";
  // 离线永远沉底（写死，见 homeSort）；实时网速走防抖（键平滑 + 滞回 + 5s 重排）。
  const orderedNodes = useHomeNodeOrder({
    nodes: filtering.filteredNodes,
    field: hidePriceSort ? "default" : sort.field,
    direction: hidePriceSort ? HOME_SORT_NATURAL_DIRECTION.default : sort.direction,
    nameByUuid: nodes.nameByUuid,
    priceByUuid: costs.priceByUuid,
    todayTrafficByUuid: useTodayTrafficByUuid(trafficUuids, now),
  });
  const orderedUuids = useStableUuids(orderedNodes);
  // 当前实际露出来的已隐藏节点数；分组/地区筛选后为 0 时不提示。
  const shownHiddenCount = orderedUuids.filter((uuid) => hiddenUuids.has(uuid)).length;

  const showOverview = settings.isReady && settings.showHomeOverview;
  const history = useRateHistory(trafficUuids, hydrated);
  const samples = history.data?.samples ?? EMPTY_RATES;
  const warmTrafficPage = React.useCallback(() => {
    void preloadTodayTrafficStats(queryClient, trafficUuids, Date.now());
  }, [queryClient, trafficUuids]);

  if (!ready) {
    return nodeInfoError ? (
      <NodeListLoadError />
    ) : (
      <HomeLoading layout={homeGridLayout(mode, cardStyle)} />
    );
  }

  return (
    <>
      <HomeHeader
        assets={costs.showAssets}
        warm={warmTrafficPage}
        alerts={
          <HomeAlerts
            nodes={nodes.alertNodes}
            renewalNodes={costs.costsVisible ? renewalNodes : EMPTY_RENEWAL_NODES}
          />
        }
      >
        <HomeMenuItems
          showAssets={costs.showAssets}
          remainingCny={costs.remainingCny}
          renewalNodes={renewalNodes}
          topNodeSources={hasNodes ? nodes.topNodeSources : null}
        />
      </HomeHeader>
      {showOverview && hasNodes && (
        <HomeOverviewCards
          overview={nodes.overview}
          health={healthCounts}
          history={history}
          regionCount={filtering.availableRegions.length}
          status={filtering.status}
          onSelectStatus={filtering.selectStatus}
          compact={compactToolbar}
        />
      )}
      {visibleNodes.length === 0 ? (
        <NoNodes failed={nodeInfoError} />
      ) : (
        <>
          <HomeFilterBar
            filtering={filtering}
            sort={sort}
            resultCount={orderedNodes.length}
            showPriceSort={costs.costsVisible}
            offlineCount={healthCounts.offline}
            overviewVisible={showOverview}
            compact={compactToolbar}
            isMobile={isMobile}
          />
          {shownHiddenCount > 0 && (
            <div className="home-hidden-notice" role="status">
              正在显示 {shownHiddenCount} 台已隐藏节点（已淡化标示），可在右上角“更多操作”里重新隐藏
            </div>
          )}
          <NodeHealthContext.Provider value={verdicts}>
            <RateHistory.Provider value={samples}>
              <HomeNodeView
                uuids={orderedUuids}
                mode={mode}
                cardStyle={cardStyle}
                showCosts={costs.costsVisible}
                showTodayTraffic={settings.showTodayTrafficPopover}
                hiddenUuids={hiddenUuids}
                empty={
                  <HomeFilterEmpty
                    searchText={filtering.searchText}
                    onClearSearch={filtering.clearSearch}
                    onClearAll={filtering.clearAll}
                  />
                }
              />
            </RateHistory.Provider>
          </NodeHealthContext.Provider>
        </>
      )}
    </>
  );
}

interface HomeMenuItemsProps {
  showAssets: boolean;
  remainingCny: number | null;
  renewalNodes: RenewalReminderSource[];
  /** 没有节点时传 null，流量排行类条目不出现。 */
  topNodeSources: React.ComponentProps<typeof YesterdayTopNode>["nodes"] | null;
}

/** “更多操作”菜单里随数据变化的条目。 */
function HomeMenuItems(props: HomeMenuItemsProps) {
  const { showAssets, remainingCny, renewalNodes, topNodeSources } = props;
  return (
    <>
      {showAssets && (
        <div className="hd-menu-line">
          资产概览 {remainingCny == null ? "—" : formatCnyMoney(remainingCny)}
          <RenewalReminder nodes={renewalNodes} />
        </div>
      )}
      {topNodeSources && (
        <>
          <div className="hd-menu-line">
            实时最忙 <BusiestPopover />
          </div>
          <YesterdayTopNode nodes={topNodeSources} />
        </>
      )}
    </>
  );
}

function NoNodes({ failed }: { failed: boolean }) {
  return failed ? <NodeListLoadError /> : <HomeNoNodes />;
}
