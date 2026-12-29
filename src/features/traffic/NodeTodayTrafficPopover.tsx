import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type FocusEvent,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { ArrowDown, ArrowUp, BarChart3, RefreshCw } from "lucide-react";
import {
  useNodeTodayTraffic,
  type NodeTodayTrafficView,
} from "@/features/traffic/hooks/useTodayTrafficStats";
import {
  useNodeYesterdayTraffic,
  type YesterdayTrafficView,
} from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { useFineHover } from "@/hooks/useMediaQuery";
import { TrafficCompareBadge } from "./TrafficCompareBadge";
import { formatBytes, formatByteRateLabel, formatClockTime } from "@/utils/format";
import { computePopoverPosition } from "@/utils/popoverPosition";
import {
  consumeTriggerFocusSuppression,
  INITIAL_NODE_TODAY_TRAFFIC_POPOVER_STATE,
  isNodeTodayTrafficPopoverOpen,
  nodeTodayTrafficPopoverReducer,
} from "./nodeTodayTrafficPopoverState";

const POPOVER_WIDTH = 272;
const POPOVER_GAP = 8;
const VIEWPORT_PADDING = 8;
const HOVER_CLOSE_DELAY_MS = 160;

/**
 * 卡片上的「流量统计」入口：桌面悬浮、触屏点按，都通过 portal 渲染到
 * document.body，避免被卡片的 overflow:hidden 裁剪。今日只在弹层实际打开时查询
 * （useNodeTodayTraffic 的 enabled 传 open，与昨日钩子同一用法），
 * 卡片本身的今日行另有自己的查询、同一查询键共享缓存。
 */
