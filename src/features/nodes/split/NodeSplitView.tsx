import {
  memo,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
} from "react";
import "@/features/nodes/split/styles/node-split.css";
import "@/features/nodes/split/styles/node-split-rows.css";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { useNodeCardModel } from "@/features/nodes/hooks/useNodeCardModel";
import { useAllNodeMeta } from "@/hooks/useNode";
import { useOfflineDisplay } from "@/features/nodes/hooks/useOfflineDisplay";
import { useUptimeSummary } from "@/features/nodes/hooks/useUptimeSummary";
import { useInViewOnce } from "@/hooks/useInViewOnce";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { Flag } from "@/components/ui/Flag";
import { resolveLastSeenAt } from "@/features/nodes/model/offlineStatus";
import { formatUptimePercent } from "@/features/nodes/model/uptime";
import { inkVar, uptimeInkTone, usageInkTone } from "@/features/nodes/model/metricTone";
import { formatCompactBytes } from "@/utils/format";
import {
  isTypingTarget,
  resolveSplitSelection,
  splitKeyAction,
  splitMoveTarget,
  splitNeighbor,
  SPLIT_SELECTED_PARAM,
} from "./splitView";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import type { CardStyle } from "@/features/nodes/model/cardStyle";
import { NodeSummary } from "./NodeSummary";
import { SplitRowCleanBody, SplitRowDataBody } from "@/features/nodes/home/homeViews";
import { formatPercentValue } from "@/features/nodes/cards/nodeCardShared";

// 手机端从列表推入摘要页时打的历史标记（照 IpProfileSheet 的 PUSHED_FLAG 做法）：
// 带标记说明这一条是界面压进去的，“‹ 列表”用 history.back() 撤掉，返回手势与按钮走同一条路。
const SPLIT_PUSHED_FLAG = "splitDetailPushed";

export interface NodeSplitViewProps {
  uuids: string[];
  device: "desktop" | "mobile";
  cardStyle: CardStyle;
  showCosts: boolean;
  showTodayTraffic: boolean;
  hiddenUuids: ReadonlySet<string>;
}

/**
 * 主从分栏：
 * - 桌面：左边 400px 粘性列表（listbox，↑↓ / J K / Home End 切换，Enter 进摘要），右边选中节点摘要；
 * - 手机：列表 → 点一行推入摘要页（压历史，返回手势回列表并恢复滚动），底部大号上一台 / 下一台。
 * 选中写 `?sel=<uuid>`（replace），和筛选联动：被筛掉就选结果第一台。
 */
