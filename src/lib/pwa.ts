// PWA 运行态同步与断网感知。

export type PwaDisplayMode = "standalone" | "browser";

export function isStandaloneDisplayMode(
  win: Window | undefined = typeof window !== "undefined" ? window : undefined,
  nav: (Navigator & { standalone?: boolean }) | undefined =
    typeof navigator !== "undefined" ? (navigator as Navigator & { standalone?: boolean }) : undefined
): boolean {
  if (!win || !nav) return false;
  return (
    nav.standalone === true ||
    win.matchMedia?.("(display-mode: standalone)").matches === true ||
    win.matchMedia?.("(display-mode: fullscreen)").matches === true
  );
}

export function initializePwaEnvironment(
  win: Window | undefined = typeof window !== "undefined" ? window : undefined,
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined
): () => void {
  if (!win || !doc) return () => {};

  const syncDisplayMode = () => {
    const mode: PwaDisplayMode = isStandaloneDisplayMode(
      win,
      win.navigator as Navigator & { standalone?: boolean }
    )
      ? "standalone"
      : "browser";
    doc.documentElement.setAttribute("data-display-mode", mode);
  };

  const standaloneMedia = win.matchMedia?.("(display-mode: standalone)");
  const fullscreenMedia = win.matchMedia?.("(display-mode: fullscreen)");

  syncDisplayMode();
  win.addEventListener("appinstalled", syncDisplayMode);
  standaloneMedia?.addEventListener?.("change", syncDisplayMode);
  fullscreenMedia?.addEventListener?.("change", syncDisplayMode);

  return () => {
    win.removeEventListener("appinstalled", syncDisplayMode);
    standaloneMedia?.removeEventListener?.("change", syncDisplayMode);
    fullscreenMedia?.removeEventListener?.("change", syncDisplayMode);
  };
}

export function isNavigatorOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

export function subscribeNetworkOnline(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}
