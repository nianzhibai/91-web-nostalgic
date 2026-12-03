import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  applyVideoMutedState,
  averageBytesPerSecond,
  clamp,
  normalizeVideoPlaybackRate,
  preloadBufferSecondsFor,
  preloadKeepSecondsFor,
  videoBufferIsCritical,
  videoHasBufferedData,
  videoHasComfortableBuffer,
} from "@91/client/shorts";
import type { ShortsItem } from "@/data/videos";
import {
  PLAYBACK_SOURCE_CHANGE,
  PLAYBACK_SOURCE_ERROR,
  PLAYBACK_SOURCE_READY,
  playbackSourceError,
  playbackSourceState,
  retryVideoSource,
  videoSourceLoading,
  type PlaybackState,
} from "@/lib/videoSource";
import type { ShortsLoopDebugProbe } from "./ShortsDebugHud";
import type { ShortsPlaybackFailure } from "./ShortsSlideOverlays";
import type { useShortsAudio } from "./useShortsAudio";
import type { ShortsKeyboardSeekPreview } from "./useShortsKeyboard";
import { useShortsLoopWatchdog } from "./useShortsLoopWatchdog";
import { formatClock, getMediaErrorName } from "./shortsFormat";
import type { ShortsSlideTelemetryCallbacks } from "@/lib/useShortsTelemetry";

// WebKit 会在极短的解码抖动中发 waiting。延迟一点再展示，避免视频画面
// 仍在连续推进时闪出或残留加载图标。
const SHORTS_BUFFERING_INDICATOR_DELAY_MS = 180;

export type ShortsSlidePlaybackOptions = {
  item: ShortsItem;
  index: number;
  isActive: boolean;
  usesIOSLoopControl: boolean;
  muted: boolean;
  isMarkedHidden: boolean;
  keyboardSeekPreview?: Pick<ShortsKeyboardSeekPreview, "currentTime" | "duration">;
  getVideoElement: () => HTMLVideoElement | null;
  playWithAudioFallback: ReturnType<typeof useShortsAudio>["playWithAudioFallback"];
  onClearScreenChange: (clear: boolean) => void;
  onActiveReadyForPreload: (index: number) => void;
  onActiveNeedsPriority: (index: number) => void;
  onSourceCached: (videoId: string) => void;
  onUserPausedChange: (index: number, isPaused: boolean) => void;
  isVideoPausedByUser: (index: number) => boolean;
  showHud: (text: string, icon?: React.ReactNode) => void;
  telemetry?: ShortsSlideTelemetryCallbacks;
  loopDebugProbeRef?: React.MutableRefObject<ShortsLoopDebugProbe | null>;
};

