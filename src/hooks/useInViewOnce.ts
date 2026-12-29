import { useCallback, useEffect, useState } from "react";

// 元素第一次进入视口(含 200px 预取边距)后置 true 并停止观察。所有卡片共用一个
// IntersectionObserver,首页几十张卡也只有一个观察者。
type Callback = () => void;

let sharedObserver: IntersectionObserver | null = null;
const callbacks = new WeakMap<Element, Callback>();

function getObserver() {
  sharedObserver ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) {
          continue;
        }
        const callback = callbacks.get(entry.target);
        if (!callback) {
          continue;
        }
        callbacks.delete(entry.target);
        sharedObserver?.unobserve(entry.target);
        callback();
      }
    },
    { rootMargin: "200px 0px" },
  );
  return sharedObserver;
}

export function useInViewOnce<T extends Element>(enabled = true) {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  const [element, setElement] = useState<T | null>(null);

  const ref = useCallback((node: T | null) => {
    setElement(node);
  }, []);

  useEffect(() => {
    if (!enabled || seen || !element || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = getObserver();
    callbacks.set(element, () => setSeen(true));
    observer.observe(element);
    return () => {
      callbacks.delete(element);
      observer.unobserve(element);
    };
  }, [element, enabled, seen]);

  return [ref, seen] as const;
}
