import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useLocation, useNavigate } from "react-router";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { useSwitchableNodes } from "./useSwitchableNodes";

/**
 * 节点切换器。open 状态默认内部持有；详情页 Hero 桌面/手机两套结构按视口
 * 条件挂载时由父级受控传入 open/onOpenChange，跨视口切换不丢下拉打开状态。
 */
export function InstanceSwitcher({
  currentUuid,
  open: controlledOpen,
  onOpenChange,
}: {
  currentUuid: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const controlled = controlledOpen !== undefined;
  const open = controlled ? controlledOpen : uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const value = typeof next === "function" ? next(open) : next;
      if (controlled) {
        onOpenChange?.(value);
      }
      else {
        setUncontrolledOpen(value);
      }
    },
    [controlled, onOpenChange, open],
  );
  const listId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const nodes = useSwitchableNodes();
  const { search } = useLocation();

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      // Tab 循环：listbox 打开时 Tab 不走到背后页面。
      if (event.key !== "Tab" || !listRef.current) {
        return;
      }
      const options = Array.from(
        listRef.current.querySelectorAll<HTMLButtonElement>("[role='option']"),
      );
      if (options.length === 0) {
        return;
      }
      const first = options[0];
      const last = options[options.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!listRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const target =
      listRef.current?.querySelector<HTMLButtonElement>("[data-active='true']") ??
      listRef.current?.querySelector<HTMLButtonElement>("[role='option']");
    target?.scrollIntoView({ block: "nearest" });
    target?.focus();
  }, [open]);

  // 只有一个（或没有）节点时没必要显示切换器。
  if (nodes.length <= 1) {
    return null;
  }

  const select = (uuid: string) => {
    triggerRef.current?.focus();
    setOpen(false);
    // replace + 保留 ?tab/range：节点间切换不堆 history，「返回」仍能一步回到首页。
    // 不传 preventScrollReset：ScrollRestoration 会把页面带回顶部(见 Instance 的 uuid 监听兜底)。
    if (uuid !== currentUuid) {
      navigate(
        { pathname: `/instance/${encodeURIComponent(uuid)}`, search },
        { replace: true },
      );
    }
  };

  const handleListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      return;
    }
    const options = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>("[role='option']") ?? [],
    );
    if (options.length === 0) {
      return;
    }
    event.preventDefault();
    const currentIndex = options.indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex =
      event.key === "Home"
          ? 0
        : event.key === "End"
          ? options.length - 1
          : currentIndex < 0
            ? event.key === "ArrowUp"
              ? options.length - 1
              : 0
          : event.key === "ArrowUp"
            ? (currentIndex - 1 + options.length) % options.length
            : (currentIndex + 1) % options.length;
    options[nextIndex]?.focus();
  };

  const hasActiveNode = nodes.some((node) => node.uuid === currentUuid);

  return (
    <div className="instance-switcher" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="instance-switcher-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label="切换服务器"
        title="切换服务器"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {open ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
      </button>
      {open && (
        <div
          id={listId}
          className="instance-switcher-panel"
          role="listbox"
          aria-label="服务器"
          ref={listRef}
          onKeyDown={handleListKeyDown}
        >
          {nodes.map((node, index) => {
            const isActive = node.uuid === currentUuid;
            const status =
              node.online === true ? "online" : node.online === false ? "offline" : "unknown";
            const statusLabel =
              node.online === true ? "在线" : node.online === false ? "离线" : "状态未知";
            return (
              <button
                key={node.uuid}
                type="button"
                role="option"
                aria-selected={isActive}
                tabIndex={isActive || (!hasActiveNode && index === 0) ? 0 : -1}
                data-active={isActive ? "true" : "false"}
                className="instance-switcher-item"
                onClick={() => select(node.uuid)}
              >
                <span className="instance-switcher-dot" data-status={status} aria-hidden />
                <span className="instance-switcher-name">{node.name}</span>
                <span className="sr-only">，{statusLabel}</span>
                {isActive && <Check size={14} className="instance-switcher-check" aria-hidden />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
