// 由 ThemeManage.tsx 拆出（v1.7.0 纯重构，行为不变）。
import {
  memo,
  useCallback,
  useState,
} from "react";
import { SlidersHorizontal } from "lucide-react";
import { MultiPingNodeConfigPanel } from "@/features/settings/MultiPingNodeConfigPanel";
import type { AdminClient, PingTask } from "@/types/komari";
import { type MultiPingNodeRoutes } from "@/features/ping/carrierRoutes";
import {
  type HomepageMultiPingNodeLabels,
  type HomepageMultiPingNodeTaskIds,
} from "@/features/ping/pingTasks";

// 弹窗开关留在这个小组件内，打开面板时不再让整个设置页跟着重渲染。
export const MultiPingNodeConfigControl = memo(function MultiPingNodeConfigControl({
  clients,
  tasks,
  globalTaskIds,
  nodeTaskIds,
  nodeLabels,
  nodeRoutes,
  configuredNodeCount,
  disabled,
  saving,
  saveDisabled,
  saveError,
  onChange,
  onLabelsChange,
  onRoutesChange,
  onSave,
  routesOnly = false,
}: {
  clients: AdminClient[];
  tasks: PingTask[];
  globalTaskIds: number[];
  nodeTaskIds: HomepageMultiPingNodeTaskIds;
  nodeLabels: HomepageMultiPingNodeLabels;
  nodeRoutes: MultiPingNodeRoutes;
  configuredNodeCount: number;
  disabled: boolean;
  saving: boolean;
  saveDisabled: boolean;
  saveError: string | null;
  onChange: (next: HomepageMultiPingNodeTaskIds) => void;
  onLabelsChange: (next: HomepageMultiPingNodeLabels) => void;
  onRoutesChange: (next: MultiPingNodeRoutes) => void;
  onSave: () => Promise<boolean>;
  routesOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const routeCount = Object.keys(nodeRoutes).length;
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hairline)] pt-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-primary)]">
            <SlidersHorizontal size={14} />
            {routesOnly ? "按服务器填写路线" : "按服务器覆盖"}
          </div>
          <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
            {routesOnly
              ? `已手动填写 ${routeCount} / ${clients.length} 台，其余自动识别`
              : `已单独配置 ${configuredNodeCount} / ${clients.length} 台服务器`}
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
          className="theme-manage-button is-compact"
        >
          <SlidersHorizontal size={13} />
          {routesOnly ? "配置线路" : "配置服务器探测点"}
        </button>
      </div>

      {open && (
        <MultiPingNodeConfigPanel
          open
          clients={clients}
          tasks={tasks}
          globalTaskIds={globalTaskIds}
          nodeTaskIds={nodeTaskIds}
          nodeLabels={nodeLabels}
          nodeRoutes={nodeRoutes}
          saving={saving}
          saveDisabled={saveDisabled}
          saveError={saveError}
          onChange={onChange}
          onLabelsChange={onLabelsChange}
          onRoutesChange={onRoutesChange}
          onClose={close}
          onSave={onSave}
          routesOnly={routesOnly}
        />
      )}
    </>
  );
});
