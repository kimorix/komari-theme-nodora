import * as React from "react";
import type { RefObject } from "react";

// 筛选行随内容滚动，打开时按实际可见空间决定方向，并为面板自身保留滚动范围。
export function useToolbarPlacement(root: RefObject<HTMLElement | null>, open: boolean) {
  React.useLayoutEffect(() => {
    const element = root.current;
    if (!element || !open) {
      return;
    }
    const place = () => {
      const bounds = element.getBoundingClientRect();
      const below = window.innerHeight - bounds.bottom;
      element.dataset.below = String(below > bounds.top);
      element.style.setProperty("--panel-room", `${Math.max(0, Math.max(bounds.top, below) - 24)}px`);
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, [root, open]);
}
