import * as React from "react";

/** 这些弹层打开时自己处理 Esc，外层折叠菜单不能跟着一起收起。 */
const NESTED_LAYERS = "dialog[open], .node-mini-popover, .renewal-reminder-panel";

/** 原生 details 折叠：键盘开合交给浏览器，这里补上点外部关闭，以及 Esc 关闭并归还焦点。 */
export function useDisclosure() {
  const ref = React.useRef<HTMLDetailsElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const dismiss = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".node-mini-popover")) {
        return;
      }
      if (el.open && !el.contains(event.target as Node)) {
        el.open = false;
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && el.open && !document.querySelector(NESTED_LAYERS)) {
        el.open = false;
        el.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return ref;
}
