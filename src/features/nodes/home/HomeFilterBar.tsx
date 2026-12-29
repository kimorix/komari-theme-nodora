import * as React from "react";
import { Search, X } from "lucide-react";
import { GroupTabs, RegionSelect, RegionTabs } from "@/features/nodes/filters/HomeFilterTabs";
import { HomeSearch } from "@/features/nodes/filters/HomeSearch";
import { OfflineFilterPill } from "@/features/nodes/filters/OfflineFilterPill";
import { HomeSortControl } from "@/features/nodes/filters/HomeSortControl";
import { useHomeFilterOrder } from "@/features/nodes/filters/useHomeFilterOrder";
import type { useHomeSort } from "@/features/nodes/filters/useHomeSort";
import { LayoutControls } from "@/features/nodes/toolbar/HomeControls";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import type { HomeFiltering } from "./useHomeFiltering";

interface HomeFilterBarProps {
  filtering: HomeFiltering;
  sort: ReturnType<typeof useHomeSort>;
  resultCount: number;
  showPriceSort: boolean;
  /** 总览里已有离线入口时，筛选行只在正处于“只看离线”时才显示胶囊。 */
  overviewVisible: boolean;
  isMobile: boolean;
}

/** 首页工具行：分组、搜索、只看离线、地区、排序、布局。 */
export function HomeFilterBar({
  filtering,
  sort,
  resultCount,
  showPriceSort,
  overviewVisible,
  isMobile,
}: HomeFilterBarProps) {
  const settings = useThemeSettings();
  const { canReorder, reorder, status, errorMessage } = useHomeFilterOrder();
  const { groupOptions, regionOptions, availableRegions, offlineOnly, offlineCount } = filtering;
  const reorderable = canReorder && !isMobile;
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
  const showOfflinePill = !isMobile && (offlineOnly || (offlineCount > 0 && !overviewVisible));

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
      <div className="lp-tools">
        {settings.showGroupTabs && groupOptions.length > 0 && (
          <GroupTabs
            groups={groupOptions}
            counts={filtering.groupCounts}
            selectedGroup={filtering.selectedGroup}
            onSelectGroup={filtering.setGroup}
            canReorder={reorderable}
            onReorder={reorderGroups}
          />
        )}
        <div className="lp-actions">
          <HomeSearch
            value={filtering.query}
            onChange={filtering.setQuery}
            resultCount={resultCount}
            collapsible={isMobile}
          />
          {showOfflinePill && (
            <OfflineFilterPill
              count={offlineCount}
              active={offlineOnly}
              onToggle={filtering.toggleOfflineOnly}
            />
          )}
          {settings.showRegionBar && regionOptions.length > 0 && (
            <RegionFilter
              filtering={filtering}
              reorderable={reorderable}
              onReorder={reorderRegions}
            />
          )}
          <HomeSortControl state={sort} showPrice={showPriceSort} />
          <LayoutControls />
        </div>
        {/* 搜索中也保留筛选标签，避免失焦时插入新行，导致首次点击的节点移出触点。 */}
        {isMobile && (filtering.searchText || offlineOnly) && (
          <MobileFilterTokens filtering={filtering} />
        )}
      </div>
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

/**
 * 手机上正在生效的搜索 / 只看离线，点一下即清除。
 * 手机端不显示“N 台节点”计数和“只看离线”入口，但从总览进来的只看离线要能一键退出。
 */
function MobileFilterTokens({ filtering }: { filtering: HomeFiltering }) {
  const { searchText, offlineOnly, clearSearch, toggleOfflineOnly } = filtering;
  return (
    <div className="home-filters-meta">
      <div className="home-filters-meta-info">
        {searchText && (
          <button
            type="button"
            className="home-search-token"
            onClick={clearSearch}
            aria-label={`清除搜索:${searchText}`}
            title="清除搜索"
          >
            <Search size={12} strokeWidth={2.4} aria-hidden />
            <span className="home-search-token-text">{searchText}</span>
            <X size={12} strokeWidth={2.4} aria-hidden />
          </button>
        )}
        {offlineOnly && (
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
      </div>
    </div>
  );
}
