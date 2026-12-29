import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronRight, Search } from "lucide-react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import type { AdminClient } from "@/types/komari";
import { clamp } from "@/utils/numbers";
import type { NodeFilter, NodeListQuery, TaskDirectory } from "./nodeConfigModel";

/** 行高固定，与样式里的 .multi-ping-config-node 一致；只渲染视口附近的行。 */
const NODE_ROW_HEIGHT = 64;
const NODE_LIST_WINDOW_SIZE = 16;
const NODE_LIST_OVERSCAN = 3;

interface NodeListToolsProps {
  query: NodeListQuery;
  groups: string[];
  total: number;
  customCount: number;
  onChange: (next: NodeListQuery) => void;
}

/** 搜索、配置状态与分组筛选。 */
export function NodeListTools({ query, groups, total, customCount, onChange }: NodeListToolsProps) {
  const filters: [NodeFilter, string][] = [
    ["all", `全部 ${total}`],
    ["custom", `已覆盖 ${customCount}`],
    ["default", `继承 ${total - customCount}`],
  ];
  return (
    <div className="multi-ping-config-sidebar-tools">
      <label className="surface-inset flex items-center gap-2 px-3 py-2">
        <Search size={14} className="text-[var(--text-tertiary)]" />
        <input
          value={query.search}
          onChange={(event) => onChange({ ...query, search: event.target.value })}
          placeholder="搜索服务器 / UUID / 地区"
          aria-label="搜索服务器"
          className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--text-tertiary)]"
        />
      </label>

      <div className="multi-ping-config-filters" aria-label="配置状态筛选">
        {filters.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={query.filter === value}
            onClick={() => onChange({ ...query, filter: value })}
            className={clsx(query.filter === value && "is-active")}
          >
            {label}
          </button>
        ))}
      </div>

      <select
        value={query.group}
        onChange={(event) => onChange({ ...query, group: event.target.value })}
        aria-label="按分组筛选服务器"
        className="surface-inset w-full px-3 py-2 text-[12px] text-[var(--text-primary)] outline-none"
      >
        <option value="">全部分组</option>
        {groups.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
    </div>
  );
}

interface NodeConfigListProps {
  clients: AdminClient[];
  query: NodeListQuery;
  selectedUuid: string | undefined;
  directory: TaskDirectory;
  getOverride: (uuid: string) => number[] | undefined;
  getInvalidTaskIds: (uuid: string) => number[];
  onSelect: (uuid: string) => void;
}

export function NodeConfigList({
  clients,
  query,
  selectedUuid,
  directory,
  getOverride,
  getInvalidTaskIds,
  onSelect,
}: NodeConfigListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [firstVisibleIndex, setFirstVisibleIndex] = useState(0);

  // 换筛选条件后从头看起。
  useEffect(() => {
    setFirstVisibleIndex(0);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [query]);

  const windowStart = clamp(
    firstVisibleIndex - NODE_LIST_OVERSCAN,
    0,
    Math.max(0, clients.length - NODE_LIST_WINDOW_SIZE),
  );
  const visibleClients = clients.slice(
    windowStart,
    windowStart + NODE_LIST_WINDOW_SIZE + NODE_LIST_OVERSCAN * 2,
  );

  return (
    <div
      ref={listRef}
      className="multi-ping-config-node-list"
      onScroll={(event) =>
        setFirstVisibleIndex(Math.floor(event.currentTarget.scrollTop / NODE_ROW_HEIGHT))
      }
    >
      <div
        className="multi-ping-config-node-list-window"
        style={{ height: clients.length * NODE_ROW_HEIGHT }}
      >
        {visibleClients.map((client, offset) => {
          const index = windowStart + offset;
          return (
            <button
              key={client.uuid}
              type="button"
              onClick={() => onSelect(client.uuid)}
              className={clsx(
                "multi-ping-config-node",
                selectedUuid === client.uuid && "is-active",
              )}
              style={{ transform: `translateY(${index * NODE_ROW_HEIGHT}px)` }}
              aria-posinset={index + 1}
              aria-setsize={clients.length}
            >
              <NodeConfigRow
                client={client}
                override={getOverride(client.uuid)}
                invalidTaskIds={getInvalidTaskIds(client.uuid)}
                directory={directory}
              />
            </button>
          );
        })}
      </div>
      {clients.length === 0 && (
        <div className="px-4 py-8 text-center text-[12px] text-[var(--text-tertiary)]">
          没有匹配的服务器。
        </div>
      )}
    </div>
  );
}

interface NodeConfigRowProps {
  client: AdminClient;
  override: number[] | undefined;
  invalidTaskIds: number[];
  directory: TaskDirectory;
}

function NodeConfigRow({ client, override, invalidTaskIds, directory }: NodeConfigRowProps) {
  const inherited =
    [client.group, client.region].filter(Boolean).join(" · ") || "继承全局默认";
  return (
    <>
      <Flag region={client.region} size={15} />
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[13px] font-medium text-[var(--text-primary)]">
          {client.name || client.uuid}
        </span>
        <span className="mt-1 block truncate text-[11px] text-[var(--text-tertiary)]">
          {override ? override.map(directory.label).join(" · ") : inherited}
        </span>
      </span>
      <NodeConfigStatus
        overridden={Boolean(override)}
        invalidNames={invalidTaskIds.map(directory.label)}
      />
    </>
  );
}

interface NodeConfigStatusProps {
  overridden: boolean;
  invalidNames: string[];
}

function NodeConfigStatus({ overridden, invalidNames }: NodeConfigStatusProps) {
  if (invalidNames.length > 0) {
    return (
      <span
        className="multi-ping-config-status is-warning"
        title={`${invalidNames.join("、")} 未在后台绑定此服务器`}
      >
        <AlertTriangle size={12} />
        未绑定
      </span>
    );
  }
  if (overridden) {
    return (
      <span className="multi-ping-config-status" title="已单独配置">
        <Check size={12} />
        已覆盖
      </span>
    );
  }
  return <ChevronRight size={15} className="text-[var(--text-tertiary)]" />;
}
