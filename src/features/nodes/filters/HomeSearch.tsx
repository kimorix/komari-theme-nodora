import { memo, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Search, X } from "lucide-react";
import { clsx } from "clsx";
import { HOME_SEARCH_MAX_LENGTH } from "./homeFilters";
import { isImeKeyEvent } from "@/utils/ime";

function isMacLike(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    "";
  return /mac|iphone|ipad|ipod/i.test(platform || navigator.userAgent);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * 首页搜索框。桌面端常驻输入框。
 * 手机端(collapsible)收成分组控件行最右侧的图标按钮;点开后输入框在同一行就地展开
 * (由调用方隐藏同行的分段控件),右侧「取消」清空并收起。失焦后收回图标,有搜索词时
 * 图标亮起并带小圆点。⌘K / Ctrl+K 与 "/" 打开并聚焦,Esc 清空、焦点留在搜索框
 * (不清焦点:焦点回 body 后键盘用户须从头 Tab 才能回到搜索框)。
 */
export const HomeSearch = memo(function HomeSearch({
  value,
  onChange,
  resultCount,
  collapsible,
}: {
  value: string;
  onChange: (value: string) => void;
  resultCount: number;
  collapsible: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [opened, setOpened] = useState(false);
  const [shortcutLabel] = useState(() => (isMacLike() ? "⌘K" : "Ctrl K"));
  const hintId = useId();
  // 搜索输入 180ms 防抖（与 URL 回写的 QUERY_URL_DELAY_MS=180 对齐）：输入框即时显示，
  // 停手 180ms 后才把值交给父级，避免每击键都重算 filteredNodes；节点数量通常不多，轻量即可。
  const [draft, setDraft] = useState(value);
  // 拼音还没上屏时不提交，否则停顿一下就会拿字母去筛选。
  const [composing, setComposing] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // 外部改动（前进后退、清空）时把本地输入同步回父级的值。
  useEffect(() => {
    setDraft(value);
  }, [value]);
  useEffect(() => {
    if (composing || draft === value) {
      return undefined;
    }
    const timer = window.setTimeout(() => onChangeRef.current(draft), 180);
    return () => window.clearTimeout(timer);
  }, [composing, draft, value]);
  const hasValue = draft.trim() !== "";
  const collapsedNow = collapsible && !opened && !focused;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) {
        return;
      }
      const isPaletteKey =
        (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k";
      const isSlash =
        event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey &&
        !isEditableTarget(event.target);
      if (!isPaletteKey && !isSlash) {
        return;
      }
      event.preventDefault();
      flushSync(() => setOpened(true));
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // 同步提交后立刻聚焦:iOS 只在用户手势的同一调用栈里弹出键盘,不能放到下一帧。
  const open = () => {
    flushSync(() => setOpened(true));
    inputRef.current?.focus();
  };

  const clear = () => {
    // 立刻清空并提交，不等防抖。
    setDraft("");
    onChange("");
    inputRef.current?.focus();
  };

  const cancel = () => {
    setDraft("");
    onChange("");
    setOpened(false);
    inputRef.current?.blur();
  };

  if (collapsedNow) {
    return (
      <button
        type="button"
        className="home-search-toggle"
        data-active={hasValue ? "true" : "false"}
        onClick={open}
        aria-label={hasValue ? `搜索节点(当前:${draft.trim()})` : "搜索节点"}
        title={hasValue ? `搜索:${draft.trim()}` : "搜索节点"}
      >
        <Search size={17} strokeWidth={2} aria-hidden />
        {hasValue && <span className="home-search-toggle-dot" aria-hidden />}
      </button>
    );
  }

  const field = (
    <div
      className={clsx("home-search", focused && "is-focused", hasValue && "has-value", collapsible && "is-collapsible")}
      role="search"
    >
      <Search className="home-search-icon" size={collapsible ? 16 : 15} strokeWidth={2.1} aria-hidden />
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
        onChange={(event) => setDraft(event.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          // 组字中途失焦时部分浏览器不发 compositionend，在这里兜底，避免之后都不提交。
          setComposing(false);
          setFocused(false);
          setOpened(false);
        }}
        onKeyDown={(event) => {
          if (isImeKeyEvent(event.nativeEvent)) {
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            setDraft("");
            onChange("");
            setOpened(false);
            // 焦点留在搜索框里,不 blur 回 body(否则键盘用户须从头 Tab 回来)。
          } else if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
      />
      {hasValue ? (
        <>
          <span id={hintId} className="home-search-count" aria-live="polite">
            {resultCount} 个结果
          </span>
          <button
            type="button"
            className="home-search-clear"
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={clear}
            aria-label="清除搜索"
            title="清除搜索 (Esc)"
          >
            <X size={collapsible ? 13 : 14} strokeWidth={2.4} aria-hidden />
          </button>
        </>
      ) : (
        !collapsible && (
          <kbd className="home-search-kbd" aria-hidden>
            {shortcutLabel}
          </kbd>
        )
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
        onPointerDown={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        onClick={cancel}
      >
        取消
      </button>
    </div>
  );
});

/** "只看离线"胶囊:红色计数角标;没有离线节点且未开启时由调用方隐藏。 */
export const OfflineFilterPill = memo(function OfflineFilterPill({
  count,
  active,
  onToggle,
}: {
  count: number;
  active: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="home-offline-pill"
      data-active={active ? "true" : "false"}
      aria-pressed={active}
      onClick={onToggle}
      title={active ? "显示全部节点" : "只看离线节点"}
    >
      <span className="home-offline-pill-dot" aria-hidden />
      <span>只看离线</span>
      <span className="home-offline-pill-count" aria-label={`${count} 台离线`}>
        {count}
      </span>
    </button>
  );
});
