// 系统媒体控制中心集成（锁屏、灵动岛、耳机线控）。

export type VideoMediaSessionOptions = {
  title: string;
  artworkSrc?: string;
  artist?: string;
  seekStepSeconds?: number;
  onPlay?: () => void;
  onPause?: () => void;
  onPreviousTrack?: () => void;
  onNextTrack?: () => void;
};

export type VideoMediaSessionHandle = {
  updateMetadata: (next: { title?: string; artworkSrc?: string; artist?: string }) => void;
  dispose: () => void;
};

const DEFAULT_ARTIST = "91";
const DEFAULT_SEEK_STEP = 15;
const POSITION_UPDATE_INTERVAL_MS = 1_000;

function resolveArtwork(artworkSrc?: string): MediaImage[] {
  const images: MediaImage[] = [];
  if (artworkSrc) {
    images.push({ src: artworkSrc });
  }
  const iconHref =
    typeof document !== "undefined"
      ? document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href
      : undefined;
  if (iconHref && iconHref !== artworkSrc) {
    images.push({ src: iconHref, sizes: "512x512", type: "image/png" });
  }
  return images;
}

function setActionHandlerSafe(
  session: MediaSession,
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null
) {
  try {
    session.setActionHandler(action, handler);
  } catch {
    // 部分浏览器不支持特定 action（如 stop / seekto），忽略即可。
  }
}

export function bindVideoMediaSession(
  video: HTMLVideoElement,
  options: VideoMediaSessionOptions
): VideoMediaSessionHandle {
  const session =
    typeof navigator !== "undefined" && "mediaSession" in navigator
      ? navigator.mediaSession
      : undefined;

  if (!session) {
    return {
      updateMetadata: () => {},
      dispose: () => {},
    };
  }

  let disposed = false;
  let lastPositionSyncAt = 0;
  let metaState = {
    title: options.title,
    artworkSrc: options.artworkSrc,
    artist: options.artist ?? DEFAULT_ARTIST,
  };
  const seekStep = options.seekStepSeconds ?? DEFAULT_SEEK_STEP;

  const applyMetadata = () => {
    if (disposed || typeof MediaMetadata === "undefined") return;
    try {
      session.metadata = new MediaMetadata({
        title: metaState.title || DEFAULT_ARTIST,
        artist: metaState.artist,
        artwork: resolveArtwork(metaState.artworkSrc),
      });
    } catch {
      // 忽略个别 WebView 中 MediaMetadata 构造限制。
    }
  };

  const syncPosition = (force = false) => {
    if (disposed || typeof session.setPositionState !== "function") return;
    const now = Date.now();
    if (!force && now - lastPositionSyncAt < POSITION_UPDATE_INTERVAL_MS) return;
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const position = Math.min(Math.max(video.currentTime || 0, 0), duration);
    const playbackRate =
      Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : 1;
    try {
      session.setPositionState({ duration, position, playbackRate });
      lastPositionSyncAt = now;
    } catch {
      // 忽略无效位置状态。
    }
  };

  const syncPlaybackState = () => {
    if (disposed) return;
    session.playbackState = video.paused || video.ended ? "paused" : "playing";
    syncPosition(true);
  };

  const handlePlayEvent = () => {
    syncPlaybackState();
  };

  const handlePauseEvent = () => {
    syncPlaybackState();
  };

  const handleTimeUpdate = () => {
    syncPosition(false);
  };

  const handleSeekOrRate = () => {
    syncPosition(true);
  };

  const seekBy = (delta: number) => {
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    video.currentTime = Math.min(Math.max(video.currentTime + delta, 0), duration);
    syncPosition(true);
  };

  applyMetadata();
  syncPlaybackState();

  setActionHandlerSafe(session, "play", () => {
    if (options.onPlay) options.onPlay();
    else void video.play().catch(() => undefined);
  });
  setActionHandlerSafe(session, "pause", () => {
    if (options.onPause) options.onPause();
    else video.pause();
  });
  setActionHandlerSafe(session, "stop", () => {
    if (options.onPause) options.onPause();
    else video.pause();
  });
  setActionHandlerSafe(session, "seekbackward", (details) => {
    seekBy(-(details.seekOffset ?? seekStep));
  });
  setActionHandlerSafe(session, "seekforward", (details) => {
    seekBy(details.seekOffset ?? seekStep);
  });
  setActionHandlerSafe(session, "seekto", (details) => {
    if (typeof details.seekTime !== "number" || !Number.isFinite(details.seekTime)) return;
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const clamped = Math.min(Math.max(details.seekTime, 0), duration);
    if (details.fastSeek && typeof video.fastSeek === "function") {
      video.fastSeek(clamped);
    } else {
      video.currentTime = clamped;
    }
    syncPosition(true);
  });
  setActionHandlerSafe(
    session,
    "previoustrack",
    options.onPreviousTrack ? () => options.onPreviousTrack?.() : null
  );
  setActionHandlerSafe(
    session,
    "nexttrack",
    options.onNextTrack ? () => options.onNextTrack?.() : null
  );

  video.addEventListener("play", handlePlayEvent);
  video.addEventListener("playing", handlePlayEvent);
  video.addEventListener("pause", handlePauseEvent);
  video.addEventListener("ended", handlePauseEvent);
  video.addEventListener("loadedmetadata", handleSeekOrRate);
  video.addEventListener("durationchange", handleSeekOrRate);
  video.addEventListener("ratechange", handleSeekOrRate);
  video.addEventListener("seeked", handleSeekOrRate);
  video.addEventListener("timeupdate", handleTimeUpdate);

  return {
    updateMetadata(next) {
      if (disposed) return;
      metaState = {
        title: next.title ?? metaState.title,
        artworkSrc: next.artworkSrc !== undefined ? next.artworkSrc : metaState.artworkSrc,
        artist: next.artist ?? metaState.artist,
      };
      applyMetadata();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      video.removeEventListener("play", handlePlayEvent);
      video.removeEventListener("playing", handlePlayEvent);
      video.removeEventListener("pause", handlePauseEvent);
      video.removeEventListener("ended", handlePauseEvent);
      video.removeEventListener("loadedmetadata", handleSeekOrRate);
      video.removeEventListener("durationchange", handleSeekOrRate);
      video.removeEventListener("ratechange", handleSeekOrRate);
      video.removeEventListener("seeked", handleSeekOrRate);
      video.removeEventListener("timeupdate", handleTimeUpdate);
      for (const action of [
        "play",
        "pause",
        "stop",
        "seekbackward",
        "seekforward",
        "seekto",
        "previoustrack",
        "nexttrack",
      ] as MediaSessionAction[]) {
        setActionHandlerSafe(session, action, null);
      }
      session.playbackState = "none";
    },
  };
}
