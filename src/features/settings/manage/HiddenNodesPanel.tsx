import { useMemo } from "react";
import { EyeOff } from "lucide-react";
import { InstancePanel } from "@/components/layout/InstancePanel";
import { normalizeNodeIdentityList } from "@/features/nodes/model/nodeIdentity";
import type { PatchDraft, ThemeDraft } from "./model";

interface HiddenNodesPanelProps {
  draft: ThemeDraft;
  patch: PatchDraft;
}

/** 04 隐藏：从首页与所有统计里移除的节点。 */
export function HiddenNodesPanel({ draft, patch }: HiddenNodesPanelProps) {
  const hiddenCount = useMemo(
    () => normalizeNodeIdentityList(draft.hiddenNodesText).length,
    [draft.hiddenNodesText],
  );
  return (
    <InstancePanel
      kicker={
        <>
          <span className="instance-panel-kicker-num">04</span>隐藏
        </>
      }
      title="隐藏节点"
      description="在此填写的节点会从首页彻底移除：不显示卡片，也不计入在线数、累计流量、实时带宽与资产等所有统计。对所有访客生效，清空即可恢复。"
      aside={<EyeOff size={16} />}
    >
      <label className="flex min-w-0 flex-col gap-2">
        <span className="text-[12px] font-medium text-[var(--text-secondary)]">隐藏列表</span>
        <textarea
          value={draft.hiddenNodesText}
          onChange={(event) => patch("hiddenNodesText", event.target.value)}
          placeholder="每行一个节点名称 / UUID，也可以用逗号分隔"
          className="surface-inset min-h-[112px] w-full resize-y px-3 py-2 text-[13px] outline-none"
        />
        <span className="text-[11px] text-[var(--text-tertiary)]">
          已隐藏 {hiddenCount} 个节点。按名称或 UUID 匹配，大小写不敏感。
        </span>
      </label>
    </InstancePanel>
  );
}
