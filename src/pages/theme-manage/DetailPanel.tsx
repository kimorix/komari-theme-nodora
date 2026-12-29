import { InstancePanel } from "@/components/instance/InstancePanel";
import { type ThemeDraft, type PatchDraft } from "./model";
import { ToggleRow } from "./ToggleRow";

export function DetailPanel({ draft, patch }: { draft: ThemeDraft; patch: PatchDraft }) {
  return (
    <InstancePanel title="节点详情" description="选择详情页提供的查询入口。">
      <ToggleRow
        field="showIpProfile"
        title="IP 画像"
        desc="点按 V4 / V6 标签或详情页入口，向公开数据源查询该 IP 的类型、归属与定位。"
        checked={draft.showIpProfile}
        onPatch={patch}
      />
    </InstancePanel>
  );
}
