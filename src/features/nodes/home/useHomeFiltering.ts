import * as React from "react";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import {
  buildHomeSearchIndex,
  filterHomeNodes,
  type HomeFilterState,
  type HomeSearchSource,
  type HomeStatusFilter,
} from "@/features/nodes/filters/homeFilters";
import { useHomeFilters } from "@/features/nodes/filters/useHomeFilters";
import {
  getHomeGroupLabel,
  getHomeGroupOptions,
  getHomeRegionOptions,
  HOME_ALL_GROUP,
  HOME_ALL_REGION,
  sortHomeGroupOptions,
} from "@/features/nodes/model/homeNodes";
import type { NodeHealth } from "@/features/nodes/model/nodeHealth";
import type { NodeInfo } from "@/types/komari";
import { getDisplayRegionCode } from "@/utils/geo";
import type { HomeNodes } from "./useHomeNodes";

const NO_ORDER: string[] = [];

type HomeFilters = ReturnType<typeof useHomeFilters>;

/** 分组、地区选项：只依赖节点静态 meta，与每 2 秒跳动的实时速率解耦。 */
function useFilterOptions(visibleMeta: NodeInfo[], selectedGroup: string) {
  const { isReady, homeGroupOrder, homeRegionOrder } = useThemeSettings();
  const groupOrder = isReady ? homeGroupOrder : NO_ORDER;
  const regionOrder = isReady ? homeRegionOrder : NO_ORDER;
  const groupCounts = React.useMemo(() => {
    const counts = new Map<string, number>([[HOME_ALL_GROUP, visibleMeta.length]]);
    for (const node of visibleMeta) {
      const label = getHomeGroupLabel(node.group || "");
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return counts;
  }, [visibleMeta]);
  const groupOptions = React.useMemo(
    () => sortHomeGroupOptions(getHomeGroupOptions(visibleMeta), groupOrder),
    [groupOrder, visibleMeta],
  );
  // 地区选项在分组筛选之后统计，让国旗计数反映当前分组内的分布。
  const regionOptions = React.useMemo(() => {
    const inGroup =
      selectedGroup === HOME_ALL_GROUP
        ? visibleMeta
        : visibleMeta.filter(
            (node) => getHomeGroupLabel(String(node.group || "")) === selectedGroup,
          );
    return getHomeRegionOptions(inGroup, regionOrder);
  }, [regionOrder, selectedGroup, visibleMeta]);
  const availableRegions = React.useMemo(
    () => getHomeRegionOptions(visibleMeta).map(({ code }) => code),
    [visibleMeta],
  );
  return { groupCounts, groupOptions, regionOptions, availableRegions };
}

type FilterOptions = ReturnType<typeof useFilterOptions>;

/**
 * 选中的分组/地区已经不存在、或对应筛选栏被配置关闭时回到“全部”，否则会留下看不见的过滤条件。
 * 要等配置与节点就绪：首屏数据为空时会把网址里恢复的筛选误清掉。
 */
function useFilterCorrection(
  { state, setGroup, setRegion }: HomeFilters,
  { groupOptions, regionOptions }: FilterOptions,
  ready: boolean,
) {
  const { showGroupTabs, showRegionBar } = useThemeSettings();
  const groupInvalid =
    state.group !== HOME_ALL_GROUP && (!showGroupTabs || !groupOptions.includes(state.group));
  const regionInvalid =
    state.region !== HOME_ALL_REGION &&
    (!showRegionBar || !regionOptions.some((option) => option.code === state.region));

  // 先纠正分组：分组回到“全部”后地区选项会变，地区留到下一轮再判断。
  React.useEffect(() => {
    if (!ready) {
      return;
    }
    if (groupInvalid) {
      setGroup(HOME_ALL_GROUP);
    } else if (regionInvalid) {
      setRegion(HOME_ALL_REGION);
    }
  }, [groupInvalid, ready, regionInvalid, setGroup, setRegion]);
}

const CLEARED_FILTERS: HomeFilterState = {
  query: "",
  group: HOME_ALL_GROUP,
  region: HOME_ALL_REGION,
  status: "all",
};

/** 首页筛选：分组/地区/搜索词/巡检状态都存在网址参数里，刷新或从详情页返回都能恢复。 */
export function useHomeFiltering(
  { visibleMeta, visibleNodes }: Pick<HomeNodes, "visibleMeta" | "visibleNodes">,
  health: ReadonlyMap<string, NodeHealth>,
  ready: boolean,
) {
  const filters = useHomeFilters();
  const { state, query, setQuery, patch } = filters;
  const options = useFilterOptions(visibleMeta, state.group);
  useFilterCorrection(filters, options, ready);

  const scopedNodes = React.useMemo(
    () =>
      visibleNodes.filter(
        (node) =>
          (state.group === HOME_ALL_GROUP || getHomeGroupLabel(node.group) === state.group) &&
          (state.region === HOME_ALL_REGION ||
            getDisplayRegionCode(node.region) === state.region),
      ),
    [state.group, state.region, visibleNodes],
  );
  // 搜索索引（名称/标签/分组/地区）仅在 meta 变更时构建一次。
  const searchIndex = React.useMemo(() => {
    const sources = new Map<string, HomeSearchSource>(
      visibleMeta.map((node) => [node.uuid, { name: node.name, tags: node.tags }]),
    );
    return buildHomeSearchIndex(visibleMeta, sources);
  }, [visibleMeta]);
  const filteredNodes = React.useMemo(
    () =>
      filterHomeNodes(
        scopedNodes,
        { ...state, group: HOME_ALL_GROUP, region: HOME_ALL_REGION },
        searchIndex,
        health,
      ),
    [health, scopedNodes, searchIndex, state],
  );

  const clearSearch = React.useCallback(() => setQuery(""), [setQuery]);
  const clearAll = React.useCallback(() => patch(CLEARED_FILTERS), [patch]);
  // 总览里的计数是全部节点的：点状态时清掉其它条件，保证看到的台数对得上；再点一次取消。
  const selectStatus = React.useCallback(
    (status: HomeStatusFilter) =>
      patch(status === state.status ? { status: "all" } : { ...CLEARED_FILTERS, status }),
    [patch, state.status],
  );
  const clearStatus = React.useCallback(() => patch({ status: "all" }), [patch]);

  return {
    ...options,
    filteredNodes,
    selectedGroup: state.group,
    selectedRegion: state.region,
    status: state.status,
    query,
    searchText: query.trim(),
    setQuery,
    setGroup: filters.setGroup,
    setRegion: filters.setRegion,
    clearSearch,
    clearAll,
    selectStatus,
    clearStatus,
  };
}

export type HomeFiltering = ReturnType<typeof useHomeFiltering>;
