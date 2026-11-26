import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import { hideVideo, type ShortsItem } from "@/data/videos";
import {
  copyExistingVideoShareURL,
  createAndCopyVideoShare,
} from "@/lib/videoShareClipboard";
import type { ShortsLoopDebugProbe } from "./ShortsDebugHud";
import { ShortsPlaybackControls } from "./ShortsPlaybackControls";
import { ShortsSlideActionRail } from "./ShortsSlideActionRail";
import { ShortsSlideOverlays } from "./ShortsSlideOverlays";
import { ShortsSlideProgressBar } from "./ShortsSlideProgressBar";
import { adjacentShortsSlide, formatClock } from "./shortsFormat";
import type { useShortsAudio } from "./useShortsAudio";
import type { ShortsKeyboardSeekPreview } from "./useShortsKeyboard";
import { useShortsPlaybackPreferences } from "./useShortsPlaybackPreferences";
import { useShortsSlideGestures } from "./useShortsSlideGestures";
import { useShortsSlidePlayback } from "./useShortsSlidePlayback";
import { useShortsViewTracker } from "./useShortsViewTracker";

export type ShortsSlideProps = {
  item: ShortsItem;
  itemKey: string;
  index: number;
  isActive: boolean;
  isDesktop: boolean;
  usesIOSLoopControl: boolean;
  canGoPrevious: boolean;
  canGoNext: boolean;
  shouldRenderContent: boolean;
  keyboardSeekPreview?: Pick<ShortsKeyboardSeekPreview, "currentTime" | "duration">;
  keyboardFastPlayback: boolean;
  videoSlotRef: (el: HTMLDivElement | null) => void;
  getVideoForIndex: (index: number) => HTMLVideoElement | null;
  muted: boolean;
  playWithAudioFallback: ReturnType<typeof useShortsAudio>["playWithAudioFallback"];
  onToggleMute: () => void;
  volume: number | undefined;
  onVolumeChange: (volume: number) => void;
  autoAdvance: boolean;
  onAutoAdvanceChange: (enabled: boolean) => void;
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  clearScreen: boolean;
  fullscreenSupported: boolean;
  isFullscreen: boolean;
  onRequestFullscreen: () => Promise<boolean>;
  onClearScreenChange: (clear: boolean) => void;
  onLikeToggle: (videoId: string, liked: boolean) => Promise<number | null>;
  hasLiked: (videoId: string, serverReaction?: ShortsItem["reaction"]) => boolean;
  registerKeyboardLikeHandler: (itemKey: string, handler: (() => void) | null) => void;
  canHide: boolean;
  onHideSuccess: (itemKey: string) => void;
  onGoToSlide: (slide: HTMLElement) => void;
  onActiveReadyForPreload: (index: number) => void;
  onActiveNeedsPriority: (index: number) => void;
  onSourceCached: (videoId: string) => void;
  onUserPausedChange: (index: number, isPaused: boolean) => void;
  isVideoPausedByUser: (index: number) => boolean;
  viewedIdsRef: React.MutableRefObject<Set<string>>;
  onRouteClick: (event: React.MouseEvent<HTMLAnchorElement>, destination: string) => void;
  showHud: (text: string, icon?: React.ReactNode) => void;
  onShareCopied: () => void;
  loopDebugProbeRef?: React.MutableRefObject<ShortsLoopDebugProbe | null>;
};

