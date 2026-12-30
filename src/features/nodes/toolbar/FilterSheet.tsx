import * as React from "react";
import type { ReactNode, RefObject } from "react";
import { Flag } from "@/components/ui/Flag";
import { SortIcon } from "@/features/nodes/filters/HomeSortControl";
import {
  HOME_SORT_FIELDS,
  HOME_SORT_FIELD_LABELS,
  type HomeSortField,
} from "@/features/nodes/filters/homeSort";
import { regionLabel } from "@/features/nodes/filters/regionLabel";
import type { HomeSortControlState } from "@/features/nodes/filters/useHomeSort";
import type { ViewStyleSwitch } from "@/features/nodes/hooks/useViewStyleSwitch";
import { HOME_ALL_REGION, type HomeRegionOption } from "@/features/nodes/model/homeNodes";
import { BottomSheet } from "./BottomSheet";
import { ViewStylePanel } from "./ViewStylePanel";

export interface FilterSheetProps {
  open: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
  /** 没有地区或站长关掉地区筛选时为空。 */
  regions: readonly HomeRegionOption[];
  selectedRegion: string;
  onSelectRegion: (region: string) => void;
  sort: HomeSortControlState;
  showPrice: boolean;
  ctl: ViewStyleSwitch;
  title: string;
  /** 手机的视图切换在工具行里，这里只留卡片风格。 */
  showViews: boolean;
}

/** 窄屏的筛选抽屉：地区、排序与卡片风格放在一处；中等宽度还包含视图。 */
export function FilterSheet({
  open,
  onClose,
  triggerRef,
  regions,
  selectedRegion,
  onSelectRegion,
  sort,
  showPrice,
  ctl,
  title,
  showViews,
}: FilterSheetProps) {
  // 抽屉占着一条历史记录，关闭时会退回打开前的网址；地区写在网址里，所以等关上后再提交。
  const [draft, setDraft] = React.useState<string | null>(null);
  const region = draft ?? selectedRegion;
  const close = React.useCallback(() => {
    onClose();
    if (draft != null && draft !== selectedRegion) {
      onSelectRegion(draft);
    }
    setDraft(null);
  }, [draft, onClose, onSelectRegion, selectedRegion]);
  const pickSort = (field: HomeSortField) =>
    field === sort.field ? sort.toggleDirection() : sort.setField(field);

  return (
    <BottomSheet open={open} onClose={close} title={title} triggerRef={triggerRef}>
      {regions.length > 0 && (
        <SheetSection title="地区">
          <Choice active={region === HOME_ALL_REGION} onClick={() => setDraft(HOME_ALL_REGION)}>
            全部地区
          </Choice>
          {regions.map(({ code, count }) => (
            <Choice key={code} active={region === code} onClick={() => setDraft(code)}>
              <Flag region={code} size={16} decorative />
              {regionLabel(code)}
              <small>{count}</small>
            </Choice>
          ))}
        </SheetSection>
      )}
      <SheetSection title="排序方式">
        {HOME_SORT_FIELDS.filter((field) => showPrice || field !== "price").map((field) => {
          const active = field === sort.field;
          return (
            <Choice key={field} active={active} onClick={() => pickSort(field)}>
              {HOME_SORT_FIELD_LABELS[field]}
              {active && <SortIcon direction={sort.direction} />}
              {active && <span className="sr-only">{sort.direction === "asc" ? "升序" : "降序"}</span>}
            </Choice>
          );
        })}
      </SheetSection>
      {(showViews || ctl.cardStyle.allowVisitor) && (
        <ViewStylePanel ctl={ctl} variant="sheet" showViews={showViews} />
      )}
    </BottomSheet>
  );
}

function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  const id = React.useId();
  return (
    <section className="fs-section">
      <h3 id={id}>{title}</h3>
      <div className="fs-choices" role="group" aria-labelledby={id}>
        {children}
      </div>
    </section>
  );
}

interface ChoiceProps {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}

function Choice({ active, onClick, children }: ChoiceProps) {
  return (
    <button type="button" className="fs-choice" aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  );
}
