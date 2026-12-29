import { useMemo, useState, type ReactNode } from "react";
import { clsx } from "clsx";
import { InstancePanel } from "@/components/layout/InstancePanel";
import {
  findIncompleteHomepageMultiPingNodeTaskIds,
  HOMEPAGE_MULTI_PING_TASK_COUNT,
  matchCarrierPingTasks,
} from "@/features/ping/pingTasks";
import { GlobalMultiPingFields } from "./GlobalMultiPingFields";
import type { PatchDraft, ThemeDraft } from "./model";
import { MultiPingNodeConfigControl } from "./MultiPingNodeConfigControl";
import { TaskBindingList, TaskSearchBar } from "./TaskBindingList";
import type { AdminPingData } from "./useAdminPingData";
import { useMultiPingDraft } from "./useMultiPingDraft";
import type { UpdateDraft } from "./useThemeDraft";

interface SwitchFieldProps {
  title: string;
  description: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function SwitchField({ title, description, checked, disabled, onChange }: SwitchFieldProps) {
  return (
    <label className="flex items-start justify-between gap-4">
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-[var(--text-primary)]">{title}</span>
        <span className="mt-1 block text-[11px] leading-relaxed text-[var(--text-tertiary)]">
          {description}
        </span>
      </span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-500)]"
      />
    </label>
  );
}

function describePanelStatus(loading: boolean, multiPing: boolean, nodes: number, tasks: number) {
  if (loading) {
    return "载入中";
  }
  return multiPing ? `已覆盖 ${nodes} 台` : `${tasks} 个任务`;
}

interface LatencyPanelProps {
  draft: ThemeDraft;
  patch: PatchDraft;
  updateDraft: UpdateDraft;
  admin: AdminPingData;
  adminPingHref: string | undefined;
  /** 服务端存的逐台覆盖原值；不完整的条目在草稿里已被归一化丢弃，只能从这里点名。 */
  storedNodeTaskIds: unknown;
  configuredNodeCount: number;
  bindingSummary: string;
  multiPingInvalid: boolean;
  saving: boolean;
  saveError: string | null;
  saveDisabled: boolean;
  onSave: () => Promise<boolean>;
}

