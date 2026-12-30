import * as React from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { GroupTabs, RegionSelect, RegionTabs } from "@/features/nodes/filters/HomeFilterTabs";
import { HomeSearch } from "@/features/nodes/filters/HomeSearch";
import type { HomeStatusFilter } from "@/features/nodes/filters/homeFilters";
import { HomeSortControl } from "@/features/nodes/filters/HomeSortControl";
import { OfflineFilterPill } from "@/features/nodes/filters/OfflineFilterPill";
import { regionLabel } from "@/features/nodes/filters/regionLabel";
import { useHomeFilterOrder } from "@/features/nodes/filters/useHomeFilterOrder";
import type { useHomeSort } from "@/features/nodes/filters/useHomeSort";
import { useViewStyleSwitch } from "@/features/nodes/hooks/useViewStyleSwitch";
import { HOME_ALL_REGION } from "@/features/nodes/model/homeNodes";
import { CompactFilterButton } from "@/features/nodes/toolbar/CompactFilterButton";
import { LayoutControls } from "@/features/nodes/toolbar/LayoutControls";
import {
  MobileViewButton,
  MobileViewPanel,
  MobileViewTabs,
  useMobileViewPicker,
} from "@/features/nodes/toolbar/MobileViewSwitch";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import type { HomeFiltering } from "./useHomeFiltering";
import "@/features/nodes/home/styles/home-toolbar.css";

const STATUS_LABELS: Record<Exclude<HomeStatusFilter, "all">, string> = {
  ok: "正常节点",
  alert: "告警节点",
  offline: "离线节点",
};

interface HomeFilterBarProps {
  filtering: HomeFiltering;
  sort: ReturnType<typeof useHomeSort>;
  resultCount: number;
  showPriceSort: boolean;
  /** 全部节点里离线的台数。 */
  offlineCount: number;
  /** 总览里已有离线入口；关掉总览时由工具行补一个“只看离线”。 */
  overviewVisible: boolean;
  /** 搜索、地区、排序放不下时收成图标与抽屉。 */
  compact: boolean;
  isMobile: boolean;
  /** 窄屏的用量排行：中等宽度放在工具行左侧；有分组或在手机上时另起一行。 */
  highlights: ReactNode;
}

/** 首页工具行：分组、搜索、地区、排序、布局，以及当前生效的筛选。 */
export function HomeFilterBar({
  filtering,
  sort,
  resultCount,
  showPriceSort,
  offlineCount,
  overviewVisible,
  compact,
  isMobile,
  highlights,
}: HomeFilterBarProps) {
  const settings = useThemeSettings();
  const ctl = useViewStyleSwitch();
  const picker = useMobileViewPicker(ctl);
  const { canReorder, reorder, status, errorMessage } = useHomeFilterOrder();
  const { groupOptions, regionOptions, availableRegions } = filtering;
  const showGroups = settings.showGroupTabs && groupOptions.length > 0;
  // 手机上排行接在总览下面，不能和工具行同一容器，否则工具行没法单独贴顶。
  const highlightsApart = showGroups || isMobile;
  const reorderable = canReorder && !compact;
  const showRegions = settings.showRegionBar && regionOptions.length > 0;
  const reorderGroups = React.useCallback(
    (visibleOrder: string[]) =>
      reorder({ field: "homeGroupOrder", visibleOrder, availableOrder: groupOptions }),
    [groupOptions, reorder],
  );
  const reorderRegions = React.useCallback(
    (visibleOrder: string[]) =>
      reorder({ field: "homeRegionOrder", visibleOrder, availableOrder: availableRegions }),
    [availableRegions, reorder],
  );

  return (
    <>
      <span className="sr-only" role="status">
        {status}
      </span>
      {errorMessage && (
        <div className="home-filter-order-error" role="alert">
          {errorMessage}
        </div>
      )}
      {highlightsApart && highlights && <div className="tn-line">{highlights}</div>}
      <div className="tb">
        {!highlightsApart && highlights}
        {isMobile && !showGroups && <MobileViewTabs picker={picker} expandable />}
        {showGroups && (
          <GroupTabs
            groups={groupOptions}
            counts={filtering.groupCounts}
            selectedGroup={filtering.selectedGroup}
            onSelectGroup={filtering.setGroup}
            canReorder={reorderable}
            onReorder={reorderGroups}
          />
        )}
        <div className="tb-actions">
          {isMobile && showGroups && <MobileViewButton picker={picker} />}
          <HomeSearch
            value={filtering.query}
            onChange={filtering.setQuery}
            resultCount={resultCount}
            collapsible={compact}
          />
          {!compact && showRegions && (
            <RegionFilter
              filtering={filtering}
              reorderable={reorderable}
              onReorder={reorderRegions}
            />
          )}
          {!compact && <HomeSortControl state={sort} showPrice={showPriceSort} />}
          {!isMobile && <LayoutControls ctl={ctl} withPanel={!compact} />}
          {compact && (
            <CompactFilterButton
              filtering={filtering}
              sort={sort}
              showPrice={showPriceSort}
              showRegions={showRegions}
              ctl={ctl}
              showViews={!isMobile}
            />
          )}
        </div>
        {isMobile && <MobileViewPanel picker={picker} withViews={showGroups} />}
      </div>
      <FilterTokens
        filtering={filtering}
        resultCount={resultCount}
        compact={compact}
        offlineCount={overviewVisible || isMobile ? 0 : offlineCount}
      />
    </>
  );
}

