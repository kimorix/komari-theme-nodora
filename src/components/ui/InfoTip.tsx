import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { clsx } from "clsx";
import { clampTipOffset } from "@/utils/tipPosition";

/** 提示框离卡片边缘至少留的距离。 */
const TIP_EDGE_PX = 8;

/**
 * 点按出的小提示（流量详情页的“N 台不完整”“昨日 ⓘ”）。
 * 手机上没有 hover，title 看不到，所以做成按钮：点一下出、再点或点别处收；Esc 收起并把焦点还给按钮。
 * 提示用 role="note" + aria-describedby 关联，读屏聚焦按钮时能读到说明；展开状态走 aria-expanded。
 */
export function InfoTip({
  trigger,
  label,
  children,
  className,
  triggerClassName,
}: {
  /** 按钮里显示的内容（图标或胶囊文字）。 */
  trigger: ReactNode;
  /** 按钮的无障碍名称。 */
  label: string;
  /** 提示正文。 */
  children: ReactNode;
  className?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const tipId = useId();
  const [placement, setPlacement] = useState<{ left: number; arrow: number } | null>(null);

  // 提示框默认从按钮左缘展开，超出所在卡片（最近的 [data-tip-boundary]，没有就用视口）时往回挪，
  // 小三角始终指着按钮中心。按钮可能在行尾（节点明细的 ⓘ），只靠 CSS 左/右对齐会在 390 宽溢出。
  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null);
      return;
    }
    const root = rootRef.current;
    const bubble = bubbleRef.current;
    const button = buttonRef.current;
    if (!root || !bubble || !button) {
      return;
    }
    const rootRect = root.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    const boundaryEl = root.closest("[data-tip-boundary]");
    const boundary = boundaryEl
      ? boundaryEl.getBoundingClientRect()
      : { left: 0, right: document.documentElement.clientWidth };
    const left = clampTipOffset({
      anchorLeft: rootRect.left,
      width: bubble.offsetWidth,
      boundaryLeft: boundary.left + TIP_EDGE_PX,
      boundaryRight: boundary.right - TIP_EDGE_PX,
    });
    setPlacement({ left, arrow: buttonRect.left + buttonRect.width / 2 - rootRect.left - left });
  }, [open]);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      buttonRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) {
        return;
      }
      close(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close(true);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [close, open]);

  return (
    <span ref={rootRef} className={clsx("info-tip", className)} data-open={open || undefined}>
      <button
        ref={buttonRef}
        type="button"
        className={clsx("info-tip-trigger", triggerClassName)}
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        {trigger}
      </button>
      {open && (
        <span
          ref={bubbleRef}
          id={tipId}
          role="note"
          className="info-tip-bubble"
          style={
            {
              left: placement?.left ?? 0,
              visibility: placement ? undefined : "hidden",
              "--info-tip-arrow-x": `${placement?.arrow ?? 12}px`,
            } as CSSProperties
          }
        >
          {children}
        </span>
      )}
    </span>
  );
}
