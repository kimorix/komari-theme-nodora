import { Search } from "lucide-react";

/** 节点不多时一眼看得完，不摆搜索框。 */
export const SEARCH_MIN_NODES = 7;

interface NodeListSearchProps {
  value: string;
  label: string;
  onChange: (value: string) => void;
}

export function NodeListSearch({ value, label, onChange }: NodeListSearchProps) {
  return (
    <label className="ns-search">
      <Search size={16} aria-hidden />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="搜索名称、分组或地区"
        aria-label={label}
      />
    </label>
  );
}
