import * as React from "react";
import type { ReactNode } from "react";
import type { BooleanDraftKey } from "./model";

interface SwitchRowProps {
  title: string;
  desc?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** 标题 + 说明 + 开关，整行可点。 */
export function SwitchRow({ title, desc, checked, onChange }: SwitchRowProps) {
  return (
    <label className="tm-switch">
      <span>
        <span className="tm-switch-title">{title}</span>
        {desc && <span className="tm-switch-desc">{desc}</span>}
      </span>
      <input
        type="checkbox"
        className="tm-toggle"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

interface ToggleRowProps {
  field: BooleanDraftKey;
  title: string;
  desc: string;
  checked: boolean;
  onPatch: (key: BooleanDraftKey, value: boolean) => void;
}

/** 对应一项布尔设置的开关。memo + 稳定的 onPatch：编辑无关字段时不重渲这些行。 */
export const ToggleRow = React.memo(function ToggleRow({ field, onPatch, ...row }: ToggleRowProps) {
  return <SwitchRow {...row} onChange={(value) => onPatch(field, value)} />;
});
