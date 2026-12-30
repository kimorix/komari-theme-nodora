import { createBrowserRouter } from "react-router";
import type { RouteObject } from "react-router";

/**
 * 手势返回/前进时，系统已经播过一遍滑动动画，松手后页面应直接就位。
 * 路由库不识别 hasUAVisualTransition，会接着反向播一遍卡片过渡，看起来就是首页卡片抖动。
 * 这里去掉这类导航的过渡，并同步提交，系统撤掉滑动画面时露出的已经是目标页面。
 * 不支持该字段的浏览器读到 undefined，行为不变。
 */
export function createSwipeAwareRouter(routes: RouteObject[]) {
  let swiped = false;
  // 必须在创建路由之前注册：Chrome 对直接派发到 window 的事件按注册顺序执行，capture 不会提前。
  window.addEventListener("popstate", (event) => {
    swiped = event.hasUAVisualTransition === true;
  });

  const router = createBrowserRouter(routes);
  const subscribe = router.subscribe.bind(router);
  router.subscribe = (listener) =>
    subscribe((state, options) => {
      const skip = swiped && state.historyAction === "POP" && state.navigation.state === "idle";
      listener(
        state,
        skip ? { ...options, viewTransitionOpts: undefined, flushSync: true } : options,
      );
    });
  return router;
}
