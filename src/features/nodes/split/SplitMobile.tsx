import * as React from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAllNodeMeta } from "@/hooks/useNode";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { NodeSummary } from "./NodeSummary";
import { SplitRow } from "./SplitRow";
import { SPLIT_SELECTED_PARAM, type SplitLayoutProps } from "./splitView";
import { useSplitSelection, type SplitSelectionState } from "./useSplitSelection";

// 手机端从列表推入摘要页时打的历史标记（照 IpProfileSheet 的 PUSHED_FLAG 做法）：
// 带标记说明这一条是界面压进去的，“‹ 列表”用 history.back() 撤掉，返回手势与按钮走同一条路。
const SPLIT_PUSHED_FLAG = "splitDetailPushed";

/** 列表 ⇄ 摘要页的推入与返回，附带各自的滚动位置。 */
function usePushedDetail(selection: SplitSelectionState) {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const detailRef = React.useRef<HTMLElement | null>(null);
  const listScrollRef = React.useRef(0);
  const wasDetailRef = React.useRef(false);
  const isDetail = selection.selected != null;

  React.useLayoutEffect(() => {
    // 推入摘要页：把摘要顶到视口顶部（粘性条贴顶），像进入了新的一页。
    if (isDetail && !wasDetailRef.current) {
      const top = detailRef.current?.getBoundingClientRect().top;
      if (top != null) {
        window.scrollBy({ top, behavior: "instant" });
      }
    }
    if (!isDetail && wasDetailRef.current) {
      window.scrollTo({ top: listScrollRef.current, behavior: "instant" });
    }
    wasDetailRef.current = isDetail;
  }, [isDetail]);

  const open = (uuid: string) => {
    listScrollRef.current = window.scrollY;
    const params = new URLSearchParams(searchParams);
    params.set(SPLIT_SELECTED_PARAM, uuid);
    navigate(
      { search: `?${params.toString()}` },
      { state: { [SPLIT_PUSHED_FLAG]: true }, preventScrollReset: true },
    );
  };
  const back = () => {
    if ((location.state as Record<string, unknown> | null)?.[SPLIT_PUSHED_FLAG]) {
      navigate(-1);
      return;
    }
    // 深链接直接进来的（没有压过历史）：删掉 sel 回到列表即可。
    selection.select(null);
  };
  return { detailRef, open, back };
}

export function SplitMobile({
  uuids,
  cardStyle,
  showCosts,
  showTodayTraffic,
  hiddenUuids,
}: SplitLayoutProps) {
  const selection = useSplitSelection(uuids, "mobile");
  const { detailRef, open, back } = usePushedDetail(selection);
  const { selected, index, prev, next, select } = selection;

  if (!selected) {
    return (
      <div
        className="node-split-m-list"
        data-card-style={cardStyle}
        role="list"
        aria-label="节点列表"
      >
        {uuids.map((uuid) => (
          <div role="listitem" key={uuid} {...{ [SCROLL_ANCHOR_ATTR]: uuid }}>
            <SplitRow
              uuid={uuid}
              selected={false}
              dimmed={hiddenUuids.has(uuid)}
              mobile
              cardStyle={cardStyle}
              onPick={open}
            />
          </div>
        ))}
      </div>
    );
  }

  return (
    <section
      ref={detailRef}
      className="node-split-m-detail"
      aria-label="节点摘要"
      data-card-style={cardStyle}
    >
      <div className="node-split-m-bar">
        <button type="button" className="node-split-m-back" onClick={back}>
          <ChevronLeft size={18} strokeWidth={2.4} aria-hidden />
          列表
        </button>
        <span className="node-split-pos tabular" aria-live="polite">
          {index + 1} / {uuids.length}
        </span>
        <span className="node-split-m-bar-nav">
          <button
            type="button"
            className="node-split-icon-btn"
            aria-label="上一台"
            disabled={!prev}
            onClick={() => select(prev)}
          >
            <ChevronLeft size={18} aria-hidden />
          </button>
          <button
            type="button"
            className="node-split-icon-btn"
            aria-label="下一台"
            disabled={!next}
            onClick={() => select(next)}
          >
            <ChevronRight size={18} aria-hidden />
          </button>
        </span>
      </div>
      <div {...{ [SCROLL_ANCHOR_ATTR]: selected }}>
        <NodeSummary
          uuid={selected}
          style={cardStyle}
          showCosts={showCosts}
          showTodayTraffic={showTodayTraffic}
        />
      </div>
      <div className="node-split-m-nav">
        <SplitNavButton uuid={prev} direction="prev" onPick={select} />
        <SplitNavButton uuid={next} direction="next" onPick={select} />
      </div>
      <Link to={`/instance/${encodeURIComponent(selected)}`} className="node-split-full-link">
        完整详情（图表、历史、IP 画像）→
      </Link>
    </section>
  );
}

interface SplitNavButtonProps {
  uuid: string | null;
  direction: "prev" | "next";
  onPick: (uuid: string | null) => void;
}

/** 手机摘要页底部的大号上一台 / 下一台：带节点名，48px 高。 */
function SplitNavButton({ uuid, direction, onPick }: SplitNavButtonProps) {
  const name = useAllNodeMeta().find((meta) => meta.uuid === uuid)?.name?.trim() || uuid;
  const isPrev = direction === "prev";
  const label = isPrev ? "上一台" : "下一台";
  return (
    <button
      type="button"
      className={clsx("node-split-m-navbtn", !isPrev && "is-next")}
      disabled={!uuid}
      onClick={() => onPick(uuid)}
      aria-label={uuid ? `${label}：${name}` : `没有${label}`}
    >
      <span className="node-split-m-navbtn-cap">
        {isPrev && <ChevronLeft size={13} aria-hidden />}
        {label}
        {!isPrev && <ChevronRight size={13} aria-hidden />}
      </span>
      <span className="node-split-m-navbtn-name">{uuid ? name : "已经到头了"}</span>
    </button>
  );
}
