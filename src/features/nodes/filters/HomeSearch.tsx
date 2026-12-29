import * as React from "react";
import type { KeyboardEvent, SyntheticEvent } from "react";
import { flushSync } from "react-dom";
import { clsx } from "clsx";
import { Search, X } from "lucide-react";
import { isImeKeyEvent } from "@/utils/ime";
import { HOME_SEARCH_MAX_LENGTH } from "./homeFilters";
import { useSearchDraft } from "./useSearchDraft";
import { isMacLike, useSearchShortcut } from "./useSearchShortcut";

interface HomeSearchProps {
  value: string;
  onChange: (value: string) => void;
  resultCount: number;
  /** 手机端：平时收成一个图标按钮。 */
  collapsible: boolean;
}

/** 按下按钮不让输入框失焦，否则手机端会先收起、点不到按钮。 */
const keepInputFocus = {
  onPointerDown: (event: SyntheticEvent) => event.preventDefault(),
  onMouseDown: (event: SyntheticEvent) => event.preventDefault(),
};

/**
 * 首页搜索框。桌面端常驻输入框。
 * 手机端（collapsible）收成分组控件行最右侧的图标按钮；点开后输入框在同一行就地展开
 * （由调用方隐藏同行的分段控件），右侧「取消」清空并收起。失焦后收回图标，有搜索词时
 * 图标亮起并带小圆点。⌘K / Ctrl+K 与 “/” 打开并聚焦，Esc 清空、焦点留在搜索框
 * （不清焦点：焦点回 body 后键盘用户须从头 Tab 才能回到搜索框）。
 */
export const HomeSearch = React.memo(function HomeSearch({
  value,
  onChange,
  resultCount,
  collapsible,
}: HomeSearchProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [focused, setFocused] = React.useState(false);
  const [opened, setOpened] = React.useState(false);
  const [shortcutLabel] = React.useState(() => (isMacLike() ? "⌘K" : "Ctrl K"));
  const hintId = React.useId();
  const { draft, type, clear, setComposing } = useSearchDraft(value, onChange);
  const text = draft.trim();
  const hasValue = text !== "";

  // 同步提交后立刻聚焦：iOS 只在用户手势的同一调用栈里弹出键盘，不能放到下一帧。
  const open = () => {
    flushSync(() => setOpened(true));
    inputRef.current?.focus();
  };
  useSearchShortcut(() => {
    open();
    inputRef.current?.select();
  });

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeKeyEvent(event.nativeEvent)) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      clear();
      setOpened(false);
    } else if (event.key === "Enter") {
      event.currentTarget.blur();
    }
  };

  if (collapsible && !opened && !focused) {
    return (
      <button
        type="button"
        className="home-search-toggle"
        data-active={hasValue}
        onClick={open}
        aria-label={hasValue ? `搜索节点(当前:${text})` : "搜索节点"}
        title={hasValue ? `搜索:${text}` : "搜索节点"}
      >
        <Search size={17} strokeWidth={2} aria-hidden />
        {hasValue && <span className="home-search-toggle-dot" aria-hidden />}
      </button>
    );
  }

  const field = (
    <div
      className={clsx(
        "home-search",
        focused && "is-focused",
        hasValue && "has-value",
        collapsible && "is-collapsible",
      )}
      role="search"
    >
      <Search
        className="home-search-icon"
        size={collapsible ? 16 : 15}
        strokeWidth={2.1}
        aria-hidden
      />
      <input
        ref={inputRef}
        type="search"
        className="home-search-input"
        value={draft}
        maxLength={HOME_SEARCH_MAX_LENGTH}
        placeholder={collapsible ? "名称、标签或地区" : "搜索名称、标签或地区"}
        aria-label="搜索节点名称、标签、地区或分组"
        aria-describedby={hasValue ? hintId : undefined}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="search"
        onChange={(event) => type(event.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          // 组字中途失焦时部分浏览器不发 compositionend，在这里兜底，避免之后都不提交。
          setComposing(false);
          setFocused(false);
          setOpened(false);
        }}
        onKeyDown={onKeyDown}
      />
      {hasValue && (
        <>
          <span id={hintId} className="home-search-count" aria-live="polite">
            {resultCount} 个结果
          </span>
          <button
            type="button"
            className="home-search-clear"
            {...keepInputFocus}
            onClick={() => {
              clear();
              inputRef.current?.focus();
            }}
            aria-label="清除搜索"
            title="清除搜索 (Esc)"
          >
            <X size={collapsible ? 13 : 14} strokeWidth={2.4} aria-hidden />
          </button>
        </>
      )}
      {!hasValue && !collapsible && (
        <kbd className="home-search-kbd" aria-hidden>
          {shortcutLabel}
        </kbd>
      )}
    </div>
  );

  if (!collapsible) {
    return field;
  }
  return (
    <div className="home-search-sheet">
      {field}
      <button
        type="button"
        className="home-search-cancel"
        {...keepInputFocus}
        onClick={() => {
          clear();
          setOpened(false);
          inputRef.current?.blur();
        }}
      >
        取消
      </button>
    </div>
  );
});
