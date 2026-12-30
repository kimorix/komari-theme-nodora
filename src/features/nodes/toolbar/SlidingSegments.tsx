import * as React from "react";
import { ChevronDown } from "lucide-react";

interface SegmentItem<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SlidingSegmentsProps<T extends string> {
  label: string;
  items: readonly SegmentItem<T>[];
  value: T | null;
  /** 点当前项也会触发，用来展开它的下一级选项。 */
  onPick: (value: T) => void;
  /** 当前项带展开箭头时，指向它控制的面板。 */
  disclosure?: { open: boolean; controls: string };
}

/** 等宽文字分段，选中底色在各项之间滑动。 */
export function SlidingSegments<T extends string>({
  label,
  items,
  value,
  onPick,
  disclosure,
}: SlidingSegmentsProps<T>) {
  const index = items.findIndex((item) => item.value === value);
  const style = { "--seg-count": items.length, "--seg-index": Math.max(0, index) } as React.CSSProperties;
  return (
    <div className="seg" role="group" aria-label={label} style={style}>
      {index >= 0 && <i className="seg-thumb" aria-hidden />}
      {items.map((item) => {
        const active = item.value === value;
        const expands = active && disclosure;
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={active}
            aria-expanded={expands ? disclosure.open : undefined}
            aria-controls={expands ? disclosure.controls : undefined}
            disabled={item.disabled}
            onClick={() => onPick(item.value)}
          >
            {item.label}
            {expands && <ChevronDown size={11} strokeWidth={2.6} aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}
