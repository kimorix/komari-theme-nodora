import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type RefObject,
} from "react";
import { clsx } from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, SearchX, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import {
  useHomeNodeSummaries,
  useNodeOnlineSummaries,
  useNodeStoreStatus,
} from "@/hooks/useNode";
import { useHomepagePingOverview } from "@/features/ping/usePingOverview";
import { useFleetCumulative } from "@/features/traffic/hooks/useFleetCumulative";
import {
  resolveOverviewCumulative,
  resolveNodeCumulative,
} from "@/features/traffic/model/fleetCumulative";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useViewMode } from "@/features/nodes/hooks/useViewMode";
import { useCardStyle } from "@/features/nodes/hooks/useCardStyle";
import { cardStyleViewOf } from "@/features/nodes/hooks/useViewStyleSwitch";
import { restoreScrollAnchor, SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { REDUCED_MOTION_QUERY } from "@/utils/mediaQuery";
import { runWhenIdle } from "@/utils/idle";
import { HOUR_MS } from "@/utils/time";
import { calculateCostSummary } from "@/features/billing/cost";
import { getExchangeRates } from "@/features/billing/exchangeRates";
import { useHiddenNodeUuids, useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { summarizeOverviewNodes } from "@/features/nodes/model/homeOverview";
import {
  getHomeGroupLabel,
  getHomeGroupOptions,
  getHomeRegionOptions,
  HOME_ALL_GROUP,
  HOME_ALL_REGION,
  sortHomeGroupOptions,
} from "@/features/nodes/model/homeNodes";
import { getDisplayRegionCode } from "@/utils/geo";
import { useHomeSort } from "@/features/nodes/filters/useHomeSort";
import { useHomeNodeOrder } from "@/features/nodes/hooks/useHomeNodeOrder";
import { useHomeFilterOrder } from "@/features/nodes/filters/useHomeFilterOrder";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { HOME_SORT_NATURAL_DIRECTION } from "@/features/nodes/filters/homeSort";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { useHourlyClock } from "@/hooks/useClock";
import { getTrafficResetDisplay } from "@/features/traffic/model/trafficReset";
import { resolvePeriodTraffic } from "@/features/traffic/model/trafficBaseline";
import { preloadAssetsPage } from "@/app/assetsPageLoader";
import {
  preloadTodayTrafficStats,
  useTodayTrafficStats,
} from "@/features/traffic/hooks/useTodayTrafficStats";
import { GroupTabs, RegionTabs } from "@/features/nodes/filters/HomeFilterTabs";
import { HomeSearch, OfflineFilterPill } from "@/features/nodes/filters/HomeSearch";
import { useHomeFilters } from "@/features/nodes/filters/useHomeFilters";
import {
  buildHomeSearchIndex,
  countOfflineNodes,
  filterHomeNodes,
  isHomeFilterActive,
  type HomeSearchSource,
} from "@/features/nodes/filters/homeFilters";
import { HomeOverviewCards, type HomeOverview } from "./HomeOverviewCards";
import { NodeListLoadError } from "./NodeListLoadError";
import { type YesterdayTopNodeSource } from "./YesterdayTopNode";
import { HomeHeader, LayoutControls } from "@/features/nodes/toolbar/HomeControls";
import { HomeSortControl } from "@/features/nodes/filters/HomeSortControl";
import { HomeAlerts } from "@/features/reminders/HomeAlerts";
import { YesterdayTopNode } from "./YesterdayTopNode";
import { RenewalReminder } from "@/features/reminders/RenewalReminder";
import { BusiestPopover } from "./BusiestPopover";
import { EMPTY_RATES, RateHistory, useRateHistory } from "@/features/nodes/hooks/useDashboard";
import { formatCnyMoney } from "@/features/billing/cost";
import { RegionSelect } from "@/features/nodes/filters/HomeFilterTabs";
import "@/features/nodes/home/styles/dashboard.css";
import { CompactNodeCard } from "@/features/nodes/cards/CompactNodeCard";
import { HomeCardsSkeleton } from "@/features/nodes/cards/HomeCardsSkeleton";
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
  preloadAllHomeViews,
} from "./homeViews";
import type { HomeAlertNode } from "@/features/reminders/homeAlertsModel";
import { canViewCosts, type NodeViewMode } from "@/features/settings/themeSettings";
import type { RenewalReminderSource } from "@/features/reminders/renewalModel";

/** 放在 <Suspense> 内部：懒加载视图真正提交 DOM 后才恢复滚动锚点并做 120ms 淡入。 */
function ViewCommitEffect({
  viewKey,
  lastViewKeyRef,
  viewHostRef,
}: {
  viewKey: string;
  lastViewKeyRef: RefObject<string>;
  viewHostRef: RefObject<HTMLDivElement | null>;
}) {
  useLayoutEffect(() => {
    if (lastViewKeyRef.current === viewKey) {
      return;
    }
    lastViewKeyRef.current = viewKey;
    restoreScrollAnchor();
    const host = viewHostRef.current;
    if (!host || typeof host.animate !== "function") {
      return;
    }
    if (window.matchMedia?.(REDUCED_MOTION_QUERY).matches) {
      return;
    }
    host.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
  }, [lastViewKeyRef, viewHostRef, viewKey]);
  return null;
}

// 卡片视图网格密度；列表档由独立组件布局。
const GRID_LAYOUT: Record<NodeViewMode, { className: string; minColumnWidth: number }> = {
  large: { className: "grid gap-4 xl:gap-5", minColumnWidth: 360 },
  compact: { className: "grid gap-3 xl:gap-4", minColumnWidth: 340 },
  mini: { className: "grid gap-3 xl:gap-3.5", minColumnWidth: 260 },
  // 占位以满足 Record 穷尽。
  list: { className: "", minColumnWidth: 0 },
  split: { className: "", minColumnWidth: 0 },
};

type MiniGridStyle = CSSProperties & { "--mini-card-min-width": string };

// 标准 UUID 不含逗号，可安全拼成稳定签名。
const UUID_KEY_SEPARATOR = ",";
const EMPTY_RENEWAL_NODES: RenewalReminderSource[] = [];

/**
 * 手机端(≤720px)筛选结果行显示哪些元素。2026-11-05 起按用户要求手机端不显示“N 台节点”计数
 * 和“只看离线”入口(桌面不受影响,离线入口仍在筛选行);想恢复改成 true 即可。
 */
const MOBILE_FILTER_META = {
  showCount: false,
  showOfflinePill: false,
} as const;

export function NodeGrid() {
  const now = useHourlyClock();
  const queryClient = useQueryClient();
  const nodes = useHomeNodeSummaries();
  // vnstat 真累计汇总（同源 /fleet-traffic-total.json，5 分钟一刷），总览的
  // “累计流量”卡改读它；读不到时回退到可见节点的 agent 计数器原始值之和。
  const { data: fleetCumulative } = useFleetCumulative();
  const nodeOnlineSummaries = useNodeOnlineSummaries();
  const { hydrated: storeHydrated, nodeInfoError } = useNodeStoreStatus();
  const { data: me } = useAuth();
  const themeSettings = useThemeSettings();
  const { mode } = useViewMode();
  const cardStyle = useCardStyle();
  const modeStyleView = cardStyleViewOf(mode);
  const activeCardStyle = modeStyleView ? cardStyle.styleFor(modeStyleView) : "classic";
  // 视图或风格一变：先把首张可见卡滚回原位置（切换前在手势里记下的锚点），再给内容一个
  // 120ms 的淡入，减动效下直接替换（DESIGN.md §4.5 / §8）。
  const viewHostRef = useRef<HTMLDivElement | null>(null);
  const viewKey = `${mode}:${activeCardStyle}`;
  const lastViewKeyRef = useRef(viewKey);
  useEffect(() => {
    if (!storeHydrated) {
      return undefined;
    }
    return runWhenIdle(preloadAllHomeViews);
  }, [storeHydrated]);
  const sort = useHomeSort();
  const isMobileViewport = useMediaQuery(MOBILE_VIEWPORT_QUERY, true);
  const {
    canReorder: canReorderFilters,
    reorder: reorderFilters,
    status: orderStatus,
    errorMessage: orderError,
  } = useHomeFilterOrder();
  const filterReorderingEnabled = canReorderFilters && !isMobileViewport;
  const costsVisible =
    themeSettings.isReady && canViewCosts(themeSettings, me?.logged_in === true);
  const { field: configuredSortField, direction: configuredSortDirection } = sort;
  // 费用不公开时不能通过相对顺序推断价格；存量的价格排序偏好回退到默认权重顺序。
  const hidePriceSort = !costsVisible && configuredSortField === "price";
  const sortField = hidePriceSort ? "default" : configuredSortField;
  const sortDirection = hidePriceSort ? HOME_SORT_NATURAL_DIRECTION.default : configuredSortDirection;
  // 分组/地区/搜索词/只看离线都存在 URL 查询参数里(replace),刷新或从详情页返回都能恢复。
  const filters = useHomeFilters();
  const {
    state: filterState,
    query: searchQuery,
    setQuery: setSearchQuery,
    setGroup: setSelectedGroup,
    setRegion: setSelectedRegion,
    setOfflineOnly,
    patch: patchFilters,
  } = filters;
  const selectedGroup = filterState.group;
  const selectedRegion = filterState.region;
  const filtersReady = themeSettings.isReady && storeHydrated;
  useHomepagePingOverview(mode);

  // 摘要不含名称，按完整 meta 得出的可见节点来过滤，首页各类数据（卡片、总览、资产）同一口径。
  const visibleMeta = useVisibleNodes();
  const hiddenUuids = useHiddenNodeUuids();
  const visibleNodes = useMemo(() => {
    const metaByUuid = new Map(visibleMeta.map((meta) => [meta.uuid, meta] as const));
    return nodes
      .filter((node) => metaByUuid.has(node.uuid))
      .map((node) => {
        // 提醒里的流量与卡片配额条同一口径：当期用量，不是累计值。
        // 总览的“累计流量”卡不吃这里（读 vnstat 真累计，见 overview）。
        // 卡片本身不吃这里的流量值（只传 uuid，自己调 useNodeCardModel），不会重复减。
        // 当期 = vnstat 累计 − vnstat 基线：汇总读不到时回退 agent
        // 计数器，与 resolveNodeCumulative 的回退一致。
        const meta = metaByUuid.get(node.uuid);
        const resetDay =
          getTrafficResetDisplay(
            meta?.expired_at,
            now,
            themeSettings.trafficResetDays[node.uuid],
          )?.day ?? null;
        const cumulative = resolveNodeCumulative(
          node.uuid,
          fleetCumulative,
          node.trafficUp,
          node.trafficDown,
        );
        const periodTraffic = resolvePeriodTraffic(
          cumulative.up,
          cumulative.down,
          resetDay,
          themeSettings.trafficBaselines[node.uuid],
          now,
        );
        return { ...node, trafficUp: periodTraffic.up, trafficDown: periodTraffic.down };
      });
  }, [
    fleetCumulative,
    nodes,
    visibleMeta,
    now,
    themeSettings.trafficBaselines,
    themeSettings.trafficResetDays,
  ]);
  const renewalNodes = useMemo<RenewalReminderSource[]>(() => {
    const onlineByUuid = new Map(
      nodeOnlineSummaries.map((node) => [node.uuid, node.online]),
    );
    return visibleMeta.map((node) => ({
      ...node,
      online: onlineByUuid.get(node.uuid) ?? null,
    }));
  }, [nodeOnlineSummaries, visibleMeta]);
  const trafficUuids = useMemo(
    () => visibleMeta.map((node) => node.uuid),
    [visibleMeta],
  );
  const warmTrafficPage = useCallback(() => {
    void preloadTodayTrafficStats(queryClient, trafficUuids, Date.now());
  }, [queryClient, trafficUuids]);
  // 「名称」排序需要展示名(摘要无 name),从 meta 注入。
  const nameByUuid = useMemo(() => {
    const map = new Map<string, string>();
    for (const node of visibleMeta) {
      map.set(node.uuid, node.name?.trim() || node.uuid);
    }
    return map;
  }, [visibleMeta]);
  // “昨日用量最多”只在可见节点里排（与总览同一可见性规则），名称与地区只依赖静态 meta，不随 2 秒实时流量跳动重算。
  const topNodeSources = useMemo<YesterdayTopNodeSource[]>(
    () =>
      visibleMeta.map((meta) => ({
        uuid: meta.uuid,
        name: meta.name || meta.uuid,
        region: String(meta.region || "").trim(),
      })),
    [visibleMeta],
  );
  // 提醒汇总(铃铛):离线与流量取实时摘要,配额与名称取可见 meta;可见性规则同总览。
  const alertNodes = useMemo<HomeAlertNode[]>(() => {
    const metaByUuid = new Map(visibleMeta.map((meta) => [meta.uuid, meta] as const));
    return visibleNodes.map((node) => {
      const meta = metaByUuid.get(node.uuid);
      return {
        uuid: node.uuid,
        name: meta?.name?.trim() || node.uuid,
        online: node.online,
        trafficUp: node.trafficUp,
        trafficDown: node.trafficDown,
        trafficLimit: meta?.traffic_limit ?? 0,
        trafficLimitType: meta?.traffic_limit_type,
      };
    });
  }, [visibleMeta, visibleNodes]);
  const overview = useMemo<HomeOverview>(() => {
    // “累计流量”卡读 vnstat 真累计，不再对各卡当期值求和。
    // fleet.up/down 是全舰队真累计；读不到汇总时回退到可见节点的 agent
    // 计数器原始值之和（nodes 是 useHomeNodeSummaries 的原始值，不是当期值）。
    const cumulative = resolveOverviewCumulative(
      fleetCumulative?.fleet ?? null,
      new Set(visibleNodes.map((node) => node.uuid)),
      nodes,
    );
    return {
      ...summarizeOverviewNodes(visibleNodes),
      trafficUp: cumulative.up,
      trafficDown: cumulative.down,
    };
  }, [fleetCumulative, nodes, visibleNodes]);
  const showHomeOverview = themeSettings.isReady && themeSettings.showHomeOverview;
  const history = useRateHistory(trafficUuids, showHomeOverview && storeHydrated);
  const showTrafficPopover = themeSettings.isReady && themeSettings.showTodayTrafficPopover;
  const hasNodes = visibleMeta.length > 0;
  const showCostDetailButton = costsVisible && hasNodes && themeSettings.showCostSummary;

  useEffect(() => {
    if (!showCostDetailButton) {
      return undefined;
    }
    return runWhenIdle(preloadAssetsPage);
  }, [showCostDetailButton]);

  // 资产入口存在时预热汇率，供概览、价格排序和资产页复用。
  const rateQuery = useQuery({
    queryKey: ["cost-rates", themeSettings.costRateApiUrl],
    queryFn: ({ signal }) => getExchangeRates(themeSettings.costRateApiUrl, { signal }),
    staleTime: HOUR_MS,
    // 「价格」排序也要汇率换算月化价,即便没显示资产卡也得拉一次;但空列表无需拉。
    enabled: costsVisible && (showCostDetailButton || sortField === "price") && hasNodes,
    retry: 1,
  });
  const costSummary = useMemo(
    () =>
      costsVisible && rateQuery.data
        ? calculateCostSummary(
            visibleMeta,
            themeSettings.costIgnoredNodes,
            rateQuery.data.rates,
            themeSettings.costPremiums,
            now,
          )
        : null,
    [costsVisible, now, visibleMeta, themeSettings.costIgnoredNodes, themeSettings.costPremiums, rateQuery.data],
  );
  // 「价格」排序键:月化价格(CNY);免费/忽略/汇率缺失的节点 null,排到默认序之后。
  const priceByUuid = useMemo(() => {
    const map = new Map<string, number | null>();
    if (costSummary) {
      for (const detail of costSummary.details) {
        map.set(detail.uuid, detail.counted ? detail.monthlyCny : null);
      }
    }
    return map;
  }, [costSummary]);
  // 「今日流量」排序键:当日上行+下行;无采样数据为 null,排到默认序之后。
  // 与详情页 v5、昨日最多轮播同一 "summary" 查询(同一查询键,缓存共享,不新增请求)。
  const todayQuery = useTodayTrafficStats(trafficUuids, now, "summary");
  const todayTrafficByUuid = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const row of todayQuery.data?.rows ?? []) {
      map.set(row.uuid, row.hasSamples ? row.trafficUp + row.trafficDown : null);
    }
    return map;
  }, [todayQuery.data?.rows]);
  // 分组选项、地区选项与全文搜索索引只依赖节点静态 meta（名称/标签/分组/地区），
  // 彻底与每 2 秒跳动的实时速率解耦，避免每次速率推送都重建搜索词表与重渲染筛选栏。
  const groupCounts = useMemo(() => {
    const counts = new Map<string,number>([[HOME_ALL_GROUP,visibleMeta.length]]);
    for (const node of visibleMeta) {
      const label = getHomeGroupLabel(node.group || "");
      counts.set(label,(counts.get(label) ?? 0)+1);
    }
    return counts;
  }, [visibleMeta]);
  const groupOptions = useMemo(
    () =>
      sortHomeGroupOptions(
        getHomeGroupOptions(visibleMeta),
        themeSettings.isReady ? themeSettings.homeGroupOrder : [],
      ),
    [visibleMeta, themeSettings.homeGroupOrder, themeSettings.isReady],
  );
  const groupFilteredMeta = useMemo(
    () =>
      selectedGroup === HOME_ALL_GROUP
        ? visibleMeta
        : visibleMeta.filter((node) => getHomeGroupLabel(String(node.group || "")) === selectedGroup),
    [visibleMeta, selectedGroup],
  );
  const groupFilteredNodes = useMemo(
    () =>
      selectedGroup === HOME_ALL_GROUP
        ? visibleNodes
        : visibleNodes.filter((node) => getHomeGroupLabel(node.group) === selectedGroup),
    [visibleNodes, selectedGroup],
  );
  // 地区选项在分组筛选之后统计,让国旗计数反映当前分组内的分布。
  const regionOptions = useMemo(
    () => getHomeRegionOptions(
      groupFilteredMeta,
      themeSettings.isReady ? themeSettings.homeRegionOrder : [],
    ),
    [groupFilteredMeta, themeSettings.homeRegionOrder, themeSettings.isReady],
  );
  const availableRegions = useMemo(
    () => getHomeRegionOptions(visibleMeta).map(({ code }) => code),
    [visibleMeta],
  );
  const reorderGroups = useCallback((visibleOrder: string[]) => {
    reorderFilters({ field: "homeGroupOrder", visibleOrder, availableOrder: groupOptions });
  }, [reorderFilters, groupOptions]);
  const reorderRegions = useCallback((visibleOrder: string[]) => {
    reorderFilters({ field: "homeRegionOrder", visibleOrder, availableOrder: availableRegions });
  }, [reorderFilters, availableRegions]);
  const regionFilteredNodes = useMemo(
    () =>
      selectedRegion === HOME_ALL_REGION
        ? groupFilteredNodes
        : groupFilteredNodes.filter((node) => getDisplayRegionCode(node.region) === selectedRegion),
    [groupFilteredNodes, selectedRegion],
  );
  // 「只看离线」角标统计当前分组+地区范围内的离线数,与地区胶囊的计数口径一致。
  const offlineCount = useMemo(
    () => countOfflineNodes(regionFilteredNodes),
    [regionFilteredNodes],
  );
  // 搜索索引:名称/标签/分组/地区均来自静态 meta;仅在节点列表或 meta 变更时构建一次。
  const searchSources = useMemo(() => {
    const map = new Map<string, HomeSearchSource>();
    for (const node of visibleMeta) {
      map.set(node.uuid, { name: node.name, tags: node.tags });
    }
    return map;
  }, [visibleMeta]);
  const searchIndex = useMemo(
    () => buildHomeSearchIndex(visibleMeta, searchSources),
    [visibleMeta, searchSources],
  );
  const filteredNodes = useMemo(
    () =>
      filterHomeNodes(
        regionFilteredNodes,
        { ...filterState, group: HOME_ALL_GROUP, region: HOME_ALL_REGION },
        searchIndex,
      ),
    [regionFilteredNodes, filterState, searchIndex],
  );
  const filterActive = isHomeFilterActive(filterState);
  const searchActive = searchQuery.trim() !== "";
  const showOfflinePill = offlineCount > 0 || filterState.offlineOnly;
  const clearSearch = useCallback(() => setSearchQuery(""), [setSearchQuery]);
  // 搜索中也保留筛选标签，避免失焦时插入新行，导致首次点击的节点移出触点。
  const mobileMetaVisible =
    searchActive ||
    (!MOBILE_FILTER_META.showOfflinePill && filterState.offlineOnly) ||
    (MOBILE_FILTER_META.showCount && (showOfflinePill || filterActive)) ||
    (MOBILE_FILTER_META.showOfflinePill && showOfflinePill);
  const clearAllFilters = useCallback(
    () => patchFilters({ query: "", group: HOME_ALL_GROUP, region: HOME_ALL_REGION, offlineOnly: false }),
    [patchFilters],
  );
  // 概览卡「N 台离线」:清掉其它条件只看离线,保证点进来一定能看到那几台。
  const showOfflineOnly = useCallback(
    () => patchFilters({ query: "", group: HOME_ALL_GROUP, region: HOME_ALL_REGION, offlineOnly: true }),
    [patchFilters],
  );
  const toggleOfflineOnly = useCallback(
    () => setOfflineOnly(!filterState.offlineOnly),
    [filterState.offlineOnly, setOfflineOnly],
  );
  // 排序在分组筛选之后。离线永远沉底(写死,见 homeSort);实时网速走防抖(键平滑+滞回+5s 重排)。
  const orderedNodes = useHomeNodeOrder({
    nodes: filteredNodes,
    field: sortField,
    direction: sortDirection,
    nameByUuid,
    priceByUuid,
    todayTrafficByUuid,
  });

  // 以下纠正逻辑都要等配置与节点 store 就绪:否则首屏数据为空,会把 URL 里恢复的筛选误清掉。
  useEffect(() => {
    if (!filtersReady) {
      return;
    }
    if (selectedGroup !== HOME_ALL_GROUP && !groupOptions.includes(selectedGroup)) {
      setSelectedGroup(HOME_ALL_GROUP);
    }
  }, [filtersReady, groupOptions, selectedGroup, setSelectedGroup]);

  // 选中的地区在当前分组里不存在了(切换分组/节点变化)就回到全部。
  useEffect(() => {
    if (!filtersReady || selectedGroup !== HOME_ALL_GROUP && !groupOptions.includes(selectedGroup)) {
      return;
    }
    if (
      selectedRegion !== HOME_ALL_REGION &&
      !regionOptions.some((option) => option.code === selectedRegion)
    ) {
      setSelectedRegion(HOME_ALL_REGION);
    }
  }, [filtersReady, groupOptions, regionOptions, selectedGroup, selectedRegion, setSelectedRegion]);

  // 地区栏被配置关闭(热更新)时,清掉可能残留的地区筛选,否则会留下一个不可见的过滤条件。
  useEffect(() => {
    if (!filtersReady) {
      return;
    }
    if (!themeSettings.showRegionBar && selectedRegion !== HOME_ALL_REGION) {
      setSelectedRegion(HOME_ALL_REGION);
    }
  }, [filtersReady, themeSettings.showRegionBar, selectedRegion, setSelectedRegion]);

  useEffect(() => {
    if (!filtersReady) {
      return;
    }
    if (!themeSettings.showGroupTabs && selectedGroup !== HOME_ALL_GROUP) {
      setSelectedGroup(HOME_ALL_GROUP);
    }
  }, [filtersReady, themeSettings.showGroupTabs, selectedGroup, setSelectedGroup]);

  // 卡片列表只随 UUID 集合/顺序变化；卡片内部各自订阅实时数据。
  const uuidsKey = useMemo(
    () => orderedNodes.map((node) => node.uuid).join(UUID_KEY_SEPARATOR),
    [orderedNodes],
  );
  const orderedUuids = useMemo(
    () => (uuidsKey ? uuidsKey.split(UUID_KEY_SEPARATOR) : []),
    [uuidsKey],
  );
  // 列表档由下方 NodeListView、分栏由下方 NodeSplitView 渲染,这里不必构造卡片元素。
  const cards = useMemo(
    () =>
      mode === "list" || mode === "split"
        ? null
        : orderedUuids.map((uuid) => (
            <div
              key={uuid}
              {...{ [SCROLL_ANCHOR_ATTR]: uuid }}
              className={clsx(
                "min-w-0",
                hiddenUuids.has(uuid) && "node-grid-hidden-wrap",
              )}
            >
              {/* 风格只换卡片组件，网格列宽与数据不变（DESIGN.md §5）；没实现的组合由
                  CARD_STYLE_AVAILABILITY 挡在解析阶段，这里不会拿到。 */}
              {mode === "mini" ? (
                activeCardStyle === "data" ? (
                  <MiniCardData uuid={uuid} showTodayTraffic={showTrafficPopover} showCosts={costsVisible} />
                ) : activeCardStyle === "clean" ? (
                  <MiniCardClean uuid={uuid} showTodayTraffic={showTrafficPopover} showCosts={costsVisible} />
                ) : (
                  <MiniNodeCard
                    uuid={uuid}
                    showTodayTraffic={showTrafficPopover}
                    showCosts={costsVisible}
                  />
                )
              ) : mode === "compact" ? (
                activeCardStyle === "clean" ? (
                  <CompactCardClean uuid={uuid} showTodayTraffic={showTrafficPopover} showCosts={costsVisible} />
                ) : activeCardStyle === "data" ? (
                  <CompactCardData uuid={uuid} showTodayTraffic={showTrafficPopover} showCosts={costsVisible} />
                ) : (
                  <CompactNodeCard
                    uuid={uuid}
                    showTodayTraffic={showTrafficPopover}
                    showCosts={costsVisible}
                  />
                )
              ) : activeCardStyle === "data" ? (
                <LargeCardData uuid={uuid} showTodayTraffic={showTrafficPopover} showCosts={costsVisible} />
              ) : activeCardStyle === "clean" ? (
                <LargeCardClean uuid={uuid} showTodayTraffic={showTrafficPopover} showCosts={costsVisible} />
              ) : (
                <CompactNodeCard
                  large
                  uuid={uuid}
                  showTodayTraffic={showTrafficPopover}
                  showCosts={costsVisible}
                />
              )}
            </div>
          )),
    [costsVisible, orderedUuids, mode, activeCardStyle, showTrafficPopover, hiddenUuids],
  );
  // 当前网格/列表里实际露出来的已隐藏节点数,用于提示条;分组/地区筛选后为 0 时不显示。
  const shownHiddenCount = useMemo(
    () => orderedUuids.filter((uuid) => hiddenUuids.has(uuid)).length,
    [orderedUuids, hiddenUuids],
  );
  const showGroupTabs =
    themeSettings.isReady && themeSettings.showGroupTabs && groupOptions.length > 0;
  // 选中后若分组只剩一个地区，仍要保留退出筛选的入口。
  const showRegionBar =
    themeSettings.isReady && themeSettings.showRegionBar && regionOptions.length > 0;
  // 分组标签栏与卡片网格共用列定义，让标签栏左缘对齐首卡。
  const isMini = mode === "mini";
  const isList = mode === "list";
  const isSplit = mode === "split";
  const { className: gridClassName, minColumnWidth } = GRID_LAYOUT[mode];
  const gridWrapClassName = isMini ? `${gridClassName} node-grid-mini` : gridClassName;
  const gridStyle = isList || isSplit || (!isMini && activeCardStyle === "classic")
    ? undefined
    : isMini
      ? ({ "--mini-card-min-width": `${minColumnWidth}px` } as MiniGridStyle)
      : { gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${minColumnWidth}px), 1fr))` };
  const gridElement = (
    <div className={gridWrapClassName} style={gridStyle}>
      {cards}
    </div>
  );
  const splitElement = (
    <NodeSplitView
      uuids={orderedUuids}
      device={isMobileViewport ? "mobile" : "desktop"}
      cardStyle={activeCardStyle}
      showCosts={costsVisible}
      showTodayTraffic={showTrafficPopover}
      hiddenUuids={hiddenUuids}
    />
  );
  if (!themeSettings.isReady || !storeHydrated) {
    // 数据就绪前先占住总览和网格，避免把等待状态误读成零台在线。
    if (!nodeInfoError) {
      return (
        <div aria-busy="true" aria-label="正在加载节点数据">
          <section className="lp-panel lp-loading home-skeleton-card" aria-hidden="true">
            <span className="home-skeleton-line home-skeleton-line-label" />
            <span className="home-skeleton-line home-skeleton-line-value" />
            <span className="home-skeleton-line home-skeleton-line-sub" />
          </section>
          <HomeCardsSkeleton className={gridWrapClassName} style={gridStyle} />
        </div>
      );
    }
    return <NodeListLoadError />;
  }

  const panelRegions = showRegionBar && filterReorderingEnabled;
  const homeHeader = (
    <>
      <HomeHeader assets={showCostDetailButton} warm={warmTrafficPage}>
        {showCostDetailButton && (
          <div className="lp-menu-line">
            资产概览 {costSummary ? formatCnyMoney(costSummary.remainingCny) : "—"}
            <RenewalReminder nodes={renewalNodes} />
          </div>
        )}
        {hasNodes && <div className="lp-menu-line">实时最忙 <BusiestPopover /></div>}
        {hasNodes && <YesterdayTopNode nodes={topNodeSources} />}
      </HomeHeader>
      {showHomeOverview && hasNodes && (
        <HomeOverviewCards
          overview={overview}
          history={history}
          regionCount={availableRegions.length}
          alerts={<HomeAlerts nodes={alertNodes} renewalNodes={costsVisible ? renewalNodes : EMPTY_RENEWAL_NODES} />}
          onShowOffline={showOfflineOnly}
        />
      )}
    </>
  );

  if (visibleNodes.length === 0) {
    return (
      <>
        {homeHeader}
        {nodeInfoError ? (
          <NodeListLoadError />
        ) : (
          <div className="flex h-[40vh] flex-col items-center justify-center gap-2 text-[var(--text-tertiary)]">
            <span className="text-[15px]">尚未连接到任何节点</span>
            <span className="text-[12px]">等待后端推送或前往管理后台添加</span>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {homeHeader}
      <span className="sr-only" role="status">{orderStatus}</span>
      {orderError && (
        <div className="home-filter-order-error" role="alert">{orderError}</div>
      )}
      <div className="lp-tools">
        {showGroupTabs && <GroupTabs groups={groupOptions} counts={groupCounts} selectedGroup={selectedGroup}
          onSelectGroup={setSelectedGroup} canReorder={filterReorderingEnabled} onReorder={reorderGroups}/>}
        <div className="lp-actions">
          <HomeSearch value={searchQuery} onChange={setSearchQuery} resultCount={orderedNodes.length}
            collapsible={isMobileViewport}/>
          {!isMobileViewport && showOfflinePill && (!showHomeOverview || filterState.offlineOnly) &&
            <OfflineFilterPill count={offlineCount} active={filterState.offlineOnly} onToggle={toggleOfflineOnly}/>}
          {panelRegions && <RegionTabs regions={regionOptions} selectedRegion={selectedRegion} onSelectRegion={setSelectedRegion}
              canReorder={filterReorderingEnabled} onReorder={reorderRegions} />}
          {showRegionBar && !panelRegions && <RegionSelect regions={regionOptions} selected={selectedRegion} onChange={setSelectedRegion}/>}
          <HomeSortControl state={sort} showPrice={costsVisible}/>
          <LayoutControls/>
        </div>
        {isMobileViewport && mobileMetaVisible && (
          <div className="home-filters-meta">
            <div className="home-filters-meta-info">
              {searchActive && (
                <button
                  type="button"
                  className="home-search-token"
                  onClick={clearSearch}
                  aria-label={`清除搜索:${searchQuery.trim()}`}
                  title="清除搜索"
                >
                  <Search size={12} strokeWidth={2.4} aria-hidden />
                  <span className="home-search-token-text">{searchQuery.trim()}</span>
                  <X size={12} strokeWidth={2.4} aria-hidden />
                </button>
              )}
              {/* 入口隐藏时，从总览“N 台离线”进来的只看离线仍要能一键退出。 */}
              {!MOBILE_FILTER_META.showOfflinePill && filterState.offlineOnly && (
                <button
                  type="button"
                  className="home-search-token"
                  data-tone="offline"
                  onClick={toggleOfflineOnly}
                  aria-label="退出只看离线"
                  title="显示全部节点"
                >
                  <span className="home-search-token-text">只看离线</span>
                  <X size={12} strokeWidth={2.4} aria-hidden />
                </button>
              )}
              {MOBILE_FILTER_META.showCount && (
                <span className="home-filters-meta-count">
                  {filterActive
                    ? `${orderedNodes.length} / ${visibleNodes.length} 台节点`
                    : `${visibleNodes.length} 台节点`}
                </span>
              )}
            </div>
            {MOBILE_FILTER_META.showOfflinePill && showOfflinePill && (
              <OfflineFilterPill
                count={offlineCount}
                active={filterState.offlineOnly}
                onToggle={toggleOfflineOnly}
              />
            )}
          </div>
        )}
      </div>
      {shownHiddenCount > 0 && (
        <div className="home-hidden-notice" role="status">
          正在显示 {shownHiddenCount} 台已隐藏节点（已淡化标示），可在右上角“更多操作”里重新隐藏
        </div>
      )}
      <RateHistory.Provider value={showHomeOverview && history.data ? history.data.samples : EMPTY_RATES}>
      <div ref={viewHostRef} className="node-view-host" data-view={mode} data-card-style={activeCardStyle}>
      {orderedUuids.length === 0 ? (
        <div className="home-filter-empty" role="status">
          <span className="home-filter-empty-icon" aria-hidden>
            <SearchX size={20} strokeWidth={1.8} />
          </span>
          <p className="home-filter-empty-title">
            {searchActive ? "没有匹配的节点" : "当前筛选下没有节点"}
          </p>
          <p className="home-filter-empty-sub">
            {searchActive
              ? `“${searchQuery.trim()}” 未匹配任何节点名称、标签、地区或分组`
              : "试试切换分组、地区或关闭只看离线"}
          </p>
          <button
            type="button"
            className="home-filter-empty-action"
            onClick={searchActive ? clearSearch : clearAllFilters}
          >
            {searchActive ? "清除搜索" : "清除筛选"}
          </button>
        </div>
      ) : (
        <Suspense
          fallback={
            <HomeCardsSkeleton
              className={gridWrapClassName}
              style={gridStyle}
              count={orderedUuids.length}
            />
          }
        >
          <ViewCommitEffect
            viewKey={viewKey}
            lastViewKeyRef={lastViewKeyRef}
            viewHostRef={viewHostRef}
          />
          {isList ? (
            activeCardStyle === "data" ? (
              <ListViewData uuids={orderedUuids} showCosts={costsVisible} hiddenUuids={hiddenUuids} />
            ) : activeCardStyle === "clean" ? (
              <ListViewClean uuids={orderedUuids} showCosts={costsVisible} hiddenUuids={hiddenUuids} />
            ) : (
              <NodeListView
                uuids={orderedUuids}
                showCosts={costsVisible}
                hiddenUuids={hiddenUuids}
              />
            )
          ) : isSplit ? (
            splitElement
          ) : (
            gridElement
          )}
        </Suspense>
      )}
      </div>
      </RateHistory.Provider>
    </>
  );
}
