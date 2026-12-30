/** iPhone、iPad 上的浏览器（都是 WebKit 内核）。 */
export function isIosLike(): boolean {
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
