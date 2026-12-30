import { isIosLike } from "./platform";

/**
 * iOS 的浏览器工具栏浮在页面上，视图过渡的快照却只拍到工具栏上沿：
 * 动画期间工具栏后面没有画面，会闪出一块纯黑或纯白。
 * 在这里整个停用，路由和首页动效都会走各自的无快照路径。
 */
export function disableClippedViewTransitions() {
  if (isIosLike() && "startViewTransition" in document) {
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      writable: true,
      value: undefined,
    });
  }
}
