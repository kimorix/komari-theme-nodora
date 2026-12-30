import * as React from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { clsx } from "clsx";
import { useResetOnHide } from "@/hooks/useResetOnHide";
import { computePopoverPosition } from "@/utils/popoverPosition";
import { useFineHover } from "@/hooks/useMediaQuery";
import {
  describeUptimeBucketDetail,
  formatClockLabel,
  formatLossPercent,
  formatUptimePercent,
  type UptimeBucket,
  type UptimeBucketStatus,
  type UptimeSummary,
} from "@/features/nodes/model/uptime";

const POPOVER_WIDTH = 344;
const POPOVER_GAP = 8;
const VIEWPORT_PADDING = 8;
const HOVER_OPEN_DELAY_MS = 150;
const HOVER_CLOSE_DELAY_MS = 160;

/**
 * 弹层 portal 到 body,但 React 合成事件仍按组件树冒泡回卡片:外层可点的容器(如分栏列表行)
 * 会把弹层里的点按当成自己的点击。弹层根节点在这里截断这些事件,只影响 React 树,
 * 不影响原生的外部点击关闭。
 */
const stopReactPropagation = (event: SyntheticEvent) => event.stopPropagation();

/**
 * 卡片右上角的「24h 可用率 · 丢包」角标。悬停(150ms)或点按弹出 48 格可用率条,
 * 弹层 portal 到 body,避免被卡片 overflow:hidden 裁剪,也不参与卡片布局。
 * density="compact" 只显示可用率一段,给小卡省位置。
 */