export function NodeTodayTrafficPopover({
  uuid,
  size = 15,
}: {
  uuid: string;
  size?: number;
}) {
  const fineHover = useFineHover();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const focusCheckFrameRef = useRef<number | null>(null);
  const focusPopoverOnOpenRef = useRef(false);
  const suppressNextTriggerFocusRef = useRef(false);
  const [state, dispatch] = useReducer(
    nodeTodayTrafficPopoverReducer,
    INITIAL_NODE_TODAY_TRAFFIC_POPOVER_STATE,
  );
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const open = isNodeTodayTrafficPopoverOpen(state);
  const traffic = useNodeTodayTraffic(uuid, open);
  const yesterday = useNodeYesterdayTraffic(uuid, open);

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const cancelFocusCheck = useCallback(() => {
    if (focusCheckFrameRef.current != null) {
      window.cancelAnimationFrame(focusCheckFrameRef.current);
      focusCheckFrameRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      dispatch({ type: "hover-close" });
    }, HOVER_CLOSE_DELAY_MS);
  }, [cancelClose]);

  const openOnHover = useCallback(() => {
    cancelClose();
    dispatch({ type: "hover-open" });
  }, [cancelClose]);

  const scheduleFocusCheck = useCallback(() => {
    cancelFocusCheck();
    focusCheckFrameRef.current = window.requestAnimationFrame(() => {
      focusCheckFrameRef.current = null;
      const active = document.activeElement;
      const stillInside =
        active != null &&
        (triggerRef.current?.contains(active) || popoverRef.current?.contains(active));
      dispatch({ type: stillInside ? "focus-enter" : "focus-leave" });
    });
  }, [cancelFocusCheck]);

  const handleTriggerFocus = useCallback((event: FocusEvent<HTMLButtonElement>) => {
    // Esc 恢复按钮焦点只保留可见焦点，不应再次打开刚关闭的弹层。
    if (consumeTriggerFocusSuppression(suppressNextTriggerFocusRef)) {
      return;
    }
    // 指针点击造成的 focus 不参与打开状态；键盘 focus 则把焦点主动送入 portal。
    if (!event.currentTarget.matches(":focus-visible")) {
      return;
    }
    cancelClose();
    focusPopoverOnOpenRef.current = true;
    dispatch({ type: "focus-enter" });
  }, [cancelClose]);

  const handlePopoverFocus = useCallback(() => {
    cancelClose();
    dispatch({ type: "focus-enter" });
  }, [cancelClose]);

  const handleClick = useCallback(() => {
    cancelClose();
    focusPopoverOnOpenRef.current = false;
    const closingPinnedPopover = state.pinned;
    dispatch({ type: "toggle-pin" });
    if (closingPinnedPopover) {
      triggerRef.current?.blur();
    }
  }, [cancelClose, state.pinned]);

  useEffect(
    () => () => {
      cancelClose();
      cancelFocusCheck();
    },
    [cancelClose, cancelFocusCheck],
  );

  useEffect(() => {
    if (!open || !focusPopoverOnOpenRef.current) {
      return;
    }
    focusPopoverOnOpenRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      popoverRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // 定位：优先弹出在触发按钮下方，空间不足时翻到上方；左右按视口边缘收敛。
  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger) {
      return;
    }
    const update = () => {
      const rect = trigger.getBoundingClientRect();
      const width = popoverRef.current?.offsetWidth || POPOVER_WIDTH;
      const height = popoverRef.current?.offsetHeight ?? 0;
      // 底部悬浮 Tab 栏占住视口底部：下边界取栏顶，避免弹层钻到栏下面被遮住。
      const barTop = document
        .querySelector(".floating-controls-row, .floating-controls-expand")
        ?.getBoundingClientRect().top;
      const bottomLimit = Math.min(
        window.innerHeight - VIEWPORT_PADDING,
        barTop !== undefined && barTop > 0 ? barTop - POPOVER_GAP : Infinity,
      );
      setPosition(
        computePopoverPosition({
          rect,
          width,
          height,
          gap: POPOVER_GAP,
          viewportPadding: VIEWPORT_PADDING,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          bottomLimit,
        }),
      );
    };
    update();
    const frame = window.requestAnimationFrame(update);
    return () => window.cancelAnimationFrame(frame);
  }, [open, traffic.dataUpdatedAt, traffic.isError, traffic.isPending, traffic.stat, yesterday.dataUpdatedAt, yesterday.isError, yesterday.isPending, yesterday.stat]);

  // 打开期间：点击外部 / Esc / 滚动 / 缩放时关闭，避免弹层残留或位置过期。
  useEffect(() => {
    if (!open) {
      return;
    }
    const handleClose = () => {
      cancelClose();
      focusPopoverOnOpenRef.current = false;
      dispatch({ type: "close-all" });
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        (triggerRef.current?.contains(target) || popoverRef.current?.contains(target))
      ) {
        return;
      }
      handleClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      const restoreTriggerFocus = popoverRef.current?.contains(document.activeElement);
      handleClose();
      if (restoreTriggerFocus) {
        suppressNextTriggerFocusRef.current = true;
        window.requestAnimationFrame(() => {
          const trigger = triggerRef.current;
          if (!trigger) {
            suppressNextTriggerFocusRef.current = false;
            return;
          }
          trigger.focus();
        });
      }
    };
    // iOS Safari 地址栏伸缩会触发 resize/scroll，弹层内部或分栏列表滚动也会冒出 scroll；
    // 这些都不该关弹层。只有触发按钮真的移走（页面滚动 >24px 或宽度变化）才关闭。
    const anchor = triggerRef.current?.getBoundingClientRect();
    const startWidth = window.innerWidth;
    const handleViewportChange = (event: Event) => {
      const target = event.target as Node | null;
      if (target && target !== document && popoverRef.current?.contains(target)) {
        return;
      }
      const rect = triggerRef.current?.getBoundingClientRect();
      if (
        !anchor ||
        !rect ||
        window.innerWidth !== startWidth ||
        Math.abs(rect.top - anchor.top) > 24 ||
        Math.abs(rect.left - anchor.left) > 24
      ) {
        handleClose();
      }
    };
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, { capture: true, passive: true });
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, { capture: true });
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [cancelClose, open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="node-traffic-trigger"
        aria-label="流量统计"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={handleClick}
        onPointerEnter={fineHover ? openOnHover : undefined}
        onPointerLeave={fineHover ? scheduleClose : undefined}
        onFocus={handleTriggerFocus}
        onBlur={scheduleFocusCheck}
      >
        <BarChart3 size={size} strokeWidth={2.1} />
      </button>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="node-traffic-popover"
            role="dialog"
            aria-label="流量统计"
            tabIndex={-1}
            style={
              position
                ? { top: position.top, left: position.left }
                : { top: 0, left: 0, visibility: "hidden" }
            }
            onFocusCapture={handlePopoverFocus}
            onBlurCapture={scheduleFocusCheck}
            onPointerEnter={fineHover ? openOnHover : undefined}
            onPointerLeave={fineHover ? scheduleClose : undefined}
          >
            <TodayTrafficPopoverBody traffic={traffic} yesterday={yesterday} />
          </div>,
          document.body,
        )}
    </>
  );
}

