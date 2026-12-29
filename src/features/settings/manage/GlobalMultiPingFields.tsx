import { clsx } from "clsx";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import type { PingTask } from "@/types/komari";

const taskLabel = (task: PingTask) => task.name || `任务 #${task.id}`;

interface TaskSlotSelectProps {
  slot: number;
  tasks: PingTask[];
  taskIds: number[];
  onChange: (slot: number, rawValue: string) => void;
}

function TaskSlotSelect({ slot, tasks, taskIds, onChange }: TaskSlotSelectProps) {
  const selectedTaskId = taskIds[slot];
  const selectedMissing =
    selectedTaskId != null && !tasks.some((task) => task.id === selectedTaskId);
  return (
    <label className="min-w-0">
      <span className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
        线路 {slot + 1}
      </span>
      <select
        value={selectedTaskId ?? ""}
        onChange={(event) => onChange(slot, event.target.value)}
        aria-label={`三网线路 ${slot + 1}`}
        className="surface-inset w-full px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none"
      >
        <option value="">选择 Ping 任务</option>
        {selectedMissing && (
          <option value={selectedTaskId}>任务 #{selectedTaskId}（当前不可用）</option>
        )}
        {tasks.map((task) => (
          <option
            key={task.id}
            value={task.id}
            disabled={task.id !== selectedTaskId && taskIds.includes(task.id)}
          >
            {taskLabel(task)}
          </option>
        ))}
      </select>
    </label>
  );
}

function describeGlobalTasks(invalid: boolean, autoFillUnavailable: boolean): string {
  if (autoFillUnavailable) {
    return "未能从 Ping 任务名识别出电信 / 联通 / 移动三条线路，未自动填充，请在上方手动选择三条任务。";
  }
  if (invalid) {
    return "请选满 3 个不同的 Ping 任务后再保存。";
  }
  return "未设置单独覆盖的服务器都会使用这三项任务。";
}

interface GlobalMultiPingFieldsProps {
  tasks: PingTask[];
  taskIds: number[];
  invalid: boolean;
  autoFillUnavailable: boolean;
  /** 逐台覆盖不足 3 条、读取时已被丢弃的服务器名。 */
  incompleteNodeNames: string[];
  onChange: (slot: number, rawValue: string) => void;
}

/** 三网模式的全局默认线路。 */
export function GlobalMultiPingFields({
  tasks,
  taskIds,
  invalid,
  autoFillUnavailable,
  incompleteNodeNames,
  onChange,
}: GlobalMultiPingFieldsProps) {
  return (
    <>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[12px] font-medium text-[var(--text-primary)]">全局默认线路</span>
        <span className="text-[11px] text-[var(--text-tertiary)]">按顺序显示在节点卡片中</span>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {Array.from({ length: HOMEPAGE_MULTI_PING_TASK_COUNT }, (_, slot) => (
          <TaskSlotSelect
            key={slot}
            slot={slot}
            tasks={tasks}
            taskIds={taskIds}
            onChange={onChange}
          />
        ))}
      </div>
      <p
        className={clsx(
          "mt-3 text-[11px] leading-relaxed",
          invalid ? "text-[var(--status-error)]" : "text-[var(--text-tertiary)]",
        )}
        role={invalid ? "alert" : undefined}
      >
        {describeGlobalTasks(invalid, autoFillUnavailable)}
      </p>
      {incompleteNodeNames.length > 0 && (
        <p
          className="mt-3 text-[11px] leading-relaxed text-[var(--status-error)]"
          role="alert"
        >
          以下服务器的逐台三网覆盖不完整（不足 3 条任务），
          {invalid
            ? "已被丢弃（全局任务配满 3 条后才按全局任务显示）："
            : "已被丢弃、改用全局任务："}
          {incompleteNodeNames.join("、")}。如需单独覆盖，请在下方“配置服务器探测点”里重新配满 3
          条任务。
        </p>
      )}
    </>
  );
}