export const UptimeBadge = React.memo(function UptimeBadge({
  uuid,
  summary,
  density = "default",
}: {
  uuid: string;
  summary: UptimeSummary;
  density?: "default" | "compact";
}) {
  const fineHover = useFineHover();
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const popoverRef = React.useRef<HTMLDivElement>(null);
  const popoverId = React.useId();
  const timerRef = React.useRef<number | null>(null);
  // 关闭时把焦点还给角标也会触发 focus；这一次不能当成“聚焦打开”，否则 Esc 关掉又弹出来。
  const restoringFocusRef = React.useRef(false);
  const [open, setOpen] = React.useState(false);
  const [pinned, setPinned] = React.useState(false);
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);

  const clearTimer = React.useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);
  const scheduleOpen = React.useCallback(() => {
    clearTimer();
    timerRef.current = window.setTimeout(() => setOpen(true), HOVER_OPEN_DELAY_MS);
  }, [clearTimer]);
  const scheduleClose = React.useCallback(() => {
    clearTimer();
    if (pinned) {
      return;
    }
    timerRef.current = window.setTimeout(() => setOpen(false), HOVER_CLOSE_DELAY_MS);
  }, [clearTimer, pinned]);
  const handleFocus = React.useCallback(() => {
    if (!restoringFocusRef.current) {
      scheduleOpen();
    }
  }, [scheduleOpen]);
  const keepOpen = React.useCallback(() => clearTimer(), [clearTimer]);
  const close = React.useCallback(() => {
    clearTimer();
    setOpen(false);
    setPinned(false);
  }, [clearTimer]);
  const handleClick = React.useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    clearTimer();
    if (pinned) {
      setPinned(false);
      setOpen(false);
    } else {
      setPinned(true);
      setOpen(true);
    }
  }, [clearTimer, pinned]);

  useResetOnHide(close);

  React.useLayoutEffect(() => {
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
      // 右对齐到角标,再按视口收敛。
      setPosition(
        computePopoverPosition({
          rect,
          width,
          height,
          gap: POPOVER_GAP,
          viewportPadding: VIEWPORT_PADDING,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          align: "right",
        }),
      );
    };
    update();
    const frame = window.requestAnimationFrame(update);
    // 视口尺寸变化(手机地址栏收放也会触发)只重新定位,不关闭。
    window.addEventListener("resize", update);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
    };
  }, [open]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    // 键盘打开（焦点在触发按钮上）时把焦点移入弹窗的滑块，不用 Tab 穿越整页；
    // 鼠标悬停打开时焦点不在触发按钮上，不动焦点（不抢鼠标用户的焦点）。
    if (document.activeElement === triggerRef.current) {
      popoverRef.current
        ?.querySelector<HTMLElement>(".uptime-popover-bars")
        ?.focus({ preventScroll: true });
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (triggerRef.current?.contains(target) || popoverRef.current?.contains(target))) {
        return;
      }
      close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Esc 关闭时焦点回触发按钮（参照 NodeTodayTrafficPopover 的恢复逻辑）。
        const restore = popoverRef.current?.contains(document.activeElement);
        close();
        if (restore) {
          restoringFocusRef.current = true;
          triggerRef.current?.focus({ preventScroll: true });
          restoringFocusRef.current = false;
        }
      }
    };
    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && popoverRef.current?.contains(target)) {
        return;
      }
      close();
    };
    window.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    document.addEventListener("pointerdown", handlePointerDown);
    // 弹层根节点会截断按键冒泡（见 stopReactPropagation），焦点在弹层里时只有捕获阶段收得到 Esc。
    document.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener("scroll", handleScroll, { capture: true });
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [close, open]);

  const uptimeText = formatUptimePercent(summary.uptimePct);
  const lossText = formatLossPercent(summary.lossPct);
  const label = `过去 24 小时可用率 ${uptimeText},平均丢包 ${lossText}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={clsx("uptime-badge", density === "compact" && "is-compact")}
        data-tone={summary.tone}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        title={fineHover ? undefined : label}
        onClick={handleClick}
        onFocus={handleFocus}
        onPointerEnter={fineHover ? scheduleOpen : undefined}
        onPointerLeave={fineHover ? scheduleClose : undefined}
      >
        <span className="uptime-badge-main tabular">
          {density === "compact" ? uptimeText : `24h ${uptimeText}`}
        </span>
        {density !== "compact" && (
          <span className="uptime-badge-loss tabular">
            <span className="uptime-loss-long">丢包</span>
            <span className="uptime-loss-short">丢</span> {lossText}
          </span>
        )}
      </button>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            id={popoverId}
            className={clsx("uptime-popover", position && "is-ready")}
            role="dialog"
            aria-label="过去 24 小时可用率"
            style={
              position
                ? { top: position.top, left: position.left }
                : { top: 0, left: 0, visibility: "hidden" }
            }
            onPointerEnter={fineHover ? keepOpen : undefined}
            onPointerLeave={fineHover ? scheduleClose : undefined}
            onPointerDown={stopReactPropagation}
            onPointerMove={stopReactPropagation}
            onPointerUp={stopReactPropagation}
            onPointerCancel={stopReactPropagation}
            onClick={stopReactPropagation}
            onDoubleClick={stopReactPropagation}
            onKeyDown={stopReactPropagation}
            onTouchStart={stopReactPropagation}
            onTouchMove={stopReactPropagation}
          >
            <UptimePopoverBody uuid={uuid} summary={summary} />
          </div>,
          document.body,
        )}
    </>
  );
});

/** 中断优先，其次丢包最高的降级格；正常格不参与。 */
const STATUS_WEIGHT: Partial<Record<UptimeBucketStatus, number>> = { down: 3, degraded: 1 };

function pickHighlight(buckets: UptimeBucket[]): number | null {
  // 默认展示最值得看的一格。
  let best: number | null = null;
  let bestScore = 0;
  buckets.forEach((bucket, index) => {
    const loss = bucket.total > 0 ? bucket.lost / bucket.total : 0;
    const weight = STATUS_WEIGHT[bucket.status];
    const score = weight == null ? 0 : weight + loss;
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  });
  return best;
}

/**
 * 单个格子。只依赖自己的状态/是否高亮,memo 后悬停/点选只会重渲染前后两格。
 * 事件统一挂在父级格条上(按指针 x 换算格子下标),格子本身不绑回调。
 */
const UptimeCell = React.memo(function UptimeCell({
  status,
  active,
  selected,
}: {
  status: UptimeBucketStatus;
  active: boolean;
  selected: boolean;
}) {
  return (
    <span
      className={clsx("uptime-cell", active && "is-active", selected && "is-selected")}
      data-status={status}
      aria-hidden
    />
  );
});

function indexFromPointer(element: HTMLElement, clientX: number, count: number): number {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0) {
    return count - 1;
  }
  const ratio = (clientX - rect.left) / rect.width;
  return Math.min(count - 1, Math.max(0, Math.floor(ratio * count)));
}

function UptimePopoverBody({ uuid, summary }: { uuid: string; summary: UptimeSummary }) {
  const { buckets, slotMs } = summary;
  const count = buckets.length;
  // 悬停只做预览;点选会“钉住”某一格。选中按格子起始时间记,分钟时钟前移后仍指向同一时段。
  const [hovered, setHovered] = React.useState<number | null>(null);
  const [selectedStart, setSelectedStart] = React.useState<number | null>(null);
  const scrubRef = React.useRef<number | null>(null);
  const touchSelectedRef = React.useRef(false);
  const now = buckets[count - 1]!.end;
  const highlight = React.useMemo(() => pickHighlight(buckets), [buckets]);
  const selectedIndex = React.useMemo(() => {
    if (selectedStart == null) {
      return null;
    }
    const index = buckets.findIndex((bucket) => bucket.start === selectedStart);
    return index >= 0 ? index : null;
  }, [buckets, selectedStart]);
  const activeIndex = hovered ?? selectedIndex ?? highlight;
  const active = activeIndex == null ? null : buckets[activeIndex]!;
  const detail = active ? describeUptimeBucketDetail(active, slotMs, now - 1) : null;
  const axis = [0, 12, 24, 36].map((index) => formatClockLabel(buckets[index]!.start, now - 1));

  const toggleSelect = React.useCallback(
    (index: number) => {
      const start = buckets[index]!.start;
      setSelectedStart((current) => (current === start ? null : start));
    },
    [buckets],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    touchSelectedRef.current = false;
    if (event.pointerType === "mouse") {
      return;
    }
    // 触屏按下即开始“擦读”:手指在格条上左右滑动逐格预览,松手选中。
    event.preventDefault();
    const index = indexFromPointer(event.currentTarget, event.clientX, count);
    scrubRef.current = index;
    setHovered(index);
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" && scrubRef.current == null) {
      return;
    }
    const index = indexFromPointer(event.currentTarget, event.clientX, count);
    if (event.pointerType !== "mouse") {
      scrubRef.current = index;
    }
    setHovered((current) => (current === index ? current : index));
  };
  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || scrubRef.current == null) {
      return;
    }
    event.preventDefault();
    const start = buckets[scrubRef.current]!.start;
    scrubRef.current = null;
    touchSelectedRef.current = true;
    setHovered(null);
    setSelectedStart(start);
  };
  const handlePointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") {
      return;
    }
    setHovered(null);
  };
  const handlePointerCancel = () => {
    scrubRef.current = null;
    setHovered(null);
  };
  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    // 触屏的选中已在 pointerup 里完成,紧随其后的兼容 click 忽略。
    if (touchSelectedRef.current) {
      touchSelectedRef.current = false;
      return;
    }
    toggleSelect(indexFromPointer(event.currentTarget, event.clientX, count));
  };
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const current = selectedIndex ?? activeIndex ?? count - 1;
    let next: number | null = null;
    if (event.key === "ArrowLeft") {
      next = Math.max(0, current - 1);
    } else if (event.key === "ArrowRight") {
      next = Math.min(count - 1, current + 1);
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = count - 1;
    }
    if (next == null) {
      return;
    }
    event.preventDefault();
    setHovered(null);
    setSelectedStart(buckets[next]!.start);
  };

  return (
    <>
      <div className="uptime-popover-head">
        <div className="uptime-popover-title">
          <strong>过去 24 小时可用率</strong>
          <span>每格 30 分钟 · 共 48 格 · 点选查看</span>
        </div>
        <span className="uptime-popover-value tabular" data-tone={summary.tone}>
          {formatUptimePercent(summary.uptimePct)}
        </span>
      </div>
      <div
        className="uptime-popover-bars"
        role="slider"
        tabIndex={0}
        aria-label="可用率时间格,左右方向键切换"
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={(activeIndex ?? count - 1) + 1}
        aria-valuetext={detail ? `${detail.range} ${detail.status}` : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onPointerCancel={handlePointerCancel}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
      >
        {buckets.map((bucket, index) => (
          <UptimeCell
            // 按位置作 key:时钟前移半小时后格子整体左移,不重建 48 个节点。
            key={index}
            status={bucket.status}
            active={index === activeIndex}
            selected={index === selectedIndex}
          />
        ))}
      </div>
      <div className="uptime-popover-axis" aria-hidden>
        {axis.map((text, index) => (
          <span key={index}>{text}</span>
        ))}
        <span>现在</span>
      </div>
      <div
        className="uptime-popover-detail"
        data-status={active?.status ?? "ok"}
        aria-live="polite"
      >
        {detail ? (
          <>
            <div className="uptime-popover-detail-main">
              <strong className="tabular">{detail.range}</strong>
              <span className="uptime-popover-detail-status">{detail.status}</span>
            </div>
            <dl className="uptime-popover-stats">
              <div>
                <dt>可用率</dt>
                <dd className="tabular">{detail.uptime}</dd>
              </div>
              <div>
                <dt>丢包</dt>
                <dd className="tabular">{detail.loss}</dd>
              </div>
              <div>
                <dt>最高延迟</dt>
                <dd className="tabular">{detail.maxLatency}</dd>
              </div>
              <div>
                <dt>离线</dt>
                <dd>{detail.offline ? "是" : "否"}</dd>
              </div>
            </dl>
          </>
        ) : (
          <div className="uptime-popover-detail-main">
            24 小时内无中断 · 平均丢包 {formatLossPercent(summary.lossPct)} · 点选格子查看该时段
          </div>
        )}
      </div>
      <div className="uptime-popover-foot">
        <span className="uptime-legend" data-status="ok">正常</span>
        <span className="uptime-legend" data-status="degraded">降级 / 丢包 &gt; 1%</span>
        <span className="uptime-legend" data-status="down">中断</span>
        <span className="uptime-legend" data-status="empty">无数据</span>
        <Link to={`/instance/${encodeURIComponent(uuid)}`} className="uptime-popover-link">
          详情 →
        </Link>
      </div>
    </>
  );
}
