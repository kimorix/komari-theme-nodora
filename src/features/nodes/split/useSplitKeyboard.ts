import * as React from "react";
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { isTypingTarget, splitKeyAction, splitMoveTarget, splitNeighbor } from "./splitView";
import type { SplitSelectionState } from "./useSplitSelection";

const NEXT_KEYS = ["j", "J"];
const PREV_KEYS = ["k", "K"];

/** 页面级 J / K 只在没有别的东西该接按键时生效：输入框、列表自己、弹窗里都不抢。 */
function shouldIgnorePageKey(event: KeyboardEvent, list: HTMLElement | null): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
    return true;
  }
  if (isTypingTarget(event.target) || list?.contains(event.target as Node)) {
    return true;
  }
  return Boolean((event.target as HTMLElement | null)?.closest?.("[role='dialog']"));
}

interface SplitKeyboardOptions {
  uuids: string[];
  selection: SplitSelectionState;
  listRef: RefObject<HTMLElement | null>;
  summaryRef: RefObject<HTMLElement | null>;
}

/** 桌面分栏的键盘切换。返回列表自己的按键处理；焦点在别处时 J / K 也能直接切换。 */
export function useSplitKeyboard({ uuids, selection, listRef, summaryRef }: SplitKeyboardOptions) {
  const { selected, select } = selection;

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const forward = NEXT_KEYS.includes(event.key);
      if (!forward && !PREV_KEYS.includes(event.key)) {
        return;
      }
      if (shouldIgnorePageKey(event, listRef.current)) {
        return;
      }
      const target = splitNeighbor(uuids, selected, forward ? 1 : -1);
      if (target) {
        event.preventDefault();
        select(target);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [listRef, select, selected, uuids]);

  return (event: ReactKeyboardEvent) => {
    const action = splitKeyAction(event.key, {
      ctrl: event.ctrlKey,
      meta: event.metaKey,
      alt: event.altKey,
    });
    if (!action || action.kind === "search") {
      return;
    }
    event.preventDefault();
    if (action.kind === "enter") {
      summaryRef.current?.focus();
      return;
    }
    const target = splitMoveTarget(uuids, selected, action.to);
    if (target) {
      select(target);
    }
  };
}
