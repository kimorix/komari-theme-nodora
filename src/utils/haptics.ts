/**
 * 轻触觉反馈（尽力而为，失败静默）：
 * - Android / 支持 Vibration API 的浏览器：navigator.vibrate(8~10ms)。
 * - iOS Safari 18+：没有 vibrate，但点击 `<input type="checkbox" switch>` 的 label 会触发系统触感，
 *   这里在 body 里挂一个看不见、不可聚焦的开关，需要时程序化点一下它的 label。
 * 必须在用户手势（pointer/click）调用栈里触发才会生效；不支持的环境什么也不做。
 */

type HapticKind = "light" | "medium";

const VIBRATE_MS: Record<HapticKind, number> = { light: 8, medium: 10 };

let switchLabel: HTMLLabelElement | null = null;
let iosSwitchSupported: boolean | null = null;

function isIosLike(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  if (/iP(hone|ad|od)/.test(ua)) {
    return true;
  }
  // iPadOS 13+ 桌面版 UA 伪装成 Mac，靠触点数区分。
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}

function supportsIosSwitch(): boolean {
  if (iosSwitchSupported != null) {
    return iosSwitchSupported;
  }
  try {
    iosSwitchSupported =
      typeof document !== "undefined" &&
      isIosLike() &&
      "switch" in document.createElement("input");
  } catch {
    iosSwitchSupported = false;
  }
  return iosSwitchSupported;
}

function ensureSwitchLabel(): HTMLLabelElement | null {
  if (switchLabel && switchLabel.isConnected) {
    return switchLabel;
  }
  try {
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.cssText =
      "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    switchLabel = label;
    return label;
  } catch {
    return null;
  }
}

function canVibrate(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

export function haptic(kind: HapticKind = "light"): void {
  try {
    if (canVibrate()) {
      navigator.vibrate(VIBRATE_MS[kind]);
      return;
    }
    if (supportsIosSwitch()) {
      ensureSwitchLabel()?.click();
    }
  } catch {
    // 触感只是锦上添花，任何异常都不影响交互本身。
  }
}
