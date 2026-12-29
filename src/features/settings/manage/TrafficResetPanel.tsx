import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { InstancePanel } from "@/components/layout/InstancePanel";
import { TrafficResetConfigPanel } from "@/features/settings/TrafficResetConfigPanel";
import type { AdminClient } from "@/types/komari";
import type { PatchDraft, ThemeDraft } from "./model";

interface TrafficResetPanelProps {
  clients: AdminClient[];
  disabled: boolean;
  days: ThemeDraft["trafficResetDays"];
  now: number;
  saving: boolean;
  saveDisabled: boolean;
  saveError: string | null;
  patch: PatchDraft;
  onSave: () => Promise<boolean>;
}

/** 按服务器设置每月流量重置日。 */
export function TrafficResetPanel({
  clients,
  disabled,
  days,
  now,
  saving,
  saveDisabled,
  saveError,
  patch,
  onSave,
}: TrafficResetPanelProps) {
  const [open, setOpen] = useState(false);
  const customizedCount = clients.filter((client) => days[client.uuid] != null).length;
  return (
    <InstancePanel
      title="流量重置日"
      description="按服务器设置每月重置日，未自定义的服务器继续按账单到期日推算。"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[13px] text-[var(--text-secondary)]">
          已自定义 {customizedCount} 台，其余跟随账单日
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
          className="theme-manage-button"
        >
          <SlidersHorizontal size={14} />
          配置重置日
        </button>
      </div>
      {open && (
        <TrafficResetConfigPanel
          clients={clients}
          days={days}
          now={now}
          saving={saving}
          saveDisabled={saveDisabled}
          saveError={saveError}
          onChange={(next) => patch("trafficResetDays", next)}
          onClose={() => setOpen(false)}
          onSave={onSave}
        />
      )}
    </InstancePanel>
  );
}
