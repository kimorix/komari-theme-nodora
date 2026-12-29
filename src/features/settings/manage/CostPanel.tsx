// 由 ThemeManage.tsx 拆出的设置分区（v1.7.0 纯重构，行为不变）。
import {
  CircleDollarSign,
} from "lucide-react";
import {
  InstancePanel,
} from "@/components/layout/InstancePanel";
import {
  DEFAULT_THEME_SETTINGS,
} from "@/features/settings/themeSettings";
import {
  type ThemeDraft,
  type PatchDraft,
} from "./model";
import { ToggleRow } from "./ToggleRow";

export function CostPanel({
  draft,
  patch,
  draftCostRateApiUrlInvalid,
}: {
  draft: ThemeDraft;
  patch: PatchDraft;
  draftCostRateApiUrlInvalid: boolean;
}) {
  return (
    <InstancePanel
      kicker={<><span className="instance-panel-kicker-num">06</span>花费</>}
      title="服务器花费"
      description="资产统计页（/assets）使用实时汇率计算年化总支出、月均支出与剩余价值；忽略列表中的节点不会计入费用。资产页入口关闭时，直接访问资产页也会跳回首页。"
      aside={<CircleDollarSign size={16} />}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
        <div className="flex flex-col gap-3">
          <ToggleRow
            field="showCostsToGuests"
            title="向未登录访客公开费用"
            desc="关闭后，续费价格、资产统计和价格排序仅登录管理员可见；到期时间仍正常显示。"
            checked={draft.showCostsToGuests}
            onPatch={patch}
          />
          <ToggleRow
            field="showCostSummary"
            title="启用资产页"
            desc="关闭后隐藏入口，直接访问资产页也会返回首页。"
            checked={draft.showCostSummary}
            onPatch={patch}
          />
          <label className="flex flex-col gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              实时汇率接口
            </span>
            <input
              value={draft.costRateApiUrl}
              onChange={(event) => patch("costRateApiUrl", event.target.value)}
              placeholder={DEFAULT_THEME_SETTINGS.costRateApiUrl}
              aria-invalid={draftCostRateApiUrlInvalid}
              className="surface-inset w-full px-3 py-2 text-[13px] outline-none"
            />
            {draftCostRateApiUrlInvalid && (
              <span className="text-[12px] text-[var(--status-offline)]">
                请输入 http(s) 链接，保存后将回退默认接口
              </span>
            )}
          </label>
        </div>
        <label className="flex min-w-0 flex-col gap-2">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
            忽略计费节点
          </span>
          <textarea
            value={draft.costIgnoredText}
            onChange={(event) => patch("costIgnoredText", event.target.value)}
            placeholder="每行一个节点名称 / UUID，也可以用逗号分隔"
            className="surface-inset min-h-[112px] w-full resize-y px-3 py-2 text-[13px] outline-none"
          />
        </label>
      </div>
    </InstancePanel>
  );
}
