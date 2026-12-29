import { AlertTriangle, RotateCcw } from "lucide-react";
import { clsx } from "clsx";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import type { AdminClient } from "@/types/komari";
import type { NodeConfigActions, TaskDirectory } from "./nodeConfigModel";

interface NodeTaskEditorProps {
  client: AdminClient;
  /** 本机单独配置的探测点；没有则继承全局默认。 */
  overrideTaskIds: number[] | undefined;
  globalTaskIds: number[];
  invalidTaskIds: number[];
  labels: readonly string[] | undefined;
  directory: TaskDirectory;
  actions: NodeConfigActions;
}

/** 探测点来源、三条线各自的任务与显示名。 */
export function NodeTaskEditor({
  client,
  overrideTaskIds,
  globalTaskIds,
  invalidTaskIds,
  labels,
  directory,
  actions,
}: NodeTaskEditorProps) {
  const effectiveTaskIds = overrideTaskIds ?? globalTaskIds;
  return (
    <>
      <TaskSourceSwitch
        overridden={Boolean(overrideTaskIds)}
        canOverride={directory.tasks.length >= HOMEPAGE_MULTI_PING_TASK_COUNT}
        actions={actions}
      />
      {invalidTaskIds.length > 0 && (
        <div className="multi-ping-config-warning" role="status">
          <AlertTriangle size={16} />
          <div>
            <strong>后台未绑定探测点</strong>
            <span>
              {invalidTaskIds.map(directory.label).join("、")} 未在 Komari
              后台绑定到此服务器。以上线路不会生成延迟；仍可改用单独配置并在下方更换探测点。
            </span>
          </div>
        </div>
      )}

      <div className="multi-ping-config-lines">
        {Array.from({ length: HOMEPAGE_MULTI_PING_TASK_COUNT }, (_, slot) => (
          <TaskLine
            key={slot}
            slot={slot}
            client={client}
            taskId={effectiveTaskIds[slot]}
            editable={Boolean(overrideTaskIds)}
            label={labels?.[slot] ?? ""}
            directory={directory}
            actions={actions}
          />
        ))}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
        显示名只改卡片上这条线的名字，不改 Komari 后台的任务名；留空则继续用任务名。
      </p>

      {overrideTaskIds && (
        <button
          type="button"
          onClick={actions.clearOverride}
          className="theme-manage-button is-compact"
        >
          <RotateCcw size={13} />
          恢复全局默认
        </button>
      )}
    </>
  );
}

interface TaskSourceSwitchProps {
  overridden: boolean;
  canOverride: boolean;
  actions: NodeConfigActions;
}

function TaskSourceSwitch({ overridden, canOverride, actions }: TaskSourceSwitchProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="text-[13px] font-medium text-[var(--text-primary)]">探测点来源</div>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
          覆盖只影响当前服务器，并保留线路顺序。
        </p>
      </div>
      <div className="multi-ping-config-mode" aria-label="探测点来源">
        <button
          type="button"
          aria-pressed={!overridden}
          onClick={actions.clearOverride}
          className={clsx(!overridden && "is-active")}
        >
          继承默认
        </button>
        <button
          type="button"
          aria-pressed={overridden}
          disabled={!canOverride}
          onClick={actions.enableOverride}
          className={clsx(overridden && "is-active")}
          title={canOverride ? "为当前服务器单独选择探测点" : "当前可用的 Ping 任务不足 3 个"}
        >
          单独配置
        </button>
      </div>
    </div>
  );
}

interface TaskLineProps {
  slot: number;
  client: AdminClient;
  taskId: number | undefined;
  editable: boolean;
  label: string;
  directory: TaskDirectory;
  actions: NodeConfigActions;
}

function TaskLine({ slot, client, taskId, editable, label, directory, actions }: TaskLineProps) {
  const unbound = taskId != null && !directory.supports(taskId, client.uuid);
  const lineName = `${client.name} 线路 ${slot + 1}`;
  return (
    <div className={clsx("multi-ping-config-line", unbound && "is-invalid")}>
      <span className="multi-ping-config-line-number">{slot + 1}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
          线路 {slot + 1}
        </span>
        {editable ? (
          <TaskSelect
            ariaLabel={lineName}
            clientUuid={client.uuid}
            taskId={taskId}
            directory={directory}
            onSelect={(next) => actions.patchTask(slot, next)}
          />
        ) : (
          <span className="mt-1.5 flex min-w-0 items-center gap-2 text-[13px] text-[var(--text-primary)]">
            <span className="truncate">
              {taskId != null ? directory.label(taskId) : "尚未设置全局默认"}
            </span>
            {unbound && <span className="multi-ping-config-inline-warning">未绑定</span>}
          </span>
        )}
        <input
          type="text"
          value={label}
          placeholder={
            taskId != null ? `显示名（默认：${directory.label(taskId)}）` : "显示名（默认用任务名）"
          }
          onChange={(event) => actions.patchLabel(slot, event.target.value)}
          onBlur={(event) => {
            const trimmed = event.target.value.trim();
            if (trimmed !== event.target.value) {
              actions.patchLabel(slot, trimmed);
            }
          }}
          aria-label={`${lineName} 显示名`}
          className="surface-inset mt-1.5 w-full px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none"
        />
      </span>
    </div>
  );
}

interface TaskSelectProps {
  ariaLabel: string;
  clientUuid: string;
  taskId: number | undefined;
  directory: TaskDirectory;
  onSelect: (taskId: number) => void;
}

function TaskSelect({ ariaLabel, clientUuid, taskId, directory, onSelect }: TaskSelectProps) {
  return (
    <select
      value={taskId ?? ""}
      onChange={(event) => {
        if (event.target.value !== "") {
          onSelect(Number(event.target.value));
        }
      }}
      aria-label={ariaLabel}
      className="surface-inset mt-1.5 w-full px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none"
    >
      {taskId != null && !directory.has(taskId) && (
        <option value={taskId} disabled>
          {directory.label(taskId)}（当前不可用）
        </option>
      )}
      {directory.tasks.map((task) => (
        <option key={task.id} value={task.id}>
          {directory.label(task.id)}
          {!directory.supports(task.id, clientUuid) && "（后台未绑定）"}
        </option>
      ))}
    </select>
  );
}
