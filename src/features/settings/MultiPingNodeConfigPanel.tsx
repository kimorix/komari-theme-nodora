import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import { ThemeConfigSaveFooter } from "./ThemeConfigSaveFooter";
import { Flag } from "@/components/ui/Flag";
import type { AdminClient, PingTask } from "@/types/komari";
import {
  createHomepageMultiPingTaskOverride,
  HOMEPAGE_MULTI_PING_TASK_COUNT,
  type HomepageMultiPingNodeLabels,
  type HomepageMultiPingNodeTaskIds,
} from "@/features/ping/pingTasks";
import { CARRIERS, OUTBOUND_SLOT_OFFSET, type MultiPingNodeRoutes } from "@/features/ping/carrierRoutes";
import { lockBodyScroll } from "@/utils/scrollLock";
import { RouteField } from "./RouteLineSelect";
import { isImeKeyEvent } from "@/utils/ime";

type NodeFilter = "all" | "custom" | "default";
type TaskClientsById = Map<number, ReadonlySet<string>>;

const NODE_ROW_HEIGHT = 64;
const NODE_LIST_WINDOW_SIZE = 16;
const NODE_LIST_OVERSCAN = 3;
const EMPTY_TASK_IDS: number[] = [];

interface MultiPingNodeConfigPanelProps {
  open: boolean;
  clients: AdminClient[];
  tasks: PingTask[];
  globalTaskIds: number[];
  nodeTaskIds: HomepageMultiPingNodeTaskIds;
  nodeLabels: HomepageMultiPingNodeLabels;
  nodeRoutes: MultiPingNodeRoutes;
  saving: boolean;
  saveDisabled: boolean;
  saveError: string | null;
  onChange: (next: HomepageMultiPingNodeTaskIds) => void;
  onLabelsChange: (next: HomepageMultiPingNodeLabels) => void;
  onRoutesChange: (next: MultiPingNodeRoutes) => void;
  onClose: () => void;
  onSave: () => Promise<boolean>;
  /** 只编辑回程路线（三网延迟关闭、但路线显示开启时）：隐藏探测点 / 显示名部分。 */
  routesOnly?: boolean;
}

function taskLabel(taskId: number, tasksById: Map<number, PingTask>) {
  return tasksById.get(taskId)?.name || `任务 #${taskId}`;
}

function taskSupportsClient(
  taskId: number,
  clientUuid: string,
  taskClientsById: TaskClientsById,
) {
  return taskClientsById.get(taskId)?.has(clientUuid) === true;
}

function invalidTaskIds(
  taskIds: number[],
  clientUuid: string,
  taskClientsById: TaskClientsById,
) {
  return taskIds.filter(
    (taskId) => !taskSupportsClient(taskId, clientUuid, taskClientsById),
  );
}