/** 08 延迟：三网模式、线路胶囊与单线路绑定。 */
export function LatencyPanel({
  draft,
  patch,
  updateDraft,
  admin,
  adminPingHref,
  storedNodeTaskIds,
  configuredNodeCount,
  bindingSummary,
  multiPingInvalid,
  saving,
  saveError,
  saveDisabled,
  onSave,
}: LatencyPanelProps) {
  const [taskSearch, setTaskSearch] = useState("");
  const { patchBindings, patchGlobalTask, patchNodeTaskIds, patchNodeLabels, patchNodeRoutes } =
    useMultiPingDraft(updateDraft);
  const { tasks, clients, tasksLoading, clientsLoading } = admin;
  const loading = tasksLoading || clientsLoading;
  const multiPing = draft.enableHomepageMultiPing;
  const enoughTasks = tasks.length >= HOMEPAGE_MULTI_PING_TASK_COUNT;
  const autoFillUnavailable =
    multiPing &&
    draft.homepageMultiPingTaskIds.length === 0 &&
    !tasksLoading &&
    enoughTasks &&
    matchCarrierPingTasks(tasks) == null;

  const incompleteNodeNames = useMemo(() => {
    const nameByUuid = new Map(clients.map((client) => [client.uuid, client.name]));
    return findIncompleteHomepageMultiPingNodeTaskIds(storedNodeTaskIds).map(
      (uuid) => nameByUuid.get(uuid) || uuid,
    );
  }, [storedNodeTaskIds, clients]);

  const nodeConfigProps = {
    clients,
    tasks,
    globalTaskIds: draft.homepageMultiPingTaskIds,
    nodeTaskIds: draft.homepageMultiPingNodeTaskIds,
    nodeLabels: draft.homepageMultiPingNodeLabels,
    nodeRoutes: draft.multiPingNodeRoutes,
    configuredNodeCount,
    saving,
    saveError,
    saveDisabled,
    onChange: patchNodeTaskIds,
    onLabelsChange: patchNodeLabels,
    onRoutesChange: patchNodeRoutes,
    onSave,
  };

  return (
    <InstancePanel
      kicker={
        <>
          <span className="instance-panel-kicker-num">08</span>延迟
        </>
      }
      title="主页延迟检测"
      description={
        <>
          单线路模式为每个节点绑定一项 Ping 任务；开启三网模式后，大卡片和小卡片默认展示三项全局任务，也可以为每台服务器单独覆盖探测点。线路名称默认用 Ping 任务名，也可以在按服务器覆盖里为某台服务器单独改名（留空则继续用任务名）。迷你卡片与列表仍显示节点的单线路绑定。{" "}
          如果当前还没有可用任务，请先前往{" "}
          <a href={adminPingHref} className="theme-manage-inline-link">
            后台 Ping 管理
          </a>{" "}
          创建任务，再回来完成绑定。
        </>
      }
      aside={
        <div className="text-[11px] text-[var(--text-tertiary)]">
          {describePanelStatus(loading, multiPing, configuredNodeCount, tasks.length)}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div
          className={clsx(
            "surface-inset px-4 py-4",
            multiPing && "border-[color-mix(in_srgb,var(--accent-500)_32%,var(--hairline))]",
          )}
        >
          <SwitchField
            title="开启三网模式"
            description="大卡片和小卡片使用三网延迟；未单独配置的服务器继承下面的全局默认线路。"
            checked={multiPing}
            disabled={!multiPing && !tasksLoading && !enoughTasks}
            onChange={(checked) => patch("enableHomepageMultiPing", checked)}
          />
          {multiPing && (
            <div className="mt-4 border-t border-[var(--hairline)] pt-4">
              <GlobalMultiPingFields
                tasks={tasks}
                taskIds={draft.homepageMultiPingTaskIds}
                invalid={multiPingInvalid}
                autoFillUnavailable={autoFillUnavailable}
                incompleteNodeNames={incompleteNodeNames}
                onChange={patchGlobalTask}
              />
              <MultiPingNodeConfigControl
                {...nodeConfigProps}
                disabled={multiPingInvalid || loading}
              />
            </div>
          )}
        </div>

        <TaskSearchBar value={taskSearch} summary={bindingSummary} onChange={setTaskSearch} />

        <div className="surface-inset px-4 py-4">
          <SwitchField
            title="显示三网线路"
            description={
              <>
                大卡片和小卡片 V4 / V6 旁的电信 / 联通 / 移动路线胶囊（卡片只显示回程，如“电｜CN2 GIA”；配了不同去程时胶囊右上角有个小圆点，完整去程在悬停与详情页）。与三网延迟互不依赖，默认开启。
                {multiPing ? "手动填写在上方“配置服务器探测点”里。" : ""}
              </>
            }
            checked={draft.showCarrierRoutes}
            onChange={(checked) => patch("showCarrierRoutes", checked)}
          />
          {draft.showCarrierRoutes && !multiPing && (
            <MultiPingNodeConfigControl {...nodeConfigProps} routesOnly disabled={clientsLoading} />
          )}
        </div>

        {multiPing && (
          <div className="text-[11px] text-[var(--text-tertiary)]">
            下方单线路绑定继续用于迷你卡片和列表；大卡片与小卡片使用上方三项任务。
          </div>
        )}

        <TaskBindingList
          tasks={tasks}
          clients={clients}
          loading={loading}
          search={taskSearch}
          bindings={draft.homepagePingBindings}
          adminPingHref={adminPingHref}
          onPatchBindings={patchBindings}
        />
      </div>
    </InstancePanel>
  );
}