function TodayTrafficPopoverBody({
  traffic,
  yesterday,
}: {
  traffic: NodeTodayTrafficView;
  yesterday: YesterdayTrafficView;
}) {
  const {
    stat,
    isPending,
    isError,
    isFetching,
    source,
    dataUpdatedAt,
    refetch,
  } = traffic;

  // 今日和昨天都没回来时才显示加载态；否则按行各自展示（两路独立加载、独立失败）。
  if (isPending && !stat && yesterday.isPending && !yesterday.stat) {
    return <div className="node-traffic-popover-empty">正在加载流量统计…</div>;
  }

  const showCompatibleBadge = source === "records" || yesterday.source === "records";
  const updatedAt = dataUpdatedAt || yesterday.dataUpdatedAt;
  const todayReady = stat != null && stat.hasSamples;
  const yStat = yesterday.stat;
  const yesterdayReady = yStat != null && yStat.hasSamples;
  const todayStatus = isPending ? "加载中…" : isError ? "加载失败" : "暂无数据";

  return (
    <>
      {isError && !stat && (
        <div className="node-traffic-popover-error">
          <span>今日流量加载失败</span>
          <button
            type="button"
            className={`node-traffic-popover-retry${isFetching ? " is-spinning" : ""}`}
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-busy={isFetching}
          >
            <RefreshCw size={11} strokeWidth={2.3} />
            重试
          </button>
        </div>
      )}
      {isError && stat && (
        <TrafficRefreshError isFetching={isFetching} refetch={refetch} />
      )}
      <div className="node-traffic-popover-title">
        <span>流量统计</span>
        {showCompatibleBadge && (
          <span className="node-traffic-popover-badge">兼容模式</span>
        )}
      </div>

      <section className="node-traffic-section" aria-label="流量">
        <div className="node-traffic-table" role="table">
          <div className="node-traffic-table-row is-head" role="row">
            <span role="columnheader" className="node-traffic-table-label" />
            <span role="columnheader" className="node-traffic-table-head is-up">
              <ArrowUp size={11} strokeWidth={2.6} aria-hidden />
              上行
            </span>
            <span role="columnheader" className="node-traffic-table-head is-down">
              <ArrowDown size={11} strokeWidth={2.6} aria-hidden />
              下行
            </span>
          </div>
          <div className="node-traffic-table-row" role="row">
            <span role="rowheader" className="node-traffic-table-label">今日</span>
            {todayReady ? (
              <>
                <span role="cell" className="node-traffic-table-value tabular">
                  {formatBytes(stat.trafficUp)}
                </span>
                <span role="cell" className="node-traffic-table-value tabular">
                  {formatBytes(stat.trafficDown)}
                </span>
              </>
            ) : (
              <span role="cell" className="node-traffic-table-status">{todayStatus}</span>
            )}
          </div>
          <div className="node-traffic-table-row" role="row">
            <span role="rowheader" className="node-traffic-table-label">
              昨日
            </span>
            {yesterdayReady ? (
              <>
                <span role="cell" className="node-traffic-table-value tabular">
                  {formatBytes(yStat.trafficUp)}
                </span>
                <span role="cell" className="node-traffic-table-value tabular">
                  {formatBytes(yStat.trafficDown)}
                </span>
              </>
            ) : (
              <span role="cell" className="node-traffic-table-status">
                {yesterday.isPending ? (
                  "加载中…"
                ) : yesterday.isError ? (
                  <>
                    加载失败
                    <button
                      type="button"
                      className={`node-traffic-popover-retry${yesterday.isFetching ? " is-spinning" : ""}`}
                      onClick={() => void yesterday.refetch()}
                      disabled={yesterday.isFetching}
                      aria-busy={yesterday.isFetching}
                    >
                      <RefreshCw size={11} strokeWidth={2.3} />
                      重试
                    </button>
                  </>
                ) : (
                  "暂无数据"
                )}
              </span>
            )}
          </div>
          {todayReady && yesterdayReady && (
            <div className="node-traffic-table-row is-compare" role="row">
              <span role="rowheader" className="node-traffic-table-label" title="今日截至目前 对比 昨日全天">
                对比
              </span>
              <span role="cell" className="node-traffic-table-value">
                <TrafficCompareBadge
                  today={stat.trafficUp}
                  yesterday={yStat.trafficUp}
                  incomplete={yesterday.incomplete}
                />
              </span>
              <span role="cell" className="node-traffic-table-value">
                <TrafficCompareBadge
                  today={stat.trafficDown}
                  yesterday={yStat.trafficDown}
                  incomplete={yesterday.incomplete}
                />
              </span>
            </div>
          )}
        </div>
        {yesterdayReady && yesterday.incomplete && (
          <div className="node-traffic-popover-incomplete">昨日数据不完整，仅供参考</div>
        )}
      </section>

      <section className="node-traffic-section is-peak" aria-label="今日峰值">
        <div className="node-traffic-section-title">今日峰值</div>
        {todayReady ? (
          <div className="node-traffic-peak">
            <PeakCell direction="up" rate={stat.peakUp} at={stat.peakUpAt} />
            <PeakCell direction="down" rate={stat.peakDown} at={stat.peakDownAt} />
          </div>
        ) : (
          <div className="node-traffic-table-status">{todayStatus}</div>
        )}
      </section>

      <div className="node-traffic-popover-foot">
        <span>
          {source === "records" ? "按记录采样" : "按 5 分钟采样"}
          {updatedAt > 0 && (
            <> · 更新 {formatClockTime(updatedAt)}</>
          )}
        </span>
        <Link to="/traffic" className="node-traffic-popover-link">
          查看详情
        </Link>
      </div>
    </>
  );
}

