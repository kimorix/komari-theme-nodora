import * as React from "react";
import { NavLink } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import "@/features/nodes/split/styles/node-split.css";
import "@/features/nodes/split/styles/node-split-narrow.css";
import "@/features/nodes/split/styles/node-split-rows.css";
import type { CardStyle } from "@/features/nodes/model/cardStyle";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { NodeSummary } from "./NodeSummary";
import { SplitRow } from "./SplitRow";
import type { SplitLayoutProps } from "./splitView";
import { useSplitKeyboard } from "./useSplitKeyboard";
import { useSplitSelection, type SplitSelectionState } from "./useSplitSelection";

/** 表头列与该风格行的网格同宽（数据风格多一列内存、速率只列下行）。 */
const LIST_COLUMNS: Record<CardStyle, readonly string[]> = {
  classic: ["CPU", "速率", "24h"],
  clean: ["CPU", "速率 B/s", "24h"],
  data: ["CPU", "内存", "下行 B/s", "24h"],
};

/**
 * 主从分栏：左边 400px 粘性列表（listbox，↑↓ / J K / Home End 切换，Enter 进摘要），右边选中节点摘要。
 * 选中写 `?sel=<uuid>`（replace），和筛选联动：被筛掉就选结果第一台。手机不提供这个视图。
 */
export function NodeSplitView({
  uuids,
  cardStyle,
  showCosts,
  showTodayTraffic,
  hiddenUuids,
}: SplitLayoutProps) {
  const listboxId = React.useId();
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const summaryRef = React.useRef<HTMLElement | null>(null);
  const selection = useSplitSelection(uuids);
  const { selected, select } = selection;
  const onListKeyDown = useSplitKeyboard({ uuids, selection, listRef, summaryRef });

  // 选中行滚进列表可见区（只在列表内部滚，不带动整页）。
  React.useEffect(() => {
    if (!selected) {
      return;
    }
    listRef.current
      ?.querySelector<HTMLElement>(`[data-split-uuid="${CSS.escape(selected)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <div className="node-split" data-card-style={cardStyle}>
      <div className="node-split-list-wrap">
        <div className="node-split-list-head">
          <span>节点</span>
          <span className="node-split-list-cols" aria-hidden>
            {LIST_COLUMNS[cardStyle].map((label) => (
              <span key={label}>{label}</span>
            ))}
          </span>
        </div>
        <div
          ref={listRef}
          id={listboxId}
          className="node-split-list"
          role="listbox"
          tabIndex={0}
          aria-label="节点列表，上下键或 J K 切换，回车进入摘要"
          aria-activedescendant={selected ? `${listboxId}-${selected}` : undefined}
          onKeyDown={onListKeyDown}
        >
          {uuids.map((uuid) => (
            <SplitRow
              key={uuid}
              id={`${listboxId}-${uuid}`}
              uuid={uuid}
              selected={uuid === selected}
              dimmed={hiddenUuids.has(uuid)}
              cardStyle={cardStyle}
              onPick={select}
            />
          ))}
        </div>
        <div className="node-split-list-keys" aria-hidden>
          <kbd>↑</kbd>
          <kbd>↓</kbd> 或 <kbd>J</kbd>
          <kbd>K</kbd> 切换 · <kbd>Enter</kbd> 进入摘要 · <kbd>/</kbd> 搜索
        </div>
      </div>
      <section
        ref={summaryRef}
        className="node-split-detail"
        tabIndex={-1}
        aria-label="节点摘要"
        {...(selected ? { [SCROLL_ANCHOR_ATTR]: selected } : {})}
      >
        {selected && (
          <>
            <SummaryBar uuid={selected} total={uuids.length} selection={selection} />
            <NodeSummary
              uuid={selected}
              style={cardStyle}
              showCosts={showCosts}
              showTodayTraffic={showTodayTraffic}
            />
          </>
        )}
      </section>
    </div>
  );
}

interface SummaryBarProps {
  uuid: string;
  total: number;
  selection: SplitSelectionState;
}

function SummaryBar({ uuid, total, selection }: SummaryBarProps) {
  const { index, prev, next, select } = selection;
  return (
    <div className="node-split-bar">
      <span className="node-split-pos tabular">
        {index + 1} / {total}
      </span>
      <span className="node-split-bar-keys" aria-hidden>
        <kbd>J</kbd>
        <kbd>K</kbd> 切换
      </span>
      <span className="node-split-bar-spacer" />
      <button
        type="button"
        className="node-split-btn"
        disabled={!prev}
        onClick={() => select(prev)}
      >
        <ChevronLeft size={14} aria-hidden />
        上一台
      </button>
      <button
        type="button"
        className="node-split-btn"
        disabled={!next}
        onClick={() => select(next)}
      >
        下一台
        <ChevronRight size={14} aria-hidden />
      </button>
      <NavLink viewTransition to={`/instance/${encodeURIComponent(uuid)}`} className="node-split-link">
        完整详情 →
      </NavLink>
    </div>
  );
}
