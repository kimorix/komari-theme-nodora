import * as React from "react";

/** 停手这么久才筛选，避免每击键都重算节点列表；与筛选条件回写 URL 的延迟一致。 */
const SEARCH_DEBOUNCE_MS = 180;

interface SearchDraft {
  draft: string;
  type: (text: string) => void;
  /** 立刻清空并提交，不等防抖。 */
  clear: () => void;
  setComposing: (composing: boolean) => void;
}

/** 输入框即时显示、防抖提交；拼音还没上屏时不提交，否则停顿一下就会拿字母去筛选。 */
export function useSearchDraft(value: string, onChange: (value: string) => void): SearchDraft {
  const [draft, setDraft] = React.useState(value);
  const [composing, setComposing] = React.useState(false);
  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // 外部改动（前进后退、清空）时把本地输入同步回父级的值。
  React.useEffect(() => {
    setDraft(value);
  }, [value]);

  React.useEffect(() => {
    if (composing || draft === value) {
      return undefined;
    }
    const timer = window.setTimeout(() => onChangeRef.current(draft), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [composing, draft, value]);

  return {
    draft,
    type: setDraft,
    clear: () => {
      setDraft("");
      onChange("");
    },
    setComposing,
  };
}
