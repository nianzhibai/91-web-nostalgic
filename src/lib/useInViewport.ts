import { useEffect, useState } from "react";

// 按 rootMargin 共享 IntersectionObserver 实例
// 避免每张卡片各自创建 observer，首页/列表页几十张卡片时开销明显
type Callback = (isInView: boolean) => void;
type SharedObserver = {
  observer: IntersectionObserver;
  callbacks: WeakMap<Element, Set<Callback>>;
};

export type InViewportOptions = {
  enabled?: boolean;
  rootMargin?: string;
};

const DEFAULT_ROOT_MARGIN = "200px 0px";
const sharedObservers = new Map<string, SharedObserver>();

function getObserver(rootMargin: string): SharedObserver {
  const existing = sharedObservers.get(rootMargin);
  if (existing) return existing;

  const callbacks = new WeakMap<Element, Set<Callback>>();
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const listeners = callbacks.get(entry.target);
        if (!listeners) return;
        listeners.forEach((cb) => cb(entry.isIntersecting));
      });
    },
    {
      rootMargin,
      threshold: 0,
    }
  );

  const created = { observer, callbacks };
  sharedObservers.set(rootMargin, created);
  return created;
}

export function useInViewport(
  ref: React.RefObject<Element | null>,
  options: boolean | InViewportOptions = true
): boolean {
  const enabled = typeof options === "boolean" ? options : (options.enabled ?? true);
  const rootMargin = typeof options === "boolean" ? DEFAULT_ROOT_MARGIN : (options.rootMargin ?? DEFAULT_ROOT_MARGIN);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const el = ref.current;
    if (!el) return;

    const { observer, callbacks } = getObserver(rootMargin);
    let listeners = callbacks.get(el);
    if (!listeners) {
      listeners = new Set();
      callbacks.set(el, listeners);
      observer.observe(el);
    }
    listeners.add(setInView);

    return () => {
      const current = callbacks.get(el);
      if (!current) return;
      current.delete(setInView);
      if (current.size === 0) {
        observer.unobserve(el);
        callbacks.delete(el);
      }
    };
  }, [ref, enabled, rootMargin]);

  return inView;
}
