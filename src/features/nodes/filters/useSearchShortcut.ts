import * as React from "react";

export function isMacLike(): boolean {
  const { userAgentData, platform, userAgent } = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  return /mac|iphone|ipad|ipod/i.test(userAgentData?.platform || platform || userAgent);
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/** ⌘K / Ctrl+K 随处可用；“/”在输入框里是普通字符，不抢。 */
function isSearchShortcut(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.altKey) {
    return false;
  }
  if (event.metaKey || event.ctrlKey) {
    return event.key.toLowerCase() === "k";
  }
  return event.key === "/" && !isEditableTarget(event.target);
}

export function useSearchShortcut(onTrigger: () => void) {
  const triggerRef = React.useRef(onTrigger);
  React.useEffect(() => {
    triggerRef.current = onTrigger;
  });
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isSearchShortcut(event)) {
        event.preventDefault();
        triggerRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