export function useShortsSlidePlayback(options: ShortsSlidePlaybackOptions) {
  const {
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
    telemetry,
    loopDebugProbeRef,
  } = options;

  const isActiveRef = useRef(isActive);
  const mutedRef = useRef(muted);
  const indexRef = useRef(index);
  const telemetryRef = useRef(telemetry);
  isActiveRef.current = isActive;
  mutedRef.current = muted;
  indexRef.current = index;
  telemetryRef.current = telemetry;

  const hasStartedPlayingRef = useRef(false);
  const hasPresentedPlaybackRef = useRef(false);
  const lastObservedMediaTimeRef = useRef<number | null>(null);
  const playbackMotionFrameCountRef = useRef(0);
  const bufferingIndicatorTimerRef = useRef<number | null>(null);

  const isPausedByUser = useCallback(
    () => isVideoPausedByUser(indexRef.current),
    [isVideoPausedByUser]
  );
  const setPausedByUser = useCallback(
    (isPaused: boolean) => onUserPausedChange(indexRef.current, isPaused),
    [onUserPausedChange]
  );
  const needsPriority = useCallback(
    () => onActiveNeedsPriority(indexRef.current),
    [onActiveNeedsPriority]
  );
  const readyForPreload = useCallback(
    () => onActiveReadyForPreload(indexRef.current),
    [onActiveReadyForPreload]
  );

  const [paused, setPaused] = useState(false);
  const [playbackFailure, setPlaybackFailure] = useState<ShortsPlaybackFailure | null>(null);
  const [sourceMessage, setSourceMessage] = useState<string | null>(null);
  const [sourceState, setSourceState] = useState<PlaybackState | null>(null);
  const [fastActive, setFastActive] = useState(false);
  const [mediaAspectRatio, setMediaAspectRatio] = useState(9 / 16);
  const hasMediaDimensionsRef = useRef(false);

  const [isBuffering, setIsBufferingState] = useState(false);
  const isBufferingRef = useRef(false);

  const preloadBufferSeconds = preloadBufferSecondsFor(averageBytesPerSecond(item));
  const preloadKeepSeconds = preloadKeepSecondsFor(preloadBufferSeconds);

  const [duration, setDuration] = useState(0);
  const durationRef = useRef(0);
  const currentTimeRef = useRef(0);
  const progressTrackRef = useRef<HTMLDivElement | null>(null);
  const progressTimeRef = useRef<HTMLDivElement | null>(null);
  const progressHoverTimeRef = useRef<HTMLSpanElement | null>(null);
  const playbackTimeRef = useRef<HTMLSpanElement | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const scrubbingRef = useRef(false);
  const lastKeyboardSeekPreviewTimeRef = useRef<number | null>(null);
  const keyboardSeekPreviewRef = useRef(keyboardSeekPreview);
  keyboardSeekPreviewRef.current = keyboardSeekPreview;

  const handlePosterLoad = useCallback((event: React.SyntheticEvent<HTMLImageElement>) => {
    if (hasMediaDimensionsRef.current) return;
    const { naturalWidth, naturalHeight } = event.currentTarget;
    if (naturalWidth > 0 && naturalHeight > 0) {
      setMediaAspectRatio(naturalWidth / naturalHeight);
    }
  }, []);

  const writeProgressDisplay = useCallback(
    (time: number, knownDuration = durationRef.current) => {
      const safeTime = Number.isFinite(time) && time > 0 ? time : 0;
      const safeDuration =
        Number.isFinite(knownDuration) && knownDuration > 0 ? knownDuration : 0;
      const ratio = safeDuration > 0 ? clamp(safeTime / safeDuration, 0, 1) : 0;
      progressTrackRef.current?.style.setProperty("--progress", String(ratio));
      const clock = `${formatClock(safeTime)} / ${formatClock(safeDuration)}`;
      if (progressTimeRef.current) {
        progressTimeRef.current.textContent = clock;
      }
      if (playbackTimeRef.current && playbackTimeRef.current.textContent !== clock) {
        playbackTimeRef.current.textContent = clock;
      }
    },
    []
  );

  const updateCurrentTime = useCallback(
    (nextTime: number, forceDisplay = false) => {
      const safeTime = Number.isFinite(nextTime) && nextTime > 0 ? nextTime : 0;
      currentTimeRef.current = safeTime;
      if (!forceDisplay && keyboardSeekPreviewRef.current) return;
      writeProgressDisplay(safeTime);
    },
    [writeProgressDisplay]
  );

  const updateDuration = useCallback(
    (nextDuration: number) => {
      const safeDuration =
        Number.isFinite(nextDuration) && nextDuration > 0 ? nextDuration : 0;
      durationRef.current = safeDuration;
      setDuration((previous) => (previous === safeDuration ? previous : safeDuration));
      writeProgressDisplay(currentTimeRef.current, safeDuration);
    },
    [writeProgressDisplay]
  );

  useLayoutEffect(() => {
    if (keyboardSeekPreview) {
      lastKeyboardSeekPreviewTimeRef.current = keyboardSeekPreview.currentTime;
      writeProgressDisplay(keyboardSeekPreview.currentTime, keyboardSeekPreview.duration);
      return;
    }
    const lastPreviewTime = lastKeyboardSeekPreviewTimeRef.current;
    if (lastPreviewTime === null) return;
    lastKeyboardSeekPreviewTimeRef.current = null;
    updateCurrentTime(lastPreviewTime, true);
  }, [keyboardSeekPreview, updateCurrentTime, writeProgressDisplay]);

  useLayoutEffect(() => {
    if (keyboardSeekPreview) {
      writeProgressDisplay(keyboardSeekPreview.currentTime, keyboardSeekPreview.duration);
      return;
    }
    writeProgressDisplay(currentTimeRef.current, durationRef.current);
  }, [duration, isActive, isMarkedHidden, keyboardSeekPreview, scrubbing, writeProgressDisplay]);

  const clearBufferingIndicatorTimer = useCallback(() => {
    if (bufferingIndicatorTimerRef.current === null) return;
    window.clearTimeout(bufferingIndicatorTimerRef.current);
    bufferingIndicatorTimerRef.current = null;
  }, []);

  const setIsBuffering = useCallback(
    (next: boolean) => {
      if (!next) clearBufferingIndicatorTimer();
      if (next) playbackMotionFrameCountRef.current = 0;
      isBufferingRef.current = next;
      setIsBufferingState(next);
    },
    [clearBufferingIndicatorTimer]
  );

  const scheduleBufferingIndicator = useCallback(
    (shouldStillShow: () => boolean) => {
      if (isBufferingRef.current || bufferingIndicatorTimerRef.current !== null) return;
      bufferingIndicatorTimerRef.current = window.setTimeout(() => {
        bufferingIndicatorTimerRef.current = null;
        if (!shouldStillShow()) return;
        setIsBuffering(true);
      }, SHORTS_BUFFERING_INDICATOR_DELAY_MS);
    },
    [setIsBuffering]
  );

  const exposePlaybackFailure = useCallback(
    (failure: ShortsPlaybackFailure) => {
      hasStartedPlayingRef.current = false;
      hasPresentedPlaybackRef.current = false;
      playbackMotionFrameCountRef.current = 0;
      scrubbingRef.current = false;
      setScrubbing(false);
      setFastActive(false);
      setPlaybackFailure(failure);
      if (isActiveRef.current) onClearScreenChange(false);
      setPaused(true);
      setIsBuffering(false);
      telemetryRef.current?.onPause();
      needsPriority();
    },
    [needsPriority, onClearScreenChange, setIsBuffering]
  );

  const markLoopPresentedRef = useRef<() => void>(() => undefined);

  const confirmPresentedPlayback = useCallback(
    (mediaTime?: number) => {
      markLoopPresentedRef.current();
      hasStartedPlayingRef.current = true;
      hasPresentedPlaybackRef.current = true;
      playbackMotionFrameCountRef.current = 0;
      setPlaybackFailure(null);
      setPaused(false);
      setIsBuffering(false);
      telemetryRef.current?.markPresented();
      if (mediaTime !== undefined && Number.isFinite(mediaTime) && !scrubbingRef.current) {
        updateCurrentTime(mediaTime);
        if (!document.hidden) {
          const video = getVideoElement();
          if (video && !video.paused && !video.ended && !video.seeking) {
            const knownDuration =
              Number.isFinite(video.duration) && video.duration > 0
                ? video.duration
                : durationRef.current || undefined;
            telemetryRef.current?.onTimeUpdate(mediaTime, knownDuration, true);
          }
        }
      }
    },
    [getVideoElement, setIsBuffering, updateCurrentTime]
  );

  const {
    loopRestartPendingRef,
    clearLoopRestartWatchdog,
    resetLoopRestartState,
    markLoopPresented,
  } = useShortsLoopWatchdog({
    enabled: usesIOSLoopControl,
    itemId: item.id,
    isActive,
    isActiveRef,
    shouldLoad: isActive,
    shouldLoadRef: isActiveRef,
    mutedRef,
    scrubbingRef,
    hasStartedPlayingRef,
    isBufferingRef,
    lastObservedMediaTimeRef,
    playbackMotionFrameCountRef,
    getVideoElement,
    isPausedByUser,
    needsPriority,
    setPaused,
    setFastActive,
    updateCurrentTime,
    scheduleBufferingIndicator,
    confirmPresentedPlayback,
    exposePlaybackFailure,
    loopDebugProbeRef,
  });
  markLoopPresentedRef.current = markLoopPresented;

  useEffect(() => clearBufferingIndicatorTimer, [clearBufferingIndicatorTimer]);

  // 订阅播放源状态事件（原画/兼容切换、转码中、失败）
  useEffect(() => {
    if (!isActive) return;
    const video = getVideoElement();
    if (!video) return;

    const handleSourceFailure = () => {
      const message = playbackSourceError(video);
      if (!message) return;
      setSourceMessage(message);
      exposePlaybackFailure("media-error");
    };
    let previousNotice: string | null = null;
    const handleSourceChange = () => {
      const state = playbackSourceState(video);
      setSourceState(state);
      if (state && !state.error) {
        setSourceMessage(null);
        setPlaybackFailure(null);
      }
      if (state?.notice && state.notice !== previousNotice) showHud(state.notice);
      previousNotice = state?.notice ?? null;
    };
    const handleSourceReady = () => {
      setSourceMessage(null);
      setPlaybackFailure(null);
    };

    video.addEventListener(PLAYBACK_SOURCE_ERROR, handleSourceFailure);
    video.addEventListener(PLAYBACK_SOURCE_READY, handleSourceReady);
    video.addEventListener(PLAYBACK_SOURCE_CHANGE, handleSourceChange);
    handleSourceChange();
    handleSourceFailure();
    return () => {
      video.removeEventListener(PLAYBACK_SOURCE_ERROR, handleSourceFailure);
      video.removeEventListener(PLAYBACK_SOURCE_READY, handleSourceReady);
      video.removeEventListener(PLAYBACK_SOURCE_CHANGE, handleSourceChange);
    };
  }, [exposePlaybackFailure, getVideoElement, isActive, item.id, showHud]);

  // 每次成为当前屏时主动起播，处理 AbortError 重试与自动播放策略静音回退。
  useEffect(() => {
    if (!isActive) return;
    const video = getVideoElement();
    if (!video) return;

    let disposed = false;
    let retryCount = 0;
    let retryTimer: number | null = null;

    const canContinue = () =>
      !disposed &&
      getVideoElement() === video &&
      isActiveRef.current &&
      video.dataset.shortsVideoId === item.id &&
      !isPausedByUser();

    const markPlayBlocked = () => {
      if (!canContinue()) return;
      setPlaybackFailure(null);
      setIsBuffering(false);
      setPaused(true);
      needsPriority();
    };

    const markPlayFailed = () => {
      if (!canContinue() || videoSourceLoading(video)) return;
      exposePlaybackFailure("play-rejected");
    };

    const attemptPlay = () => {
      if (!canContinue() || !video.paused) return;
      if (videoSourceLoading(video) || playbackSourceError(video)) return;
      video.playsInline = true;
      setPaused(false);
      if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        setIsBuffering(true);
      }

      playWithAudioFallback(video, canContinue).catch((error: unknown) => {
        if (!canContinue()) return;
        const errorName = getMediaErrorName(error);
        if (errorName === "AbortError" && retryCount < 2) {
          retryCount += 1;
          if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
            setIsBuffering(true);
          }
          retryTimer = window.setTimeout(attemptPlay, retryCount * 120);
          return;
        }
        if (errorName === "NotAllowedError") {
          markPlayBlocked();
          return;
        }
        markPlayFailed();
      });
    };

    const retryWhenReady = () => {
      if (canContinue() && video.paused) attemptPlay();
    };

    video.addEventListener("loadeddata", retryWhenReady);
    video.addEventListener(PLAYBACK_SOURCE_READY, retryWhenReady);
    video.addEventListener("canplay", retryWhenReady);
    if (isPausedByUser()) {
      video.pause();
      setPaused(true);
      setIsBuffering(false);
    } else if (video.paused) {
      attemptPlay();
    } else {
      setPaused(false);
      setIsBuffering(video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
    }

    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      video.removeEventListener("loadeddata", retryWhenReady);
      video.removeEventListener(PLAYBACK_SOURCE_READY, retryWhenReady);
      video.removeEventListener("canplay", retryWhenReady);
    };
  }, [
    exposePlaybackFailure,
    getVideoElement,
    isActive,
    isPausedByUser,
    item.id,
    needsPriority,
    playWithAudioFallback,
    setIsBuffering,
  ]);

  // 离开活跃屏时重置瞬时 UI 状态。
  useEffect(() => {
    if (!isActive) {
      if (usesIOSLoopControl) resetLoopRestartState();
      hasStartedPlayingRef.current = false;
      hasPresentedPlaybackRef.current = false;
      setPlaybackFailure(null);
      setPaused(false);
      setScrubbing(false);
      scrubbingRef.current = false;
      setIsBuffering(false);
    }
  }, [isActive, resetLoopRestartState, setIsBuffering, usesIOSLoopControl]);

  // 静音同步到当前活跃视频。
  useEffect(() => {
    const video = getVideoElement();
    if (video && isActive) {
      applyVideoMutedState(video, muted);
    }
  }, [getVideoElement, isActive, muted]);

  // 被隐藏时立刻暂停。
  useEffect(() => {
    const video = getVideoElement();
    if (isMarkedHidden && video) {
      telemetryRef.current?.onPause();
      try {
        video.pause();
      } catch {
        // ignore
      }
    }
  }, [getVideoElement, isMarkedHidden]);

  // 绑定活跃屏媒体事件（时长、进度、缓冲、预载高低水位、错误处理）。
  useEffect(() => {
    if (!isActive) return;
    const video = getVideoElement();
    if (!video) return;

    const usesPresentedFrameProgress =
      usesIOSLoopControl &&
      typeof video.requestVideoFrameCallback === "function" &&
      typeof video.cancelVideoFrameCallback === "function";
    const belongsToSlide = () =>
      isActiveRef.current && video.dataset.shortsVideoId === item.id;

    function syncActivePreloadReadiness(currentVideo: HTMLVideoElement) {
      if (!isActiveRef.current || isPausedByUser()) return;
      if (currentVideo.paused || currentVideo.ended || !hasStartedPlayingRef.current) {
        needsPriority();
        return;
      }
      if (videoHasComfortableBuffer(currentVideo, preloadBufferSeconds)) {
        readyForPreload();
      } else if (videoBufferIsCritical(currentVideo, preloadKeepSeconds)) {
        needsPriority();
      }
    }

    const handleLoaded = () => {
      if (!belongsToSlide()) return;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        hasMediaDimensionsRef.current = true;
        setMediaAspectRatio(video.videoWidth / video.videoHeight);
      }
      updateDuration(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0);
      if (
        !usesPresentedFrameProgress &&
        !loopRestartPendingRef.current &&
        !video.seeking &&
        !scrubbingRef.current
      ) {
        updateCurrentTime(video.currentTime || 0);
      }
    };

    const handleTime = () => {
      if (!belongsToSlide()) return;
      const mediaTime = video.currentTime || 0;
      const previousMediaTime = lastObservedMediaTimeRef.current;
      lastObservedMediaTimeRef.current = mediaTime;
      const mediaTimeAdvanced =
        previousMediaTime !== null &&
        (mediaTime > previousMediaTime + 0.001 ||
          (!usesIOSLoopControl && mediaTime + 0.25 < previousMediaTime));

      if (
        !usesPresentedFrameProgress &&
        !loopRestartPendingRef.current &&
        !video.seeking &&
        !scrubbingRef.current
      ) {
        updateCurrentTime(mediaTime);
      }
      if (
        !usesPresentedFrameProgress &&
        mediaTimeAdvanced &&
        !video.paused &&
        !video.ended &&
        !video.seeking &&
        !isPausedByUser() &&
        (loopRestartPendingRef.current || !hasStartedPlayingRef.current || isBufferingRef.current)
      ) {
        confirmPresentedPlayback(mediaTime);
      }
      if (
        (hasStartedPlayingRef.current || mediaTimeAdvanced) &&
        !loopRestartPendingRef.current &&
        !video.seeking &&
        !scrubbingRef.current &&
        !video.paused &&
        !video.ended &&
        !isPausedByUser() &&
        !document.hidden
      ) {
        const knownDuration =
          Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : durationRef.current || undefined;
        telemetryRef.current?.onTimeUpdate(mediaTime, knownDuration, true);
      }
      syncActivePreloadReadiness(video);
    };

    const handleWaiting = () => {
      if (!belongsToSlide()) return;
      telemetryRef.current?.onPause();
      if (video.paused || isPausedByUser()) {
        setIsBuffering(false);
        return;
      }
      hasStartedPlayingRef.current = false;
      playbackMotionFrameCountRef.current = 0;
      needsPriority();
      scheduleBufferingIndicator(
        () =>
          belongsToSlide() &&
          !hasStartedPlayingRef.current &&
          !video.paused &&
          !video.ended &&
          !isPausedByUser()
      );
    };

    const handleCanPlay = () => {
      if (!belongsToSlide() || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
      onSourceCached(item.id);
      if (isPausedByUser()) {
        video.pause();
        setPaused(true);
        setIsBuffering(false);
        return;
      }
      syncActivePreloadReadiness(video);
    };

    const handlePlaying = () => {
      if (!belongsToSlide() || video.paused) return;
      onSourceCached(item.id);
      if (isPausedByUser()) {
        video.pause();
        setPaused(true);
        setIsBuffering(false);
        return;
      }
      if (usesIOSLoopControl) {
        setPaused(false);
      } else {
        confirmPresentedPlayback();
      }
      syncActivePreloadReadiness(video);
    };

    const handleProgress = () => {
      if (!belongsToSlide()) return;
      syncActivePreloadReadiness(video);
      if (videoHasBufferedData(video)) {
        onSourceCached(item.id);
      }
    };

    const handlePlay = () => {
      if (!belongsToSlide()) return;
      if (isPausedByUser()) {
        video.pause();
        setPaused(true);
        setIsBuffering(false);
        return;
      }
      setPaused(false);
      if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        hasStartedPlayingRef.current = false;
        setIsBuffering(true);
      }
    };

    const handlePause = () => {
      if (!belongsToSlide()) return;
      if (loopRestartPendingRef.current) {
        if (isPausedByUser()) {
          clearLoopRestartWatchdog();
          hasStartedPlayingRef.current = false;
          setPaused(true);
          setIsBuffering(false);
        }
        return;
      }
      if (video.ended) return;
      hasStartedPlayingRef.current = false;
      setPaused(true);
      setIsBuffering(false);
      telemetryRef.current?.onPause();
      if (!isPausedByUser()) needsPriority();
    };

    const handleSeeking = () => {
      // Preserve lastMediaSec across iOS loop wrap (`currentTime = 0`) so the
      // next presented frame is still counted as a loop; pause on manual seeks.
      if (!belongsToSlide() || loopRestartPendingRef.current) return;
      telemetryRef.current?.onPause();
    };

    const handleEnded = () => {
      if (!belongsToSlide()) return;
      const presented = hasPresentedPlaybackRef.current;
      hasStartedPlayingRef.current = false;
      if (!presented || document.hidden) return;
      const knownDuration =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : durationRef.current;
      if (knownDuration > 0) {
        telemetryRef.current?.onTimeUpdate(knownDuration, knownDuration, true);
      }
    };

    const handleLoadStart = () => {
      if (!belongsToSlide() || isPausedByUser()) return;
      hasStartedPlayingRef.current = false;
      hasPresentedPlaybackRef.current = false;
      setPaused(false);
      setIsBuffering(true);
      needsPriority();
    };

    const handleStalled = () => {
      if (!belongsToSlide() || video.paused || isPausedByUser()) return;
      needsPriority();
    };

    const handleError = () => {
      if (!belongsToSlide()) return;
      if (usesIOSLoopControl && !video.error) return;
      if (videoSourceLoading(video)) return;
      if (usesIOSLoopControl) resetLoopRestartState();
      exposePlaybackFailure("media-error");
    };

    handleLoaded();
    handleTime();
    video.addEventListener("loadedmetadata", handleLoaded);
    video.addEventListener("resize", handleLoaded);
    video.addEventListener("durationchange", handleLoaded);
    video.addEventListener("timeupdate", handleTime);
    video.addEventListener("waiting", handleWaiting);
    video.addEventListener("playing", handlePlaying);
    video.addEventListener("canplay", handleCanPlay);
    video.addEventListener("progress", handleProgress);
    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("seeking", handleSeeking);
    video.addEventListener("ended", handleEnded);
    video.addEventListener("loadstart", handleLoadStart);
    video.addEventListener("stalled", handleStalled);
    video.addEventListener("error", handleError);

    if (video.readyState < 3 && !video.paused) {
      setIsBuffering(true);
    }

    return () => {
      video.removeEventListener("loadedmetadata", handleLoaded);
      video.removeEventListener("resize", handleLoaded);
      video.removeEventListener("durationchange", handleLoaded);
      video.removeEventListener("timeupdate", handleTime);
      video.removeEventListener("waiting", handleWaiting);
      video.removeEventListener("playing", handlePlaying);
      video.removeEventListener("canplay", handleCanPlay);
      video.removeEventListener("progress", handleProgress);
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("pause", handlePause);
      video.removeEventListener("seeking", handleSeeking);
      video.removeEventListener("ended", handleEnded);
      video.removeEventListener("loadstart", handleLoadStart);
      video.removeEventListener("stalled", handleStalled);
      video.removeEventListener("error", handleError);
    };
  }, [
    clearLoopRestartWatchdog,
    confirmPresentedPlayback,
    exposePlaybackFailure,
    getVideoElement,
    isActive,
    isPausedByUser,
    item.id,
    loopRestartPendingRef,
    needsPriority,
    onSourceCached,
    preloadBufferSeconds,
    preloadKeepSeconds,
    readyForPreload,
    resetLoopRestartState,
    scheduleBufferingIndicator,
    setIsBuffering,
    updateCurrentTime,
    updateDuration,
    usesIOSLoopControl,
  ]);

  function handleUserPlayFailure(video: HTMLVideoElement, error: unknown) {
    if (getVideoElement() !== video || !isActiveRef.current) return;
    if (videoSourceLoading(video)) return;
    if (getMediaErrorName(error) === "NotAllowedError") {
      setPlaybackFailure(null);
      setPaused(true);
      setIsBuffering(false);
      needsPriority();
      return;
    }
    exposePlaybackFailure("play-rejected");
  }

  function togglePlay() {
    const video = getVideoElement();
    if (!video || playbackFailure) return;
    const shouldResume = isPausedByUser() || (video.paused && !isBuffering);
    if (shouldResume) {
      setPausedByUser(false);
      setPaused(false);
      if (video.readyState < 3) setIsBuffering(true);
      video.play().catch((error: unknown) => handleUserPlayFailure(video, error));
    } else {
      setPausedByUser(true);
      video.pause();
      setPaused(true);
      setIsBuffering(false);
    }
  }

  function shouldResumeImmediately() {
    const video = getVideoElement();
    return Boolean(video?.paused && !isBuffering && !playbackFailure && !isPausedByUser());
  }

  function handleImmediateResume() {
    const video = getVideoElement();
    if (!video || playbackFailure) return;
    setPausedByUser(false);
    setPaused(false);
    if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
      setIsBuffering(true);
    }
    video.play().catch((error: unknown) => handleUserPlayFailure(video, error));
  }

  function handlePlaybackRetry(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    const video = getVideoElement();
    if (!video || !isActiveRef.current) return;

    resetLoopRestartState();
    hasStartedPlayingRef.current = false;
    hasPresentedPlaybackRef.current = false;
    playbackMotionFrameCountRef.current = 0;
    setPausedByUser(false);
    setPlaybackFailure(null);
    setSourceMessage(null);
    setPaused(false);
    setFastActive(false);
    normalizeVideoPlaybackRate(video);
    applyVideoMutedState(video, mutedRef.current);
    setIsBuffering(true);
    needsPriority();

    try {
      if (!retryVideoSource(video)) video.load();
      video.play().catch((error: unknown) => handleUserPlayFailure(video, error));
    } catch (error: unknown) {
      handleUserPlayFailure(video, error);
    }
  }

  function getSeekDuration(video: HTMLVideoElement | null) {
    if (duration > 0) return duration;
    if (video && Number.isFinite(video.duration) && video.duration > 0) {
      updateDuration(video.duration);
      return video.duration;
    }
    return 0;
  }

  return {
    paused,
    playbackFailure,
    sourceMessage,
    sourceState,
    fastActive,
    setFastActive,
    mediaAspectRatio,
    handlePosterLoad,
    isBuffering,
    duration,
    durationRef,
    currentTimeRef,
    progressTrackRef,
    progressTimeRef,
    progressHoverTimeRef,
    playbackTimeRef,
    scrubbing,
    scrubbingRef,
    setScrubbing,
    updateCurrentTime,
    togglePlay,
    shouldResumeImmediately,
    handleImmediateResume,
    handlePlaybackRetry,
    getSeekDuration,
  };
}