function ShortsSlideImpl({
  item,
  itemKey,
  index,
  isActive,
  isDesktop,
  usesIOSLoopControl,
  canGoPrevious,
  canGoNext,
  shouldRenderContent,
  keyboardSeekPreview,
  keyboardFastPlayback,
  videoSlotRef,
  getVideoForIndex,
  muted,
  playWithAudioFallback,
  onToggleMute,
  volume,
  onVolumeChange,
  autoAdvance,
  onAutoAdvanceChange,
  playbackRate,
  onPlaybackRateChange,
  clearScreen,
  fullscreenSupported,
  isFullscreen,
  onRequestFullscreen,
  onClearScreenChange,
  onLikeToggle,
  hasLiked,
  registerKeyboardLikeHandler,
  canHide,
  onHideSuccess,
  onGoToSlide,
  onActiveReadyForPreload,
  onActiveNeedsPriority,
  onSourceCached,
  onUserPausedChange,
  isVideoPausedByUser,
  viewedIdsRef,
  onRouteClick,
  showHud,
  onShareCopied,
  loopDebugProbeRef,
}: ShortsSlideProps) {
  const slideRef = useRef<HTMLElement | null>(null);
  const indexRef = useRef(index);
  const isActiveRef = useRef(isActive);
  indexRef.current = index;
  isActiveRef.current = isActive;

  const getVideoElement = useCallback(
    () => (isActiveRef.current ? getVideoForIndex(indexRef.current) : null),
    [getVideoForIndex]
  );

  const [isMarkedHidden, setIsMarkedHidden] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const pendingShareURLRef = useRef("");
  useEffect(() => {
    pendingShareURLRef.current = "";
  }, [item.id]);

  const [isLiked, setIsLiked] = useState(() => hasLiked(item.id, item.reaction));
  const [likeCount, setLikeCount] = useState(item.likes ?? 0);
  const [heartBurst, setHeartBurst] = useState<{ key: number; x: number; y: number } | null>(null);
  const heartBurstTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (heartBurstTimerRef.current !== null) window.clearTimeout(heartBurstTimerRef.current);
    },
    []
  );
  useEffect(() => {
    setIsLiked(hasLiked(item.id, item.reaction));
  }, [hasLiked, item.id, item.reaction]);

  const playback = useShortsSlidePlayback({
    item,
    index,
    isActive,
    usesIOSLoopControl,
    muted,
    isMarkedHidden,
    keyboardSeekPreview,
    getVideoElement,
    playWithAudioFallback,
    onClearScreenChange,
    onActiveReadyForPreload,
    onActiveNeedsPriority,
    onSourceCached,
    onUserPausedChange,
    isVideoPausedByUser,
    showHud,
    loopDebugProbeRef,
  });

  useShortsViewTracker({
    videoId: item.id,
    isActive: isActive && !isMarkedHidden && playback.playbackFailure === null,
    getVideoElement,
    viewedIdsRef,
  });

  function showHeartBurst(x: number, y: number) {
    if (heartBurstTimerRef.current !== null) window.clearTimeout(heartBurstTimerRef.current);
    setHeartBurst({ key: Date.now(), x, y });
    heartBurstTimerRef.current = window.setTimeout(() => {
      heartBurstTimerRef.current = null;
      setHeartBurst(null);
    }, 700);
  }

  function setLiked(liked: boolean) {
    setIsLiked(liked);
    void onLikeToggle(item.id, liked).then((serverLikes) => {
      if (serverLikes === null) setIsLiked(!liked);
      else setLikeCount(serverLikes);
    });
  }

  function handleDoubleClickLike(x: number, y: number) {
    showHeartBurst(x, y);
    if (!isLiked) setLiked(true);
  }

  const keyboardLikeHandlerRef = useRef<() => void>(() => undefined);
  keyboardLikeHandlerRef.current = () => {
    if (!isActiveRef.current || isMarkedHidden) return;
    const slideRect = slideRef.current?.getBoundingClientRect();
    if (!slideRect) return;
    handleDoubleClickLike(slideRect.width / 2, slideRect.height / 2);
  };

  useEffect(() => {
    const handleKeyboardLike = () => keyboardLikeHandlerRef.current();
    registerKeyboardLikeHandler(itemKey, handleKeyboardLike);
    return () => registerKeyboardLikeHandler(itemKey, null);
  }, [itemKey, registerKeyboardLikeHandler]);

  function handleHeartClick(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    const willLike = !isLiked;
    if (willLike) {
      const slideRect = slideRef.current?.getBoundingClientRect();
      const btnRect = e.currentTarget.getBoundingClientRect();
      if (slideRect) {
        showHeartBurst(
          btnRect.left + btnRect.width / 2 - slideRect.left,
          btnRect.top + btnRect.height / 2 - slideRect.top
        );
      }
    }
    setLiked(willLike);
  }

  async function handleShareClick(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    if (isSharing) return;
    setIsSharing(true);
    try {
      if (pendingShareURLRef.current) {
        await copyExistingVideoShareURL(pendingShareURLRef.current);
      } else {
        const result = await createAndCopyVideoShare(item.id);
        if (!result.copied) {
          pendingShareURLRef.current = result.url;
          showHud("请再次点击分享按钮");
          return;
        }
      }
      pendingShareURLRef.current = "";
      onShareCopied();
    } catch {
      showHud(
        pendingShareURLRef.current ? "复制失败，请重试" : "分享失败，请重试",
        <AlertCircle size={16} />
      );
    } finally {
      setIsSharing(false);
    }
  }

  function handleHideClick(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    setIsMarkedHidden(true);
    void hideVideo(item.id)
      .then((res) => {
        if (res.ok) {
          onHideSuccess(itemKey);
        } else {
          setIsMarkedHidden(false);
          showHud("操作失败，请重试", <AlertCircle size={16} />);
        }
      })
      .catch(() => {
        setIsMarkedHidden(false);
        showHud("网络请求出错", <AlertCircle size={16} />);
      });
  }

  function goToAdjacentSlide(direction: -1 | 1) {
    const target = adjacentShortsSlide(slideRef.current, direction);
    if (target) onGoToSlide(target);
  }

  const {
    handleProgressPointerDown,
    handleProgressPointerMove,
    handleProgressPointerEnd,
  } = useShortsSlideGestures({
    getVideoElement,
    shouldMount: isActive,
    surfaceRef: slideRef,
    disabled: !isActive || isMarkedHidden || playback.playbackFailure !== null,
    scrubbingRef: playback.scrubbingRef,
    setScrubbing: playback.setScrubbing,
    setFastActive: playback.setFastActive,
    setCurrentTime: playback.updateCurrentTime,
    getSeekDuration: playback.getSeekDuration,
    onSingleTap: playback.togglePlay,
    onDoubleTap: handleDoubleClickLike,
    shouldResumeImmediately: playback.shouldResumeImmediately,
    onImmediateResume: playback.handleImmediateResume,
    onClearScreenChange,
  });

  useShortsPlaybackPreferences({
    getVideoElement,
    shouldMount: isActive,
    usesSharedVideo: usesIOSLoopControl,
    isActive,
    canGoNext,
    autoAdvance,
    playbackRate,
    isTemporarilyAccelerated: playback.fastActive || keyboardFastPlayback,
    onAdvance: () => goToAdjacentSlide(1),
  });

  if (!shouldRenderContent) {
    return (
      <article
        ref={slideRef}
        className="shorts-slide"
        data-shorts-slide=""
        data-index={index}
        data-feed-key={itemKey}
        data-active={isActive}
      />
    );
  }

  const detailPath = `/video/${encodeURIComponent(item.id)}`;

  return (
    <article
      ref={slideRef}
      className="shorts-slide"
      data-shorts-slide=""
      data-index={index}
      data-feed-key={itemKey}
      data-active={isActive}
    >
      <div
        className="shorts-slide__layout"
        style={{ "--shorts-media-aspect": playback.mediaAspectRatio } as React.CSSProperties}
      >
        <div className="shorts-slide__content">
          <div className="shorts-slide__main">
            <div className="shorts-slide__player">
              <div
                className="shorts-slide__bg"
                style={{ backgroundImage: `url(${item.backgroundPoster || item.poster})` }}
                aria-hidden="true"
              />

              {/* 所有平台共用同一个插槽，真实 <video> 由 ShortsPlayerPool 统一池化挂载。 */}
              <div ref={videoSlotRef} className="shorts-slide__video-slot" />

              <img
                className="shorts-slide__poster"
                src={item.poster}
                alt=""
                aria-hidden="true"
                loading="lazy"
                onLoad={playback.handlePosterLoad}
              />

              <ShortsSlideOverlays
                isActive={isActive}
                isDesktop={isDesktop}
                shouldLoad={isActive}
                paused={playback.paused}
                isBuffering={playback.isBuffering}
                scrubbing={playback.scrubbing}
                isMarkedHidden={isMarkedHidden}
                fastActive={playback.fastActive}
                keyboardFastPlayback={keyboardFastPlayback}
                playbackFailure={playback.playbackFailure}
                sourceState={playback.sourceState}
                sourceMessage={playback.sourceMessage}
                getVideoElement={getVideoElement}
                onPlaybackRetry={playback.handlePlaybackRetry}
                heartBurst={heartBurst}
              />

              <ShortsSlideProgressBar
                isActive={isActive}
                shouldLoad={isActive}
                isMarkedHidden={isMarkedHidden}
                hasPlaybackFailure={playback.playbackFailure !== null}
                scrubbing={playback.scrubbing}
                scrubbingRef={playback.scrubbingRef}
                duration={playback.duration}
                durationRef={playback.durationRef}
                currentTimeRef={playback.currentTimeRef}
                progressTrackRef={playback.progressTrackRef}
                progressTimeRef={playback.progressTimeRef}
                progressHoverTimeRef={playback.progressHoverTimeRef}
                onPointerDown={handleProgressPointerDown}
                onPointerMove={handleProgressPointerMove}
                onPointerEnd={handleProgressPointerEnd}
              />

              {isActive && !isMarkedHidden && (
                <ShortsPlaybackControls
                  paused={playback.paused}
                  disabled={playback.playbackFailure !== null}
                  clockRef={playback.playbackTimeRef}
                  clock={`${formatClock(playback.currentTimeRef.current)} / ${formatClock(playback.duration)}`}
                  onTogglePlay={playback.togglePlay}
                  muted={muted}
                  onToggleMute={onToggleMute}
                  volume={volume ?? 1}
                  onVolumeChange={onVolumeChange}
                  autoAdvance={autoAdvance}
                  onAutoAdvanceChange={onAutoAdvanceChange}
                  clearScreen={clearScreen}
                  onClearScreenChange={onClearScreenChange}
                  playbackRate={playbackRate}
                  onPlaybackRateChange={onPlaybackRateChange}
                  fullscreenSupported={fullscreenSupported}
                  isFullscreen={isFullscreen}
                  onRequestFullscreen={onRequestFullscreen}
                />
              )}
            </div>

            <div className="shorts-slide__overlay">
              <h2 className="shorts-slide__title">{item.title}</h2>
            </div>
          </div>

          <ShortsSlideActionRail
            detailPath={detailPath}
            sourceLabel={item.sourceLabel}
            isDesktop={isDesktop}
            isActive={isActive}
            isLiked={isLiked}
            likeCount={likeCount}
            isSharing={isSharing}
            canHide={canHide}
            isMarkedHidden={isMarkedHidden}
            canGoPrevious={canGoPrevious}
            canGoNext={canGoNext}
            onRouteClick={onRouteClick}
            onHeartClick={handleHeartClick}
            onShareClick={handleShareClick}
            onHideClick={handleHideClick}
            onStep={goToAdjacentSlide}
          />
        </div>
      </div>
    </article>
  );
}

export const ShortsSlide = memo(ShortsSlideImpl);
