// 视频播放期间保持屏幕常亮（Screen Wake Lock API）。

type WakeLockSentinelLike = {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: "release", listener: () => void) => void;
  removeEventListener?: (type: "release", listener: () => void) => void;
};

type WakeLockNavigator = Navigator & {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
};

export function bindPlaybackWakeLock(
  video: HTMLVideoElement,
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined,
  nav: WakeLockNavigator | undefined =
    typeof navigator !== "undefined" ? (navigator as WakeLockNavigator) : undefined
): () => void {
  const wakeLock = nav?.wakeLock;
  if (!doc || !wakeLock || typeof wakeLock.request !== "function") {
    return () => {};
  }

  let disposed = false;
  let sentinel: WakeLockSentinelLike | null = null;
  let requesting = false;

  const isPlayingAndVisible = () =>
    !disposed &&
    doc.visibilityState === "visible" &&
    !video.paused &&
    !video.ended;

  const handleSentinelRelease = () => {
    sentinel = null;
  };

  const releaseLock = () => {
    const active = sentinel;
    sentinel = null;
    if (!active) return;
    active.removeEventListener?.("release", handleSentinelRelease);
    void active.release().catch(() => undefined);
  };

  const acquireLock = () => {
    if (!isPlayingAndVisible() || sentinel || requesting) return;
    requesting = true;
    void wakeLock
      .request("screen")
      .then((next) => {
        requesting = false;
        if (!isPlayingAndVisible()) {
          void next.release().catch(() => undefined);
          return;
        }
        sentinel = next;
        next.addEventListener?.("release", handleSentinelRelease);
      })
      .catch(() => {
        requesting = false;
      });
  };

  const handleVisibilityChange = () => {
    if (doc.visibilityState === "visible") acquireLock();
    else releaseLock();
  };

  video.addEventListener("playing", acquireLock);
  video.addEventListener("play", acquireLock);
  video.addEventListener("pause", releaseLock);
  video.addEventListener("ended", releaseLock);
  doc.addEventListener("visibilitychange", handleVisibilityChange);

  if (isPlayingAndVisible()) {
    acquireLock();
  }

  return () => {
    disposed = true;
    video.removeEventListener("playing", acquireLock);
    video.removeEventListener("play", acquireLock);
    video.removeEventListener("pause", releaseLock);
    video.removeEventListener("ended", releaseLock);
    doc.removeEventListener("visibilitychange", handleVisibilityChange);
    releaseLock();
  };
}