export function MultiPingNodeConfigPanel({
  open,
  clients,
  tasks,
  globalTaskIds,
  nodeTaskIds,
  nodeLabels,
  nodeRoutes,
  saving,
  saveDisabled,
  saveError,
  onChange,
  onLabelsChange,
  onRoutesChange,
  onClose,
  onSave,
  routesOnly = false,
}: MultiPingNodeConfigPanelProps) {
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [filter, setFilter] = useState<NodeFilter>("all");
  const [selectedUuid, setSelectedUuid] = useState(() => clients[0]?.uuid ?? "");
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);
  const [firstVisibleNodeIndex, setFirstVisibleNodeIndex] = useState(0);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const nodeListRef = useRef<HTMLDivElement>(null);

  const tasksById = useMemo(
    () => new Map(tasks.map((task) => [task.id, task])),
    [tasks],
  );
  const taskClientsById = useMemo<TaskClientsById>(
    () => new Map(tasks.map((task) => [task.id, new Set(task.clients)])),
    [tasks],
  );
  const groups = useMemo(
    () =>
      Array.from(
        new Set(clients.map((client) => String(client.group || "").trim()).filter(Boolean)),
      ).sort((left, right) => left.localeCompare(right)),
    [clients],
  );
  const customCount = useMemo(
    () => clients.filter((client) => nodeTaskIds[client.uuid]).length,
    [clients, nodeTaskIds],
  );
  const invalidTaskIdsByClient = useMemo(() => {
    const next = new Map<string, number[]>();
    clients.forEach((client) => {
      const taskIds = nodeTaskIds[client.uuid] ?? globalTaskIds;
      const invalidIds = invalidTaskIds(taskIds, client.uuid, taskClientsById);
      if (invalidIds.length > 0) {
        next.set(client.uuid, invalidIds);
      }
    });
    return next;
  }, [clients, globalTaskIds, nodeTaskIds, taskClientsById]);
  const invalidClientCount = invalidTaskIdsByClient.size;
  const filteredClients = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return clients.filter((client) => {
      const isCustom = Boolean(nodeTaskIds[client.uuid]);
      if (filter === "custom" && !isCustom) {
        return false;
      }
      if (filter === "default" && isCustom) {
        return false;
      }
      if (group && String(client.group || "").trim() !== group) {
        return false;
      }
      if (!keyword) {
        return true;
      }
      return [client.name, client.uuid, client.group, client.region].some((value) =>
        String(value || "").toLowerCase().includes(keyword),
      );
    });
  }, [clients, filter, group, nodeTaskIds, search]);
  const selectedClient = useMemo(
    () =>
      filteredClients.find((client) => client.uuid === selectedUuid) ??
      filteredClients[0],
    [filteredClients, selectedUuid],
  );
  const selectedTaskIds = selectedClient ? nodeTaskIds[selectedClient.uuid] : undefined;
  const selectedLabels = selectedClient ? nodeLabels[selectedClient.uuid] : undefined;
  const selectedRoutes = selectedClient ? nodeRoutes[selectedClient.uuid] : undefined;
  const effectiveTaskIds = selectedTaskIds ?? globalTaskIds;
  const outboundConfiguredCount = (selectedRoutes ?? [])
    .slice(OUTBOUND_SLOT_OFFSET)
    .filter((route) => route.trim() !== "").length;
  const selectedInvalidTaskIds = selectedClient
    ? (invalidTaskIdsByClient.get(selectedClient.uuid) ?? EMPTY_TASK_IDS)
    : EMPTY_TASK_IDS;
  const canEnableOverride = tasks.length >= HOMEPAGE_MULTI_PING_TASK_COUNT;
  const nodeWindowStart = Math.max(
    0,
    Math.min(
      firstVisibleNodeIndex - NODE_LIST_OVERSCAN,
      Math.max(0, filteredClients.length - NODE_LIST_WINDOW_SIZE),
    ),
  );
  const visibleNodeWindow = filteredClients.slice(
    nodeWindowStart,
    Math.min(
      filteredClients.length,
      nodeWindowStart + NODE_LIST_WINDOW_SIZE + NODE_LIST_OVERSCAN * 2,
    ),
  );

  // onClose 用 ref 存：锁只在 open 变化时走，父组件重渲染不触发反复加锁/解锁。
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    const unlock = lockBodyScroll();
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isImeKeyEvent(event)) {
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      unlock();
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const nextUuid = selectedClient?.uuid ?? "";
    if (nextUuid !== selectedUuid) {
      setSelectedUuid(nextUuid);
    }
  }, [open, selectedClient?.uuid, selectedUuid]);

  useEffect(() => {
    setFirstVisibleNodeIndex(0);
    if (nodeListRef.current) {
      nodeListRef.current.scrollTop = 0;
    }
  }, [filter, group, search]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const selectClient = (uuid: string) => {
    setSelectedUuid(uuid);
    setMobileEditorOpen(true);
  };
  const enableOverride = () => {
    if (!selectedClient || !canEnableOverride) {
      return;
    }
    const nextTaskIds = createHomepageMultiPingTaskOverride(
      selectedTaskIds,
      globalTaskIds,
      tasks.map((task) => task.id),
    );
    if (!nextTaskIds) {
      return;
    }
    onChange({
      ...nodeTaskIds,
      [selectedClient.uuid]: nextTaskIds,
    });
  };
  const clearOverride = () => {
    if (!selectedClient || !nodeTaskIds[selectedClient.uuid]) {
      return;
    }
    const next = { ...nodeTaskIds };
    delete next[selectedClient.uuid];
    onChange(next);
  };
  const patchTask = (slot: number, rawValue: string) => {
    if (!selectedClient || !selectedTaskIds || rawValue === "") {
      return;
    }
    const nextTaskIds = [...selectedTaskIds];
    const nextTaskId = Number(rawValue);
    const previousTaskId = nextTaskIds[slot];
    const occupiedSlot = nextTaskIds.indexOf(nextTaskId);
    nextTaskIds[slot] = nextTaskId;
    if (occupiedSlot >= 0 && occupiedSlot !== slot && previousTaskId != null) {
      nextTaskIds[occupiedSlot] = previousTaskId;
    }
    onChange({ ...nodeTaskIds, [selectedClient.uuid]: nextTaskIds });
  };
  // 显示名与探测点分开记:只改名、不换任务也可以;全留空时由管理页归一化丢掉该条。
  const patchLabel = (slot: number, value: string) => {
    if (!selectedClient) {
      return;
    }
    const nextLabels = [...(selectedLabels ?? ["", "", ""])];
    nextLabels[slot] = value;
    onLabelsChange({ ...nodeLabels, [selectedClient.uuid]: nextLabels });
  };
  // 路线按运营商、按方向单独生效:留空 = 自动识别;全留空时由管理页丢掉该条。
  const patchRoute = (slot: number, value: string) => {
    if (!selectedClient) {
      return;
    }
    // 六项:前三回程、后三去程;旧数据只有三项时补齐。
    const nextRoutes = Array.from(
      { length: OUTBOUND_SLOT_OFFSET * 2 },
      (_, index) => selectedRoutes?.[index] ?? "",
    );
    nextRoutes[slot] = value;
    onRoutesChange({ ...nodeRoutes, [selectedClient.uuid]: nextRoutes });
  };

  return createPortal(
    <div className="multi-ping-config-backdrop" onMouseDown={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="multi-ping-config-title"
        className="multi-ping-config-panel"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="multi-ping-config-header">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--text-tertiary)]">
              <SlidersHorizontal size={14} />
              {routesOnly ? "三网线路" : "三网延迟"}
            </div>
            <h2
              id="multi-ping-config-title"
              className="mt-1 text-[19px] font-semibold text-[var(--text-primary)]"
            >
              {routesOnly ? "按服务器配置去程 / 回程" : "按服务器配置探测点"}
            </h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]" hidden={routesOnly}>
              已单独配置 {customCount} / {clients.length} 台，其余继承全局默认
              {invalidClientCount > 0
                ? `，${invalidClientCount} 台含未绑定探测点。`
                : "。"}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="multi-ping-config-icon-button"
            aria-label="关闭配置面板"
            title="关闭"
          >
            <X size={18} />
          </button>
        </header>

        <div className="multi-ping-config-body">
          <aside
            className={clsx(
              "multi-ping-config-sidebar",
              mobileEditorOpen && "is-mobile-hidden",
            )}
          >
            <div className="multi-ping-config-sidebar-tools">
              <label className="surface-inset flex items-center gap-2 px-3 py-2">
                <Search size={14} className="text-[var(--text-tertiary)]" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="搜索服务器 / UUID / 地区"
                  aria-label="搜索服务器"
                  className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--text-tertiary)]"
                />
              </label>

              <div className="multi-ping-config-filters" aria-label="配置状态筛选">
                {(
                  [
                    ["all", `全部 ${clients.length}`],
                    ["custom", `已覆盖 ${customCount}`],
                    ["default", `继承 ${clients.length - customCount}`],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                    className={clsx(filter === value && "is-active")}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <select
                value={group}
                onChange={(event) => setGroup(event.target.value)}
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

            <div
              ref={nodeListRef}
              className="multi-ping-config-node-list"
              onScroll={(event) => {
                const nextIndex = Math.floor(
                  event.currentTarget.scrollTop / NODE_ROW_HEIGHT,
                );
                setFirstVisibleNodeIndex((current) =>
                  current === nextIndex ? current : nextIndex,
                );
              }}
            >
              <div
                className="multi-ping-config-node-list-window"
                style={{ height: filteredClients.length * NODE_ROW_HEIGHT }}
              >
                {visibleNodeWindow.map((client, windowIndex) => {
                  const clientIndex = nodeWindowStart + windowIndex;
                  const override = nodeTaskIds[client.uuid];
                  const invalidIds =
                    invalidTaskIdsByClient.get(client.uuid) ?? EMPTY_TASK_IDS;
                  const active = selectedClient?.uuid === client.uuid;
                  return (
                    <button
                      key={client.uuid}
                      type="button"
                      onClick={() => selectClient(client.uuid)}
                      className={clsx("multi-ping-config-node", active && "is-active")}
                      style={{ transform: `translateY(${clientIndex * NODE_ROW_HEIGHT}px)` }}
                      aria-posinset={clientIndex + 1}
                      aria-setsize={filteredClients.length}
                    >
                      <Flag region={client.region} size={15} />
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {client.name || client.uuid}
                        </span>
                        <span className="mt-1 block truncate text-[11px] text-[var(--text-tertiary)]">
                          {override
                            ? override
                                .map((taskId) => taskLabel(taskId, tasksById))
                                .join(" · ")
                            : [client.group, client.region]
                                .filter(Boolean)
                                .join(" · ") || "继承全局默认"}
                        </span>
                      </span>
                      {invalidIds.length > 0 ? (
                        <span
                          className="multi-ping-config-status is-warning"
                          title={`${invalidIds.map((taskId) => taskLabel(taskId, tasksById)).join("、")} 未在后台绑定此服务器`}
                        >
                          <AlertTriangle size={12} />
                          未绑定
                        </span>
                      ) : override ? (
                        <span className="multi-ping-config-status" title="已单独配置">
                          <Check size={12} />
                          已覆盖
                        </span>
                      ) : (
                        <ChevronRight
                          size={15}
                          className="text-[var(--text-tertiary)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              {filteredClients.length === 0 && (
                <div className="px-4 py-8 text-center text-[12px] text-[var(--text-tertiary)]">
                  没有匹配的服务器。
                </div>
              )}
            </div>
          </aside>

          <main
            className={clsx(
              "multi-ping-config-editor",
              mobileEditorOpen && "is-mobile-open",
            )}
          >
            {selectedClient ? (
              <>
                <div className="multi-ping-config-editor-head">
                  <button
                    type="button"
                    onClick={() => setMobileEditorOpen(false)}
                    className="multi-ping-config-mobile-back"
                  >
                    <ArrowLeft size={15} />
                    服务器列表
                  </button>
                  <div className="flex items-start gap-3">
                    <Flag region={selectedClient.region} size={20} />
                    <div className="min-w-0">
                      <h3 className="truncate text-[17px] font-semibold text-[var(--text-primary)]">
                        {selectedClient.name || selectedClient.uuid}
                      </h3>
                      <p className="mt-1 break-all text-[11px] text-[var(--text-tertiary)]">
                        {[selectedClient.group, selectedClient.region, selectedClient.uuid]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="multi-ping-config-editor-content">
                  {!routesOnly && (
                  <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-medium text-[var(--text-primary)]">
                        探测点来源
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                        覆盖只影响当前服务器，并保留线路顺序。
                      </p>
                    </div>
                    <div className="multi-ping-config-mode" aria-label="探测点来源">
                      <button
                        type="button"
                        aria-pressed={!selectedTaskIds}
                        onClick={clearOverride}
                        className={clsx(!selectedTaskIds && "is-active")}
                      >
                        继承默认
                      </button>
                      <button
                        type="button"
                        aria-pressed={Boolean(selectedTaskIds)}
                        disabled={!canEnableOverride}
                        onClick={enableOverride}
                        className={clsx(selectedTaskIds && "is-active")}
                        title={
                          canEnableOverride
                            ? "为当前服务器单独选择探测点"
                            : "当前可用的 Ping 任务不足 3 个"
                        }
                      >
                        单独配置
                      </button>
                    </div>
                  </div>

                  {selectedInvalidTaskIds.length > 0 && (
                    <div className="multi-ping-config-warning" role="status">
                      <AlertTriangle size={16} />
                      <div>
                        <strong>
                          后台未绑定探测点
                        </strong>
                        <span>
                          {selectedInvalidTaskIds
                            .map((taskId) => taskLabel(taskId, tasksById))
                            .join("、")} 未在 Komari 后台绑定到此服务器。以上线路不会生成延迟；仍可改用单独配置并在下方更换探测点。
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="multi-ping-config-lines">
                    {Array.from(
                      { length: HOMEPAGE_MULTI_PING_TASK_COUNT },
                      (_, slot) => {
                        const selectedTaskId = effectiveTaskIds[slot];
                        const selectedTaskSupported =
                          selectedTaskId != null &&
                          taskSupportsClient(
                            selectedTaskId,
                            selectedClient.uuid,
                            taskClientsById,
                          );
                        return (
                          <div
                            key={slot}
                            className={clsx(
                              "multi-ping-config-line",
                              selectedTaskId != null && !selectedTaskSupported && "is-invalid",
                            )}
                          >
                            <span className="multi-ping-config-line-number">{slot + 1}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                                线路 {slot + 1}
                              </span>
                              {selectedTaskIds ? (
                                <select
                                  value={selectedTaskId ?? ""}
                                  onChange={(event) => patchTask(slot, event.target.value)}
                                  aria-label={`${selectedClient.name} 线路 ${slot + 1}`}
                                  className="surface-inset mt-1.5 w-full px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none"
                                >
                                  {selectedTaskId != null && !tasksById.has(selectedTaskId) && (
                                    <option value={selectedTaskId} disabled>
                                      {taskLabel(selectedTaskId, tasksById)}（当前不可用）
                                    </option>
                                  )}
                                  {tasks.map((task) => (
                                    <option
                                      key={task.id}
                                      value={task.id}
                                    >
                                      {task.name || `任务 #${task.id}`}
                                      {!taskSupportsClient(
                                        task.id,
                                        selectedClient.uuid,
                                        taskClientsById,
                                      ) && "（后台未绑定）"}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="mt-1.5 flex min-w-0 items-center gap-2 text-[13px] text-[var(--text-primary)]">
                                  <span className="truncate">
                                    {selectedTaskId != null
                                      ? taskLabel(selectedTaskId, tasksById)
                                      : "尚未设置全局默认"}
                                  </span>
                                  {selectedTaskId != null && !selectedTaskSupported && (
                                    <span className="multi-ping-config-inline-warning">未绑定</span>
                                  )}
                                </span>
                              )}
                              <input
                                type="text"
                                value={selectedLabels?.[slot] ?? ""}
                                placeholder={
                                  selectedTaskId != null
                                    ? `显示名（默认：${taskLabel(selectedTaskId, tasksById)}）`
                                    : "显示名（默认用任务名）"
                                }
                                onChange={(event) => patchLabel(slot, event.target.value)}
                                onBlur={(event) => {
                                  const trimmed = event.target.value.trim();
                                  if (trimmed !== event.target.value) {
                                    patchLabel(slot, trimmed);
                                  }
                                }}
                                aria-label={`${selectedClient.name} 线路 ${slot + 1} 显示名`}
                                className="surface-inset mt-1.5 w-full px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none"
                              />
                            </span>
                          </div>
                        );
                      },
                    )}
                  </div>
                  <p className="mt-3 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                    显示名只改卡片上这条线的名字，不改 Komari 后台的任务名；留空则继续用任务名。
                  </p>

                  {selectedTaskIds && (
                    <button
                      type="button"
                      onClick={clearOverride}
                      className="theme-manage-button is-compact"
                    >
                      <RotateCcw size={13} />
                      恢复全局默认
                    </button>
                  )}
                  </>
                  )}

                  <div className="multi-ping-config-routes">
                    <div className="multi-ping-config-routes-head">
                      <span className="text-[13px] font-medium text-[var(--text-primary)]">
                        三网线路
                      </span>
                      <span className="multi-ping-config-routes-node">{selectedClient.name}</span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                      显示在卡片 V4 / V6 旁，卡片只显示回程。三个栏位共用全量线路表,可跨运营商选择;选自动识别则从节点标签、公开备注自动识别;选其他则不展示该运营商。
                    </p>
                    <div className="route-field-group">
                      <div className="route-field-group-title">回程</div>
                      <div className="route-field-list">
                        {CARRIERS.map(({ name }, slot) => (
                          <RouteField
                            key={name}
                            directionName={name}
                            value={selectedRoutes?.[slot] ?? ""}
                            onCommit={(next) => patchRoute(slot, next)}
                          />
                        ))}
                      </div>
                    </div>
                    {/* 去程放在回程下面、默认收起:多数人只看回程。key 按服务器,换服务器时重新收起。 */}
                    <details key={selectedClient.uuid} className="route-field-group route-field-collapse">
                      <summary className="route-field-group-title">
                        <ChevronRight size={13} className="route-field-collapse-icon" aria-hidden />
                        去程（可选）
                        {outboundConfiguredCount > 0 && (
                          <span className="route-field-collapse-count">已填 {outboundConfiguredCount}</span>
                        )}
                      </summary>
                      <p className="route-field-collapse-hint">
                        多数人只看回程；去程仅在详情与悬停中显示。自动识别认标签 / 备注里的「去程CN2 GIA」。
                      </p>
                      <div className="route-field-list">
                        {CARRIERS.map(({ name }, slot) => (
                          <RouteField
                            key={name}
                            leg="out"
                            directionName={name}
                            value={selectedRoutes?.[slot + OUTBOUND_SLOT_OFFSET] ?? ""}
                            onCommit={(next) => patchRoute(slot + OUTBOUND_SLOT_OFFSET, next)}
                          />
                        ))}
                      </div>
                    </details>
                    <p className="multi-ping-config-routes-foot">
                      回程主线决定卡片上的颜色与等级；去程与回程不同时胶囊右上角有个小圆点，转接只在悬停与详情里显示
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex min-h-[18rem] items-center justify-center text-[13px] text-[var(--text-tertiary)]">
                选择一台服务器开始配置。
              </div>
            )}
          </main>
        </div>

        <ThemeConfigSaveFooter
          saving={saving}
          saveDisabled={saveDisabled}
          saveError={saveError}
          onClose={onClose}
          onSave={onSave}
        />
      </section>
    </div>,
    document.body,
  );
}
