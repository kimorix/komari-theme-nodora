// 由 ThemeManage.tsx 拆出（v1.7.0 纯重构，行为不变）。
import { memo, useId } from "react";
import { TriangleAlert } from "lucide-react";
import {
  type BooleanDraftKey,
} from "./model";

// 统一的「标题 + 说明 + 开关」行。memo + 稳定的 patch 引用:编辑无关字段的击键不再重渲这些行。
export const ToggleRow = memo(function ToggleRow({
  field,
  title,
  desc,
  checked,
  onPatch,
  warning,
}: {
  field: BooleanDraftKey;
  title: string;
  desc: string;
  checked: boolean;
  onPatch: (key: BooleanDraftKey, value: boolean) => void;
  /** 琥珀色警示说明：用于会影响访客判断的设置（如模拟数据）。 */
  warning?: string;
}) {
  const warningId = useId();
  return (
    <label
      className="surface-inset flex items-center justify-between gap-3 px-4 py-3"
      data-warning={warning ? (checked ? "active" : "idle") : undefined}
    >
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-[var(--text-primary)]">{title}</span>
        <span className="mt-1 block text-[11px] text-[var(--text-tertiary)]">{desc}</span>
        {warning && (
          <span id={warningId} className="theme-manage-toggle-warning" role="note">
            <TriangleAlert size={13} strokeWidth={2.2} aria-hidden />
            <span>{warning}</span>
          </span>
        )}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onPatch(field, event.target.checked)}
        aria-describedby={warning ? warningId : undefined}
        className="h-4 w-4 shrink-0 accent-[var(--accent-500)]"
      />
    </label>
  );
});
