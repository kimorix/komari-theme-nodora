import * as React from "react";
import { SlidersHorizontal } from "lucide-react";
import type { HomeSortControlState } from "@/features/nodes/filters/useHomeSort";
import type { HomeFiltering } from "@/features/nodes/home/useHomeFiltering";
import type { ViewStyleSwitch } from "@/features/nodes/hooks/useViewStyleSwitch";
import { runWhenIdle } from "@/utils/idle";
import { FilterSheet } from "./controlPanels";

interface CompactFilterButtonProps {
  filtering: HomeFiltering;
  sort: HomeSortControlState;
  showPrice: boolean;
  showRegions: boolean;
  ctl: ViewStyleSwitch;
}

/** 窄屏工具行末尾的“筛选与布局”按钮。 */
export function CompactFilterButton({
  filtering,
  sort,
  showPrice,
  showRegions,
  ctl,
}: CompactFilterButtonProps) {
  const ref = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  React.useEffect(() => runWhenIdle(FilterSheet.preload), []);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="tb-icon"
        aria-label="筛选与布局"
        title="筛选与布局"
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
        />
      </React.Suspense>
    </>
  );
}