interface RegionFilterProps {
  filtering: HomeFiltering;
  reorderable: boolean;
  onReorder: (visibleOrder: string[]) => void;
}

/** 桌面管理员用可拖动排序的地区面板，其他人用系统选择框。 */
function RegionFilter({ filtering, reorderable, onReorder }: RegionFilterProps) {
  const { regionOptions, selectedRegion, setRegion } = filtering;
  return reorderable ? (
    <RegionTabs
      regions={regionOptions}
      selectedRegion={selectedRegion}
      onSelectRegion={setRegion}
      canReorder
      onReorder={onReorder}
    />
  ) : (
    <RegionSelect regions={regionOptions} selected={selectedRegion} onChange={setRegion} />
  );
}

interface FilterTokensProps {
  filtering: HomeFiltering;
  resultCount: number;
  compact: boolean;
  /** 大于 0 时显示“只看离线”入口。 */
  offlineCount: number;
}

/** 看不见但正在生效的筛选，点一下即清除。宽屏的搜索词与地区在工具行里已经看得到。 */
function FilterTokens({ filtering, resultCount, compact, offlineCount }: FilterTokensProps) {
  const { status, searchText, selectedRegion } = filtering;
  const showOfflinePill = offlineCount > 0 && status === "all";
  const showRegion = compact && selectedRegion !== HOME_ALL_REGION;
  const showSearch = compact && searchText !== "";
  if (status === "all" && !showRegion && !showSearch && !showOfflinePill) {
    return null;
  }
  return (
    <div className="tb-tokens">
      {showOfflinePill && (
        <OfflineFilterPill
          count={offlineCount}
          active={false}
          onToggle={() => filtering.selectStatus("offline")}
        />
      )}
      {status !== "all" && (
        <FilterToken label={`退出只看${STATUS_LABELS[status]}`} onClear={filtering.clearStatus}>
          {STATUS_LABELS[status]}
        </FilterToken>
      )}
      {showRegion && (
        <FilterToken
          label={`清除地区:${regionLabel(selectedRegion)}`}
          onClear={() => filtering.setRegion(HOME_ALL_REGION)}
        >
          {regionLabel(selectedRegion)}
        </FilterToken>
      )}
      {showSearch && (
        <FilterToken label={`清除搜索:${searchText}`} onClear={filtering.clearSearch}>
          {searchText}
        </FilterToken>
      )}
      {!showOfflinePill && <span role="status">{resultCount} 台节点</span>}
    </div>
  );
}

interface FilterTokenProps {
  label: string;
  onClear: () => void;
  children: ReactNode;
}

function FilterToken({ label, onClear, children }: FilterTokenProps) {
  return (
    <button type="button" className="tb-token" aria-label={label} title={label} onClick={onClear}>
      <span>{children}</span>
      <X size={14} strokeWidth={2.2} aria-hidden />
    </button>
  );
}