function PeakCell({
  direction,
  rate,
  at,
}: {
  direction: "up" | "down";
  rate: number | null;
  at: number | null;
}) {
  const Icon = direction === "up" ? ArrowUp : ArrowDown;
  // 峰值为 0 时不展示时刻（旧数据可能残留时间戳），与详情页口径一致；
  // 峰值为 null 是“未知”（快照无逐点采样），速率与时刻都显示 —。
  const time = rate != null && rate > 0 && at != null ? formatClockTime(at) : "—";
  return (
    <div className={`node-traffic-peak-cell is-${direction}`}>
      <span className="node-traffic-peak-rate tabular">
        <Icon size={12} strokeWidth={2.6} aria-label={direction === "up" ? "上行" : "下行"} />
        {rate == null ? "—" : formatByteRateLabel(rate)}
      </span>
      <span className="node-traffic-peak-time tabular">{time}</span>
    </div>
  );
}

function TrafficRefreshError({
  isFetching,
  refetch,
}: {
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}) {
  return (
    <div className="node-traffic-popover-error is-stale" role="alert">
      <span>更新失败，当前为缓存数据</span>
      <button
        type="button"
        className={`node-traffic-popover-retry${isFetching ? " is-spinning" : ""}`}
        onClick={() => void refetch()}
        disabled={isFetching}
        aria-busy={isFetching}
        aria-label="重试更新今日流量"
        title="重试"
      >
        <RefreshCw size={11} strokeWidth={2.3} />
      </button>
    </div>
  );
}
