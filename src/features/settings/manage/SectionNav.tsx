import * as React from "react";
import { useSearchParams } from "react-router";
import {
  MANAGE_SECTIONS,
  parseManageSection,
  SECTION_PARAM,
  type ManageSection,
} from "./sections";

export function useManageSection() {
  const [params, setParams] = useSearchParams();
  const section = parseManageSection(params.get(SECTION_PARAM));
  const selectSection = (next: ManageSection) =>
    setParams(
      (prev) => {
        const updated = new URLSearchParams(prev);
        updated.set(SECTION_PARAM, next);
        return updated;
      },
      { replace: true },
    );
  return { section, selectSection };
}

interface SectionNavProps {
  section: ManageSection;
  /** 有填错的项、会挡住保存的分类。 */
  invalid: ReadonlySet<ManageSection>;
  onSelect: (section: ManageSection) => void;
}

/** 设置分类导航：桌面在左侧竖排，手机横向滚动。 */
export function SectionNav({ section, invalid, onSelect }: SectionNavProps) {
  const activeRef = React.useRef<HTMLButtonElement | null>(null);
  React.useEffect(() => {
    const button = activeRef.current;
    const list = button?.parentElement;
    if (button && list) {
      // 只横向滚动导航自身，不带动页面。
      list.scrollLeft = button.offsetLeft - (list.clientWidth - button.offsetWidth) / 2;
    }
  }, [section]);
  return (
    <nav className="tm-nav" aria-label="设置分类">
      {MANAGE_SECTIONS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          ref={id === section ? activeRef : undefined}
          type="button"
          aria-current={id === section ? "page" : undefined}
          onClick={() => onSelect(id)}
        >
          <Icon size={18} strokeWidth={1.8} aria-hidden />
          {label}
          {invalid.has(id) && <span className="tm-nav-alert" role="img" aria-label="有需要修正的项" />}
        </button>
      ))}
    </nav>
  );
}
