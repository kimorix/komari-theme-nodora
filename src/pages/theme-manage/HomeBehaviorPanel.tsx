// 由 ThemeManage.tsx 拆出的设置分区（v1.7.0 纯重构，行为不变）。
import { ListFilter } from "lucide-react";
import { InstancePanel } from "@/components/instance/InstancePanel";
import { type ThemeDraft, type PatchDraft } from "./model";
import { ToggleRow } from "./ToggleRow";

export function HomeBehaviorPanel({ draft, patch }: { draft: ThemeDraft; patch: PatchDraft }) {
  return (
    <InstancePanel
      kicker={
        <>
          <span className="instance-panel-kicker-num">03</span>首页
        </>
      }
      title="首页巡检"
      description="选择首页可见的内容与入口。"
      aside={<ListFilter size={16} />}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <ToggleRow
          field="showHomeOverview"
          title="显示顶部总览"
          desc="展示健康度、流量趋势与资源用量。"
          checked={draft.showHomeOverview}
          onPatch={patch}
        />
        <ToggleRow
          field="showGroupTabs"
          title="显示分组筛选"
          desc="根据后端节点分组生成首页 Tab。"
          checked={draft.showGroupTabs}
          onPatch={patch}
        />
        <ToggleRow
          field="showRegionBar"
          title="显示地区筛选"
          desc="按节点地区生成国旗筛选栏，点击某地区只看该地区节点。"
          checked={draft.showRegionBar}
          onPatch={patch}
        />
        <ToggleRow
          field="hideAdminEntryWhenLoggedOut"
          title="未登录时隐藏后台入口"
          desc="仅隐藏访客看到的“后台登录”；/admin 仍可直接访问，登录后自动显示“管理”。"
          checked={draft.hideAdminEntryWhenLoggedOut}
          onPatch={patch}
        />
      </div>
    </InstancePanel>
  );
}
