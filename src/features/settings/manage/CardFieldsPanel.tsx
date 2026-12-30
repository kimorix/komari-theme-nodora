// 由 ThemeManage.tsx 拆出的设置分区。
import { InstancePanel } from "@/components/layout/InstancePanel";
import type { ThemeDraft, PatchDraft } from "./model";
import { ToggleRow } from "./ToggleRow";

export function CardFieldsPanel({ draft, patch }: { draft: ThemeDraft; patch: PatchDraft }) {
  return (
    <InstancePanel
      title="卡片显示项"
      description="选择要在节点卡片上显示的信息。"
    >
      <div className="tm-rows">
        <ToggleRow
          field="showTodayTrafficPopover"
          title="今日与昨日流量"
          desc="显示今日、昨日用量；点按流量读数查看分时与峰值。"
          checked={draft.showTodayTrafficPopover}
          onPatch={patch}
        />
        <ToggleRow
          field="showUptimeBadge"
          title="24h 可用率"
          desc="点按角标查看最近 24 小时的上报与丢包。"
          checked={draft.showUptimeBadge}
          onPatch={patch}
        />
        <ToggleRow
          field="showConnections"
          title="连接数（TCP / UDP）"
          desc="在首页总览，以及清爽、数据风格的卡片上显示。"
          checked={draft.showConnections}
          onPatch={patch}
        />
      </div>

      <fieldset className="mt-5 min-w-0">
        <legend className="text-body font-medium text-primary">
          小卡显示内容
          <span className="ml-2 text-caption font-normal text-tertiary">
            仅影响小卡，大卡始终全部显示
          </span>
        </legend>
        <div className="tm-rows">
          <ToggleRow
            field="compactShowTrafficTotal"
            title="累计流量"
            desc="历史累计的总用量。"
            checked={draft.compactShowTrafficTotal}
            onPatch={patch}
          />
          <ToggleRow
            field="compactShowBilling"
            title="费用到期"
            desc="续费价格与到期天数。"
            checked={draft.compactShowBilling}
            onPatch={patch}
          />
          <ToggleRow
            field="compactShowUptime"
            title="在线时间"
            desc="节点已持续在线的天数。"
            checked={draft.compactShowUptime}
            onPatch={patch}
          />
        </div>
      </fieldset>
    </InstancePanel>
  );
}
