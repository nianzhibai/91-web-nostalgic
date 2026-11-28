// PWA 运行态、安装触发、断网感知与独立模式冷启动恢复。

export type PwaDisplayMode = "standalone" | "browser";

export type PwaInstallAction = "prompt" | "ios-guide" | "none";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type PwaInstallSnapshot = {
  displayMode: PwaDisplayMode;
  action: PwaInstallAction;
  installing: boolean;
};

export type StandaloneResumeTarget = {
  path: string;
  label: string;
};

const RESUME_STORAGE_KEY = "video-site:pwa-last-route";
const RESUME_SESSION_FLAG = "video-site:pwa-session-started";
const RESUME_MAX_AGE_MS = 30 * 60 * 1000;

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let installInProgress = false;
let currentDisplayMode: PwaDisplayMode = "browser";
let cachedInstallSnapshot: PwaInstallSnapshot | null = null;
const installListeners = new Set<() => void>();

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

export function isIOSSafariBrowser(
  win: Window | undefined = typeof window !== "undefined" ? window : undefined,
  nav: (Navigator & { standalone?: boolean }) | undefined =
    typeof navigator !== "undefined" ? (navigator as Navigator & { standalone?: boolean }) : undefined
): boolean {
  if (!win || !nav || isStandaloneDisplayMode(win, nav)) return false;
  const ua = nav.userAgent || "";
  const isIOS =
    /\biPhone\b|\biPad\b|\biPod\b/.test(ua) ||
    (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  if (!isIOS) return false;
  // 排除 iOS 上的 Chrome / Firefox / Edge / 微信等非 Safari 浏览器壳。
  const isThirdPartyShell = /\b(?:CriOS|FxiOS|EdgiOS|OPiOS|MicroMessenger|QQ\/|Weibo)\b/i.test(ua);
  return !isThirdPartyShell && /\bSafari\b/i.test(ua);
}

function computeInstallAction(): PwaInstallAction {
  if (currentDisplayMode === "standalone") return "none";
  if (deferredInstallPrompt) return "prompt";
  if (isIOSSafariBrowser()) return "ios-guide";
  return "none";
}

function notifyInstallListeners() {
  cachedInstallSnapshot = null;
  for (const listener of installListeners) listener();
}

export function getPwaInstallSnapshot(): PwaInstallSnapshot {
  const mode: PwaDisplayMode = isStandaloneDisplayMode() ? "standalone" : "browser";
  if (mode !== currentDisplayMode) {
    currentDisplayMode = mode;
    cachedInstallSnapshot = null;
  }
  if (!cachedInstallSnapshot) {
    cachedInstallSnapshot = {
      displayMode: currentDisplayMode,
      action: computeInstallAction(),
      installing: installInProgress,
    };
  }
  return cachedInstallSnapshot;
}

export function subscribePwaInstallState(listener: () => void): () => void {
  installListeners.add(listener);
  return () => {
    installListeners.delete(listener);
  };
}

export async function triggerPwaInstallPrompt(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const promptEvent = deferredInstallPrompt;
  if (!promptEvent || installInProgress) return "unavailable";
  installInProgress = true;
  notifyInstallListeners();
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    deferredInstallPrompt = null;
    return choice.outcome;
  } catch {
    return "dismissed";
  } finally {
    installInProgress = false;
    notifyInstallListeners();
  }
}

export function initializePwaEnvironment(
  win: Window | undefined = typeof window !== "undefined" ? window : undefined,
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined
): () => void {
  if (!win || !doc) return () => {};

  const syncDisplayMode = () => {
    const mode: PwaDisplayMode = isStandaloneDisplayMode(win, win.navigator as Navigator & { standalone?: boolean })
      ? "standalone"
      : "browser";
    currentDisplayMode = mode;
    doc.documentElement.setAttribute("data-display-mode", mode);
    if (mode === "standalone") {
      deferredInstallPrompt = null;
    }
    notifyInstallListeners();
  };

  const handleBeforeInstallPrompt = (event: Event) => {
    const installEvent = event as BeforeInstallPromptEvent;
    if (typeof installEvent.prompt !== "function") return;
    installEvent.preventDefault();
    deferredInstallPrompt = installEvent;
    notifyInstallListeners();
  };

  const handleAppInstalled = () => {
    deferredInstallPrompt = null;
    installInProgress = false;
    syncDisplayMode();
  };

  const standaloneMedia = win.matchMedia?.("(display-mode: standalone)");
  const fullscreenMedia = win.matchMedia?.("(display-mode: fullscreen)");

  syncDisplayMode();
  win.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
  win.addEventListener("appinstalled", handleAppInstalled);
  standaloneMedia?.addEventListener?.("change", syncDisplayMode);
  fullscreenMedia?.addEventListener?.("change", syncDisplayMode);

  return () => {
    win.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    win.removeEventListener("appinstalled", handleAppInstalled);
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

function classifyResumableRoute(path: string): StandaloneResumeTarget | null {
  if (!path.startsWith("/")) return null;
  if (path === "/shorts" || path.startsWith("/shorts?")) {
    return { path, label: "继续刷短视频" };
  }
  if (/^\/video\/[^/?#]+/.test(path)) {
    return { path, label: "继续上次观看的视频" };
  }
  if (path.startsWith("/list?")) {
    return { path, label: "回到上次浏览的视频列表" };
  }
  return null;
}

export function rememberStandaloneRoute(
  path: string,
  now: number = Date.now(),
  standalone: boolean = isStandaloneDisplayMode()
): void {
  if (!standalone || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(RESUME_SESSION_FLAG, "1");
    const target = classifyResumableRoute(path);
    if (target) {
      window.localStorage.setItem(
        RESUME_STORAGE_KEY,
        JSON.stringify({ path: target.path, label: target.label, savedAt: now })
      );
    } else if (path === "/" || path === "/login") {
      window.localStorage.removeItem(RESUME_STORAGE_KEY);
    }
  } catch {
    // 隐私模式或存储受限时忽略。
  }
}

export function consumeStandaloneResumeTarget(
  currentPath: string,
  now: number = Date.now(),
  standalone: boolean = isStandaloneDisplayMode()
): StandaloneResumeTarget | null {
  if (!standalone || currentPath !== "/" || typeof window === "undefined") {
    return null;
  }
  try {
    // 仅在进程冷启动（sessionStorage 为空）且落到首页时提示一次。
    if (window.sessionStorage.getItem(RESUME_SESSION_FLAG) === "1") {
      return null;
    }
    window.sessionStorage.setItem(RESUME_SESSION_FLAG, "1");
    const raw = window.localStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { path?: unknown; label?: unknown; savedAt?: unknown };
    if (
      typeof parsed.path !== "string" ||
      typeof parsed.savedAt !== "number" ||
      now - parsed.savedAt > RESUME_MAX_AGE_MS ||
      now < parsed.savedAt
    ) {
      window.localStorage.removeItem(RESUME_STORAGE_KEY);
      return null;
    }
    const target = classifyResumableRoute(parsed.path);
    if (!target) return null;
    return target;
  } catch {
    return null;
  }
}

export function resetPwaStateForTests(): void {
  deferredInstallPrompt = null;
  installInProgress = false;
  currentDisplayMode = "browser";
  cachedInstallSnapshot = null;
  installListeners.clear();
}
