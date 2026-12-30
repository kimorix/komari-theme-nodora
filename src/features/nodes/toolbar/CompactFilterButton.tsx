import * as React from "react";
import { SlidersHorizontal } from "lucide-react";
import type { HomeSortControlState } from "@/features/nodes/filters/useHomeSort";
import type { HomeFiltering } from "@/features/nodes/home/useHomeFiltering";
import type { ViewStyleSwitch } from "@/features/nodes/hooks/useViewStyleSwitch";
import { runWhenIdle } from "@/utils/idle";
import { FilterSheet } from "./controlPanels";
import { filterSheetTitle } from "./filterSheetTitle";

interface CompactFilterButtonProps {
  filtering: HomeFiltering;
  sort: HomeSortControlState;
  showPrice: boolean;
  showRegions: boolean;
  ctl: ViewStyleSwitch;
  /** 手机的视图切换在工具行里，抽屉不再重复。 */
  showViews: boolean;
}

/** 窄屏工具行末尾打开筛选抽屉的按钮。 */
export function CompactFilterButton({
  filtering,
  sort,
  showPrice,
  showRegions,
  ctl,
  showViews,
}: CompactFilterButtonProps) {
  const ref = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = React.useState(false);
  const title = filterSheetTitle(showViews, ctl.cardStyle.allowVisitor);
  const close = React.useCallback(() => setOpen(false), []);
  React.useEffect(() => runWhenIdle(FilterSheet.preload), []);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="tb-icon"
        aria-label={title}
        title={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal size={19} aria-hidden />
      </button>
      <React.Suspense fallback={null}>
        <FilterSheet
          open={open}
          onClose={close}
          triggerRef={ref}
          regions={showRegions ? filtering.regionOptions : []}
          selectedRegion={filtering.selectedRegion}
          onSelectRegion={filtering.setRegion}
          sort={sort}
          showPrice={showPrice}
          ctl={ctl}
          title={title}
          showViews={showViews}
        />
      </React.Suspense>
    </>
  );
}
