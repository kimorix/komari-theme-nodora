// Safari 确认候选词的那次 keydown 发生在 compositionend 之后，isComposing 已是 false，
// 只能靠 keyCode 229 认出来。
const IME_PROCESSING_KEY_CODE = 229;

/** 输入法正在组字：此时的 Enter / Esc 是选词、取消拼音，不能当作页面快捷键。 */
export function isImeKeyEvent(event: Pick<KeyboardEvent, "isComposing" | "keyCode">): boolean {
  return event.isComposing || event.keyCode === IME_PROCESSING_KEY_CODE;
}
