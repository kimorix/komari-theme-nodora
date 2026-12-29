import * as React from "react";
import { Globe, ChevronDown } from "lucide-react";

const names =
  typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["zh-CN"], { type: "region" }) : null;

function regionLabel(code: string) {
  if (code === "UN") {
    return "未知";
  }
  if (code === "HK") {
    return "香港";
  }
  if (code === "MO") {
    return "澳门";
  }
  return names?.of(code) || code;
}

import { useDisclosure } from "@/features/nodes/toolbar/HomeControls";
import { Flag } from "@/components/ui/Flag";
import { SortableFilterRow } from "@/components/ui/SortableFilterRow";
import {
  HOME_ALL_GROUP,
  HOME_ALL_REGION,
  type HomeRegionOption,
} from "@/features/nodes/model/homeNodes";

export const GroupTabs = React.memo(function GroupTabs({
  groups,
  counts,
  selectedGroup,
  onSelectGroup,
  canReorder,
  onReorder,
}: {
  groups: string[];
  counts: ReadonlyMap<string, number>;
  selectedGroup: string;
  onSelectGroup: (group: string) => void;
  canReorder: boolean;
  onReorder: (order: string[]) => void;
}) {
  return (
    <SortableFilterRow
      items={groups}
      selected={selectedGroup}
      onSelect={onSelectGroup}
      className="home-group-tabs"
      label="节点分组"
      canReorder={canReorder}
      onReorder={onReorder}
      renderItem={(group) => (
        <>
          {group}
          <b>{counts.get(group)}</b>
        </>
      )}
      leadingContent={
        <button
          type="button"
          aria-pressed={selectedGroup === HOME_ALL_GROUP}
          data-active={selectedGroup === HOME_ALL_GROUP ? "true" : "false"}
          onClick={() => onSelectGroup(HOME_ALL_GROUP)}
        >
          全部<b>{counts.get(HOME_ALL_GROUP)}</b>
        </button>
      }
    />
  );
});

// 地区计数跟随分组筛选；排序保存时由全站地区顺序补齐未显示的地区。
export const RegionTabs = React.memo(function RegionTabs({
  regions,
  selectedRegion,
  onSelectRegion,
  canReorder,
  onReorder,
}: {
  regions: HomeRegionOption[];
  selectedRegion: string;
  onSelectRegion: (region: string) => void;
  canReorder: boolean;
  onReorder: (order: string[]) => void;
}) {
  const menu = useDisclosure();
  const counts = new Map(regions.map(({ code, count }) => [code, count]));
  return (
    <details ref={menu} className="lp-layout lp-region-menu">
      <summary className="lp-tab" aria-label="地区筛选">
        <Globe size={16} />
        {selectedRegion === HOME_ALL_REGION ? "地区" : selectedRegion}
        <ChevronDown size={14} />
      </summary>
      <section className="lp-region-box" aria-label="地区筛选">
        <SortableFilterRow
          items={regions.map(({ code }) => code)}
          selected={selectedRegion}
          onSelect={(code) => {
            onSelectRegion(selectedRegion === code ? HOME_ALL_REGION : code);
            if (menu.current) {
              menu.current.open = false;
              menu.current.querySelector("summary")?.focus();
            }
          }}
          className="lp-areas"
          itemClassName="lp-area"
          label="节点地区"
          canReorder={canReorder}
          onReorder={onReorder}
          renderItem={(code) => (
            <>
              <span className="lp-flag">
                <Flag region={code} size={18} decorative />
              </span>
              <span title={regionLabel(code)}>{regionLabel(code)}</span>
              <b>{counts.get(code)}</b>
            </>
          )}
        />
      </section>
    </details>
  );
});

interface RegionSelectProps {
  regions: HomeRegionOption[];
  selected: string;
  onChange: (region: string) => void;
}

export function RegionSelect({ regions, selected, onChange }: RegionSelectProps) {
  return (
    <label className="lp-tab lp-select">
      <Globe size={16} />
      {selected === HOME_ALL_REGION ? "地区" : selected}
      <ChevronDown size={14} />
      <select aria-label="地区筛选" value={selected} onChange={(event) => onChange(event.target.value)}>
        <option value={HOME_ALL_REGION}>全部地区</option>
        {regions.map(({ code, count }) => (
          <option key={code} value={code}>
            {regionLabel(code)}（{count}）
          </option>
        ))}
      </select>
    </label>
  );
}
