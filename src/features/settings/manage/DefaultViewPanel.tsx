import { InstancePanel } from "@/components/layout/InstancePanel";
import { VIEW_ICONS } from "@/features/nodes/toolbar/viewIcons";
import { DESKTOP_VIEW_MODES, MOBILE_VIEW_MODES, NODE_VIEWS, type NodeViewMode } from "@/types/nodeView";
import type { PatchDraft, ThemeDraft } from "./model";
import { CardStyleFields } from "./CardStyleFields";

interface ViewModeFieldProps {
  label: string;
  hint: string;
  options: readonly NodeViewMode[];
  value: NodeViewMode;
  onChange: (mode: NodeViewMode) => void;
}

function ViewModeField({ label, hint, options, value, onChange }: ViewModeFieldProps) {
  return (
    <div className="surface-inset flex min-w-0 flex-col gap-3 px-4 py-4">
      <div>
        <div className="text-body font-semibold text-primary">{label}</div>
        <div className="mt-1 text-caption text-tertiary">{hint}</div>
      </div>
      <div className="instance-segmented is-scrollable">
        {options.map((mode) => {
          const Icon = VIEW_ICONS[mode];
          return (
            <button
              key={mode}
              type="button"
              data-active={value === mode ? "true" : "false"}
              aria-pressed={value === mode}
              onClick={() => onChange(mode)}
              className="inline-flex items-center justify-center gap-2"
            >
              <Icon size={14} />
              <span>{NODE_VIEWS[mode].settingsLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 视图：桌面 / 移动端的默认卡片视图与卡片风格。 */
export function DefaultViewPanel({ draft, patch }: { draft: ThemeDraft; patch: PatchDraft }) {
  return (
    <InstancePanel
      title="默认卡片视图"
      description="分别设置桌面端与移动端的默认卡片视图；首页「布局」里的切换只影响当前设备。分栏仅桌面端提供，左边是节点列表、右边是选中节点的摘要，适合节点多时逐台巡检。"
    >
      <div className="grid gap-4 md:grid-cols-2">
        <ViewModeField
          label="桌面端默认"
          hint="适用于宽度大于 720px 的浏览器窗口。"
          options={DESKTOP_VIEW_MODES}
          value={draft.desktopNodeViewMode}
          onChange={(mode) => patch("desktopNodeViewMode", mode)}
        />
        <ViewModeField
          label="移动端默认"
          hint="适用于宽度小于等于 720px 的手机或窄屏窗口。"
          options={MOBILE_VIEW_MODES}
          value={draft.mobileNodeViewMode}
          onChange={(mode) => patch("mobileNodeViewMode", mode)}
        />
        <CardStyleFields draft={draft} patch={patch} />
      </div>
    </InstancePanel>
  );
}
