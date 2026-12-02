import { AlertCircle, Play, ThumbsUp } from "lucide-react";
import { ShortsHideIcon } from "@/components/icons/ShortsHideIcon";
import type { PlaybackState } from "@/lib/videoSource";
import { selectPlaybackMode } from "@/lib/videoSource";

export type ShortsPlaybackFailure =
  | "media-error"
  | "play-rejected"
  | "loop-restart";

export function ShortsLoadingSpinner({ size }: { size: number }) {
  return (
    <span
      className="shorts-slide__loading-spinner"
      style={{
        "--shorts-spinner-size": `${size}px`,
      } as React.CSSProperties}
      aria-hidden="true"
    />
  );
}

type ShortsSlideOverlaysProps = {
  isActive: boolean;
  isDesktop: boolean;
  shouldLoad: boolean;
  paused: boolean;
  isBuffering: boolean;
  scrubbing: boolean;
  isMarkedHidden: boolean;
  fastActive: boolean;
  keyboardFastPlayback: boolean;
  playbackFailure: ShortsPlaybackFailure | null;
  sourceState: PlaybackState | null;
  sourceMessage: string | null;
  getVideoElement: () => HTMLVideoElement | null;
  onPlaybackRetry: (e: React.MouseEvent<HTMLButtonElement>) => void;
  likeBurst: { key: number; x: number; y: number } | null;
};

export function ShortsSlideOverlays({
  isActive,
  isDesktop,
  shouldLoad,
  paused,
  isBuffering,
  scrubbing,
  isMarkedHidden,
  fastActive,
  keyboardFastPlayback,
  playbackFailure,
  sourceState,
  sourceMessage,
  getVideoElement,
  onPlaybackRetry,
  likeBurst,
}: ShortsSlideOverlaysProps) {
  return (
    <>
      {(fastActive || keyboardFastPlayback) && (
        <div className="shorts-slide__rate-hint" aria-hidden="true">
          2 倍速播放中
        </div>
      )}

      {paused &&
        !sourceState?.processing &&
        !playbackFailure &&
        isActive &&
        !scrubbing &&
        !isMarkedHidden && (
        <div className="shorts-slide__paused" aria-hidden="true">
          <span className="shorts-slide__paused-icon">
            {isDesktop ? (
              <svg viewBox="0 0 32 32" fill="currentColor" focusable="false">
                <path d="M23.5 15.134C24.1667 15.5189 24.1667 16.4811 23.5 16.866L12.25 23.3612C11.5833 23.7461 10.75 23.265 10.75 22.4952V9.50481C10.75 8.73501 11.5833 8.25388 12.25 8.63878L23.5 15.134Z" />
              </svg>
            ) : (
              <Play size={22} fill="currentColor" strokeWidth={1.75} />
            )}
          </span>
        </div>
      )}

      {isBuffering &&
        !sourceState?.processing &&
        !playbackFailure &&
        isActive &&
        shouldLoad &&
        !isMarkedHidden && (
        <div className="shorts-slide__buffering" aria-hidden="true">
          <ShortsLoadingSpinner size={30} />
        </div>
      )}

      {sourceState?.processing && isActive && shouldLoad && !isMarkedHidden && (
        <div className="shorts-slide__processing" role="status" aria-live="polite">
          <ShortsLoadingSpinner size={30} />
          <span>{sourceState.notice || "视频正在转码，完成后将自动播放"}</span>
        </div>
      )}

      {playbackFailure && isActive && !isMarkedHidden && (
        <div
          className="shorts-slide__playback-error"
          role="alert"
          data-playback-failure={playbackFailure}
          onClick={(e) => e.stopPropagation()}
        >
          <AlertCircle size={28} aria-hidden="true" />
          <div className="shorts-slide__playback-error-title">播放失败</div>
          {sourceMessage && (
            <div className="shorts-slide__playback-error-message">{sourceMessage}</div>
          )}
          <button
            type="button"
            className="shorts-slide__playback-retry"
            onClick={onPlaybackRetry}
          >
            重试播放
          </button>
          {sourceState?.error?.recoveryModes.map((mode) => (
            <button
              key={mode}
              type="button"
              className="shorts-slide__playback-retry"
              onClick={() => {
                const video = getVideoElement();
                if (video) selectPlaybackMode(video, mode);
              }}
            >
              {mode === "original" ? "尝试原画播放" : "切换兼容播放"}
            </button>
          ))}
        </div>
      )}

      {isMarkedHidden && (
        <div className="shorts-slide__hidden-overlay" onClick={(e) => e.stopPropagation()}>
          <ShortsHideIcon size={38} style={{ color: "#ff4060" }} />
          <div className="shorts-slide__hidden-title">已隐藏该视频</div>
        </div>
      )}

      {likeBurst && (
        <div
          key={likeBurst.key}
          className="shorts-slide__like-burst"
          style={{ left: likeBurst.x, top: likeBurst.y }}
          aria-hidden="true"
        >
          <ThumbsUp size={80} fill="currentColor" strokeWidth={1.5} />
        </div>
      )}
    </>
  );
}
