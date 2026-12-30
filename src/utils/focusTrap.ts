const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 弹层的焦点陷阱：Tab 在容器内循环，焦点在容器外时先拉回来。
 * 在 keydown 里对 Tab 调用；aria-modal="true" 承诺了 Tab 走不出弹层。
 */
export function trapTabKey(event: KeyboardEvent, container: HTMLElement) {
  const { activeElement } = document;
  const focusables = [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) => element.offsetParent !== null || element === activeElement,
  );
  if (focusables.length === 0) {
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const target = event.shiftKey ? last : first;
  const isAtEdge = activeElement === (event.shiftKey ? first : last);
  if (isAtEdge) {
    event.preventDefault();
    target.focus();
  } else if (!container.contains(activeElement)) {
    event.preventDefault();
    first.focus();
  }
}
