import * as React from "react";
import { useResetOnHide } from "./useResetOnHide";

/** 鼠标停留这么久才展开，只是路过时不闪。 */
const OPEN_DELAY_MS = 100;
/** 移开后稍等再收起，留出移进卡片的时间。 */
const CLOSE_DELAY_MS = 180;

/**
 * 悬停展开的信息卡：鼠标停留、键盘聚焦展开，触屏点按展开；移开、失焦、点外面或 Esc 收起。
 * 卡片要渲染在 rootProps 所在元素里面，Tab 才能从触发元素直接走进卡片。
 */
export function useHoverCard<Root extends HTMLElement>() {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<Root>(null);
  const timerRef = React.useRef<number | undefined>(undefined);
  const pointerTypeRef = React.useRef("");

  const show = React.useCallback((next: boolean, delay = 0) => {
    window.clearTimeout(timerRef.current);
    if (delay > 0) {
      timerRef.current = window.setTimeout(() => setOpen(next), delay);
      return;
    }
    setOpen(next);
  }, []);

  useResetOnHide(React.useCallback(() => show(false), [show]));

  React.useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node | null)) {
        show(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      show(false);
      // 焦点在卡片里时还给触发元素，不掉到 body。
      if (rootRef.current?.contains(document.activeElement)) {
        rootRef.current.querySelector<HTMLElement>("a[href], button")?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, show]);

  const rootProps = {
    ref: rootRef,
    onPointerEnter: (event: React.PointerEvent) => {
      if (event.pointerType === "mouse") {
        show(true, OPEN_DELAY_MS);
      }
    },
    onPointerLeave: (event: React.PointerEvent) => {
      if (event.pointerType === "mouse") {
        show(false, CLOSE_DELAY_MS);
      }
    },
    onPointerDown: (event: React.PointerEvent) => {
      pointerTypeRef.current = event.pointerType;
    },
    onFocus: (event: React.FocusEvent) => {
      const fromInside = event.currentTarget.contains(event.relatedTarget);
      // 点按带来的聚焦交给点击处理，否则会先展开、又被随后的点击收起。
      const fromPointer = pointerTypeRef.current !== "";
      if (!fromInside && !fromPointer && event.target.matches(":focus-visible")) {
        show(true);
      }
    },
    onBlur: (event: React.FocusEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        pointerTypeRef.current = "";
        show(false);
      }
    },
  };

  /** 这次点击来自哪种指针；键盘触发时为空串。读完即清。 */
  const takePointerType = () => {
    const type = pointerTypeRef.current;
    pointerTypeRef.current = "";
    return type;
  };

  return {
    open,
    rootProps,
    /** 触发元素是按钮：鼠标点击保持展开，触屏与键盘来回切换。 */
    onButtonClick: () => show(takePointerType() === "mouse" || !open),
    /** 触发元素是链接：触屏第一次点只展开，再点才跳转。 */
    onLinkClick: (event: React.MouseEvent) => {
      const type = takePointerType();
      if (!open && (type === "touch" || type === "pen")) {
        event.preventDefault();
        show(true);
      }
    },
  };
}
