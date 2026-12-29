import * as React from "react";
import type { KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { ONLINE_STATUS_LABELS, onlineStatus } from "@/features/nodes/model/onlineStatus";
import { trapTabKey } from "@/utils/focusTrap";
import { useSwitchableNodes, type SwitchableNode } from "./useSwitchableNodes";

/** 列表里方向键的落点；current 为 -1 表示焦点不在任何选项上。 */
function nextOptionIndex(key: string, current: number, count: number): number | null {
  switch (key) {
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "ArrowDown":
      return (current + 1) % count;
    case "ArrowUp":
      return current < 0 ? count - 1 : (current - 1 + count) % count;
    default:
      return null;
  }
}

function SwitcherOption({ node, isActive, isTabStop, onSelect }: {
  node: SwitchableNode;
  isActive: boolean;
  isTabStop: boolean;
  onSelect: () => void;
}) {
  const status = onlineStatus(node.online);
  return (
    <button
      type="button"
      role="option"
      aria-selected={isActive}
      tabIndex={isTabStop ? 0 : -1}
      data-active={isActive ? "true" : "false"}
      className="instance-switcher-item"
      onClick={onSelect}
    >
      <span className="instance-switcher-dot" data-status={status} aria-hidden />
      <span className="instance-switcher-name">{node.name}</span>
      <span className="sr-only">，{ONLINE_STATUS_LABELS[status]}</span>
      {isActive && <Check size={14} className="instance-switcher-check" aria-hidden />}
    </button>
  );
}

interface InstanceSwitcherProps {
  currentUuid: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** 节点切换器：下拉列出首页可见的节点；只有一个节点时不显示。 */
export function InstanceSwitcher({ currentUuid, open, onOpenChange }: InstanceSwitcherProps) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const nodes = useSwitchableNodes();
  const listId = React.useId();
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  const queryOptions = () => [
    ...(listRef.current?.querySelectorAll<HTMLButtonElement>("[role='option']") ?? []),
  ];

  React.useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        onOpenChange(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        onOpenChange(false);
        triggerRef.current?.focus();
      } else if (event.key === "Tab" && listRef.current) {
        trapTabKey(event, listRef.current);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onOpenChange]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    const target =
      listRef.current?.querySelector<HTMLButtonElement>("[data-active='true']") ??
      listRef.current?.querySelector<HTMLButtonElement>("[role='option']");
    target?.scrollIntoView({ block: "nearest" });
    target?.focus();
  }, [open]);

  if (nodes.length <= 1) {
    return null;
  }

  const select = (uuid: string) => {
    triggerRef.current?.focus();
    onOpenChange(false);
    // replace + 保留 ?tab/range：节点间切换不堆 history，「返回」仍能一步回到首页。
    // 不传 preventScrollReset：ScrollRestoration 会把页面带回顶部（另见 Instance 对 uuid 的监听）。
    if (uuid !== currentUuid) {
      void navigate(
        { pathname: `/instance/${encodeURIComponent(uuid)}`, search },
        { replace: true },
      );
    }
  };

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const options = queryOptions();
    const current = options.indexOf(document.activeElement as HTMLButtonElement);
    const next = nextOptionIndex(event.key, current, options.length);
    if (next != null) {
      event.preventDefault();
      options[next]?.focus();
    }
  };

  // Tab 停在当前节点上；当前节点不在列表里时停在第一项。
  const tabStopUuid = nodes.some((node) => node.uuid === currentUuid)
    ? currentUuid
    : nodes[0].uuid;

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
        onClick={() => onOpenChange(!open)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            onOpenChange(true);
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
          {nodes.map((node) => (
            <SwitcherOption
              key={node.uuid}
              node={node}
              isActive={node.uuid === currentUuid}
              isTabStop={node.uuid === tabStopUuid}
              onSelect={() => select(node.uuid)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
