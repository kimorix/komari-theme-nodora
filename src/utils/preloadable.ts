import {
  createElement,
  lazy,
  useState,
  type ComponentType,
  type FunctionComponent,
} from "react";

export type PreloadableComponent<P extends object> = FunctionComponent<P> & {
  /** 提前下载分包；失败只是没预热上，真正渲染时会再取一次并交给错误边界。 */
  preload: () => void;
};

/**
 * 可预加载的懒组件。React.lazy 即使分包早已下载好，第一次渲染也要先挂起一次，
 * 而 React 露出内容有约 300ms 的节流，首屏和切视图都会白闪一下骨架；
 * 这里记住已加载的组件，直接同步渲染。
 */
export function preloadable<P extends object>(
  load: () => Promise<ComponentType<P>>,
): PreloadableComponent<P> {
  let loaded: ComponentType<P> | null = null;
  const fetchComponent = async () => {
    loaded = await load();
    return { default: loaded };
  };
  const Lazy = lazy(fetchComponent) as unknown as ComponentType<P>;

  function Preloadable(props: P) {
    // 挂载时定下用哪个：中途从懒组件换成实体会重挂载、丢掉内部状态。
    const [Component] = useState<ComponentType<P>>(() => loaded ?? Lazy);
    return createElement(Component, props);
  }
  Preloadable.preload = () => {
    if (!loaded) {
      void fetchComponent().catch(() => undefined);
    }
  };
  return Preloadable;
}