export function NodeSplitView({ uuids, device, cardStyle, showCosts, showTodayTraffic, hiddenUuids }: NodeSplitViewProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const sel = searchParams.get(SPLIT_SELECTED_PARAM);
  const { selected, rewrite } = resolveSplitSelection(uuids, sel, device);
  const listboxId = useId();
  const summaryRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const listScrollRef = useRef(0);
  const allMeta = useAllNodeMeta();
  const nameOf = useCallback(
    (uuid: string | null) => (uuid ? (allMeta.find((meta) => meta.uuid === uuid)?.name?.trim() || uuid) : ""),
    [allMeta],
  );

  const writeSel = useCallback(
    (next: string | null) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (next) {
            params.set(SPLIT_SELECTED_PARAM, next);
          }
          else {
            params.delete(SPLIT_SELECTED_PARAM);
          }
          return params;
        },
        { replace: true, preventScrollReset: true, state: location.state },
      );
    },
    [location.state, setSearchParams],
  );

  // 选中被筛掉：落到结果第一台并改写 URL（replace，不多出历史）。
  useEffect(() => {
    if (rewrite !== undefined) {
      writeSel(rewrite);
    }
  }, [rewrite, writeSel]);

  const index = selected ? uuids.indexOf(selected) : -1;
  const prev = splitNeighbor(uuids, selected, -1);
  const next = splitNeighbor(uuids, selected, 1);

  // 桌面：选中行滚进列表可见区（只在列表内部滚，不带动整页）。
  useEffect(() => {
    if (device !== "desktop" || !selected) {
      return;
    }
    const row = listRef.current?.querySelector<HTMLElement>(`[data-split-uuid="${CSS.escape(selected)}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }, [device, selected]);

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const action = splitKeyAction(event.key, { ctrl: event.ctrlKey, meta: event.metaKey, alt: event.altKey });
    if (!action || action.kind === "search") {
      return;
    }
    event.preventDefault();
    if (action.kind === "enter") {
      summaryRef.current?.focus();
      return;
    }
    const target = splitMoveTarget(uuids, selected, action.to);
    if (target) {
      writeSel(target);
    }
  };

  // 桌面：焦点不在输入框、也不在列表本身时，J / K 仍可直接切换（列表自己的按键由 onListKeyDown 处理）。
  useEffect(() => {
    if (device !== "desktop") {
      return undefined;
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) {
        return;
      }
      if (listRef.current?.contains(event.target as Node)) {
        return;
      }
      if (event.key !== "j" && event.key !== "k" && event.key !== "J" && event.key !== "K") {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if ((event.target as HTMLElement | null)?.closest?.("[role='dialog']")) {
        return;
      }
      const target = splitNeighbor(uuids, selected, event.key.toLowerCase() === "j" ? 1 : -1);
      if (target) {
        event.preventDefault();
        writeSel(target);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [device, selected, uuids, writeSel]);

  // ---- 手机：列表 ⇄ 推入摘要页 ----
  const pushed = Boolean((location.state as Record<string, unknown> | null)?.[SPLIT_PUSHED_FLAG]);
  const openOnMobile = (uuid: string) => {
    listScrollRef.current = window.scrollY;
    const params = new URLSearchParams(searchParams);
    params.set(SPLIT_SELECTED_PARAM, uuid);
    navigate({ search: `?${params.toString()}` }, { state: { [SPLIT_PUSHED_FLAG]: true }, preventScrollReset: true });
  };
  const backToList = () => {
    if (pushed) {
      navigate(-1);
      return;
    }
    // 深链接直接进来的（没有压过历史）：删掉 sel 回到列表即可。
    writeSel(null);
  };
  const mobileDetail = device === "mobile" && selected != null;
  const wasDetailRef = useRef(false);
  const mobileDetailRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (device !== "mobile") {
      return;
    }
    // 推入摘要页：把摘要顶到视口顶部（粘性条贴顶），像进入了新的一页。
    if (mobileDetail && !wasDetailRef.current) {
      const top = mobileDetailRef.current?.getBoundingClientRect().top;
      if (top != null) {
        window.scrollBy({ top, behavior: "instant" as ScrollBehavior });
      }
    }
    if (!mobileDetail && wasDetailRef.current) {
      window.scrollTo({ top: listScrollRef.current, behavior: "instant" as ScrollBehavior });
    }
    wasDetailRef.current = mobileDetail;
  }, [device, mobileDetail]);

  if (device === "mobile") {
    if (mobileDetail && selected) {
      return (
        <section ref={mobileDetailRef} className="node-split-m-detail" aria-label="节点摘要" data-card-style={cardStyle}>
          <div className="node-split-m-bar">
            <button type="button" className="node-split-m-back" onClick={backToList}>
              <ChevronLeft size={18} strokeWidth={2.4} aria-hidden />
              列表
            </button>
            <span className="node-split-pos tabular" aria-live="polite">
              {index + 1} / {uuids.length}
            </span>
            <span className="node-split-m-bar-nav">
              <button type="button" className="node-split-icon-btn" aria-label="上一台" disabled={!prev} onClick={() => prev && writeSel(prev)}>
                <ChevronLeft size={18} aria-hidden />
              </button>
              <button type="button" className="node-split-icon-btn" aria-label="下一台" disabled={!next} onClick={() => next && writeSel(next)}>
                <ChevronRight size={18} aria-hidden />
              </button>
            </span>
          </div>
          <div {...{ [SCROLL_ANCHOR_ATTR]: selected }}>
            <NodeSummary uuid={selected} style={cardStyle} showCosts={showCosts} showTodayTraffic={showTodayTraffic} />
          </div>
          <div className="node-split-m-nav">
            <SplitNavButton uuid={prev} name={nameOf(prev)} direction="prev" onPick={writeSel} />
            <SplitNavButton uuid={next} name={nameOf(next)} direction="next" onPick={writeSel} />
          </div>
          <Link to={`/instance/${encodeURIComponent(selected)}`} className="node-split-full-link">
            完整详情（图表、历史、IP 画像）→
          </Link>
        </section>
      );
    }
    return (
      <div className="node-split-m-list" data-card-style={cardStyle} role="list" aria-label="节点列表">
        {uuids.map((uuid) => (
          <div role="listitem" key={uuid} {...{ [SCROLL_ANCHOR_ATTR]: uuid }}>
            <SplitRow
              uuid={uuid}
              selected={false}
              dimmed={hiddenUuids.has(uuid)}
              mobile
              cardStyle={cardStyle}
              onPick={openOnMobile}
            />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="node-split" data-card-style={cardStyle}>
      <div className="node-split-list-wrap">
        <div className="node-split-list-head">
          <span>节点</span>
          {/* 表头列与该风格行的网格同宽（数据风格多一列内存、速率只列下行）。 */}
          <span className="node-split-list-cols" aria-hidden>
            <span>CPU</span>
            {cardStyle === "data" && <span>内存</span>}
            <span>{cardStyle === "data" ? "下行 B/s" : cardStyle === "clean" ? "速率 B/s" : "速率"}</span>
            <span>24h</span>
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
              mobile={false}
              cardStyle={cardStyle}
              onPick={writeSel}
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
            <div className="node-split-bar">
              <span className="node-split-pos tabular">
                {index + 1} / {uuids.length}
              </span>
              <span className="node-split-bar-keys" aria-hidden>
                <kbd>J</kbd>
                <kbd>K</kbd> 切换
              </span>
              <span className="node-split-bar-spacer" />
              <button type="button" className="node-split-btn" disabled={!prev} onClick={() => prev && writeSel(prev)}>
                <ChevronLeft size={14} aria-hidden />
                上一台
              </button>
              <button type="button" className="node-split-btn" disabled={!next} onClick={() => next && writeSel(next)}>
                下一台
                <ChevronRight size={14} aria-hidden />
              </button>
              <Link to={`/instance/${encodeURIComponent(selected)}`} className="node-split-link">
                完整详情 →
              </Link>
            </div>
            <NodeSummary uuid={selected} style={cardStyle} showCosts={showCosts} showTodayTraffic={showTodayTraffic} />
          </>
        )}
      </section>
    </div>
  );
}

/** 手机摘要页底部的大号上一台 / 下一台：带节点名，48px 高。 */
function SplitNavButton({
  uuid,
  name,
  direction,
  onPick,
}: {
  uuid: string | null;
  name: string;
  direction: "prev" | "next";
  onPick: (uuid: string) => void;
}) {
  const label = direction === "prev" ? "上一台" : "下一台";
  return (
    <button
      type="button"
      className={clsx("node-split-m-navbtn", direction === "next" && "is-next")}
      disabled={!uuid}
      onClick={() => uuid && onPick(uuid)}
      aria-label={uuid ? `${label}：${name}` : `没有${label}`}
    >
      <span className="node-split-m-navbtn-cap">
        {direction === "prev" && <ChevronLeft size={13} aria-hidden />}
        {label}
        {direction === "next" && <ChevronRight size={13} aria-hidden />}
      </span>
      <span className="node-split-m-navbtn-name">{uuid ? name : "已经到头了"}</span>
    </button>
  );
}

/**
 * 列表一行：状态点 · 旗 · 名称 / 地区 | CPU 短条 + 数字 | ↑↓ 速率 | 24h 可用率。
 * 离线行把 CPU 与速率合成“离线 3h11m”（--ink-crit），名称与旗灰化。行是“选择”，不是链接：
 * 节点详情入口统一在右侧摘要的节点名和“完整详情 →”（DESIGN.md §4.4）。
 */
const SplitRow = memo(function SplitRow({
  id,
  uuid,
  selected,
  dimmed,
  mobile,
  cardStyle,
  onPick,
}: {
  id?: string;
  uuid: string;
  selected: boolean;
  dimmed: boolean;
  mobile: boolean;
  cardStyle: CardStyle;
  onPick: (uuid: string) => void;
}) {
  const model = useNodeCardModel(uuid);
  const themeSettings = useThemeSettings();
  const showUptime = themeSettings.isReady && themeSettings.showUptimeBadge;
  const [rowRef, inView] = useInViewOnce<HTMLDivElement>(showUptime);
  const nodeOffline = model.node?.online === false;
  const offline = useOfflineDisplay(nodeOffline, model.node?.updatedAt);
  const uptime = useUptimeSummary(
    uuid,
    showUptime && inView,
    nodeOffline ? resolveLastSeenAt(model.node?.updatedAt) : null,
  );
  const node = model.node;
  const name = node?.name ?? uuid;
  const cpuTone = node && !nodeOffline ? usageInkTone(node.cpuPct) : null;
  const uptimeText = uptime ? formatUptimePercent(uptime.uptimePct) : "—";

  // 清爽 / 数据行换成各自的格子（styled/SplitRowBody）；经典保持现版。此前三种风格
  // 共用这一套格子，只靠列表底色区分，切换风格几乎看不出变化。
  const StyledBody = cardStyle === "data" ? SplitRowDataBody : cardStyle === "clean" ? SplitRowCleanBody : null;
  const body = node && StyledBody ? (
    <Suspense fallback={<span className="node-split-row-loading" aria-busy />}>
      <StyledBody
        node={node}
        subtitle={model.subtitle || node.os || ""}
        offline={nodeOffline}
        offlineBadge={offline?.compactBadge ?? null}
        lastSeenLabel={offline?.lastSeenLabel ?? null}
        uptimePct={uptime ? uptime.uptimePct : null}
        mobile={mobile}
      />
    </Suspense>
  ) : node ? (
    <>
      <span className={clsx("node-split-dot", nodeOffline && "is-off")} aria-hidden />
      <span className="node-split-row-id">
        <span className="node-split-row-name">
          <Flag region={node.region} size={14} decorative />
          <span className="node-split-row-title" title={name}>{name}</span>
        </span>
        <span className="node-split-row-sub">
          {nodeOffline ? (
            <span className="node-split-off">{offline?.compactBadge ?? "离线"}</span>
          ) : mobile ? (
            <>
              CPU <b className="tabular" style={cpuTone ? { color: inkVar(cpuTone) } : undefined}>{formatPercentValue(node.cpuPct)}%</b>
              <span className="node-split-sep">·</span>
              <ArrowUp size={11} aria-hidden className="node-split-up" />
              <b className="tabular">{formatCompactBytes(node.netUp)}/s</b>
              <ArrowDown size={11} aria-hidden className="node-split-dn" />
              <b className="tabular">{formatCompactBytes(node.netDown)}/s</b>
            </>
          ) : (
            <span className="node-split-region">{model.subtitle || node.os || ""}</span>
          )}
        </span>
      </span>
      {!mobile && !nodeOffline && (
        <>
          <span className="node-split-cpu">
            <span className="node-split-minibar" aria-hidden>
              <i style={{ width: `${Math.max(2, Math.min(100, node.cpuPct))}%` }} />
            </span>
            <b className="tabular" style={cpuTone ? { color: inkVar(cpuTone) } : undefined}>
              {formatPercentValue(node.cpuPct)}
              <small>%</small>
            </b>
          </span>
          <span className="node-split-rate tabular">
            <span>
              <ArrowUp size={10} aria-hidden className="node-split-up" />
              {formatCompactBytes(node.netUp)}
            </span>
            <span>
              <ArrowDown size={10} aria-hidden className="node-split-dn" />
              {formatCompactBytes(node.netDown)}
            </span>
          </span>
        </>
      )}
      {!mobile && nodeOffline && <span className="node-split-offcell">{offline?.lastSeenLabel ? `最后 ${offline.lastSeenLabel}` : ""}</span>}
      <span
        className="node-split-uptime tabular"
        style={uptime ? { color: inkVar(uptimeInkTone(uptime.uptimePct)) } : undefined}
        title="24 小时可用率"
      >
        {uptimeText}
      </span>
      {mobile && <ChevronRight size={16} className="node-split-chev" aria-hidden />}
    </>
  ) : (
    <span className="node-split-row-loading" aria-busy />
  );

  if (mobile) {
    return (
      <div ref={rowRef}>
        <button
          type="button"
          className={clsx("node-split-row is-mobile", cardStyle !== "classic" && `nsr-${cardStyle}`, nodeOffline && "is-offline", dimmed && "is-dimmed")}
          onClick={() => onPick(uuid)}
          aria-label={`${name}${nodeOffline ? "，离线" : ""}，24h 可用率 ${uptimeText}，打开摘要`}
        >
          {body}
        </button>
      </div>
    );
  }
  return (
    <div
      ref={rowRef}
      id={id}
      role="option"
      aria-selected={selected}
      data-split-uuid={uuid}
      className={clsx("node-split-row", cardStyle !== "classic" && `nsr-${cardStyle}`, selected && "is-selected", nodeOffline && "is-offline", dimmed && "is-dimmed")}
      onClick={() => onPick(uuid)}
    >
      {body}
    </div>
  );
});
