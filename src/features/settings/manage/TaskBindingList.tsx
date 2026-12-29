import { useCallback, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Spinner } from "@/components/feedback/Spinner";
import type { HomepagePingTaskBindings } from "@/features/ping/pingTasks";
import type { AdminClient, PingTask } from "@/types/komari";
import {
  EMPTY_ADMIN_CLIENTS,
  EMPTY_ASSIGNED_CLIENTS,
  filterClients,
  filterTasks,
  invertBindings,
} from "./model";
import { TaskBindingSection } from "./TaskBindingSection";

interface TaskSearchBarProps {
  value: string;
  summary: string;
  onChange: (value: string) => void;
}

export function TaskSearchBar({ value, summary, onChange }: TaskSearchBarProps) {
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(240px,320px)]">
      <label className="surface-inset flex items-center gap-2 px-3 py-2">
        <Search size={14} className="text-[var(--text-tertiary)]" />
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="搜索 Ping 任务名称 / ID / 类型 / 目标"
          aria-label="搜索 Ping 任务"
          className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--text-tertiary)]"
        />
      </label>
      <div className="surface-inset flex items-center justify-between gap-3 px-3 py-2 text-[12px] text-[var(--text-secondary)]">
        <span>首页绑定总数</span>
        <strong className="text-[var(--text-primary)]">{summary}</strong>
      </div>
    </div>
  );
}

interface TaskBindingListProps {
  tasks: PingTask[];
  clients: AdminClient[];
  loading: boolean;
  search: string;
  bindings: HomepagePingTaskBindings;
  adminPingHref: string | undefined;
  onPatchBindings: (
    updater: (prev: HomepagePingTaskBindings) => HomepagePingTaskBindings,
  ) => void;
}

/** 单线路绑定：每个 Ping 任务一张卡，展开后勾选节点。 */
export function TaskBindingList({
  tasks,
  clients,
  loading,
  search,
  bindings,
  adminPingHref,
  onPatchBindings,
}: TaskBindingListProps) {
  const [expandedTaskId, setExpandedTaskId] = useState<number | null>(null);
  const [nodeSearch, setNodeSearch] = useState("");
  const toggleExpanded = useCallback((taskId: number) => {
    setExpandedTaskId((current) => (current === taskId ? null : taskId));
    setNodeSearch("");
  }, []);
  const clientsById = useMemo(
    () => new Map(clients.map((client) => [client.uuid, client])),
    [clients],
  );
  const filteredTasks = useMemo(() => filterTasks(tasks, search), [tasks, search]);
  const visibleClients = useMemo(() => filterClients(clients, nodeSearch), [clients, nodeSearch]);
  const assignedTaskByClientUuid = useMemo(() => invertBindings(bindings), [bindings]);

  if (loading) {
    return (
      <div className="flex min-h-[20vh] items-center justify-center">
        <Spinner size={24} />
      </div>
    );
  }
  if (tasks.length === 0) {
    return (
      <div className="theme-manage-empty-state">
        <span>当前还没有可用于首页展示的 Ping 任务。</span>
        <a href={adminPingHref} className="theme-manage-inline-link">
          前往后台 Ping 管理创建任务
        </a>
      </div>
    );
  }
  if (filteredTasks.length === 0) {
    return (
      <div className="surface-inset px-4 py-5 text-[13px] text-[var(--text-secondary)]">
        没有匹配的 Ping 任务。
      </div>
    );
  }
  return filteredTasks.map((task) => {
    const expanded = expandedTaskId === task.id;
    return (
      <TaskBindingSection
        key={task.id}
        task={task}
        assigned={bindings[String(task.id)] ?? EMPTY_ASSIGNED_CLIENTS}
        expanded={expanded}
        clientsById={clientsById}
        // 收起的卡片收到稳定空值：节点搜索的每次击键只重渲染展开的那一张。
        visibleClients={expanded ? visibleClients : EMPTY_ADMIN_CLIENTS}
        assignedTaskByClientUuid={assignedTaskByClientUuid}
        nodeSearch={expanded ? nodeSearch : ""}
        onNodeSearch={setNodeSearch}
        onToggleExpand={toggleExpanded}
        onPatchBindings={onPatchBindings}
      />
    );
  });
}
