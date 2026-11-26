import { useCallback, useEffect, useRef } from "react";
import {
  applyVideoMutedState,
  normalizeVideoPlaybackRate,
} from "@91/client/shorts";
import {
  PLAYBACK_SOURCE_CHANGE,
  PLAYBACK_SOURCE_READY,
  playbackSourceError,
  reloadVideoSource,
  reportVideoSourceTimeout,
  videoSourceLoading,
} from "@/lib/videoSource";
import type { ShortsLoopDebugProbe } from "./ShortsDebugHud";
import { getMediaErrorName } from "./shortsFormat";

// iOS 的 AVPlayer 在向后 seek 以开始下一轮时，偶尔会保持“逻辑上正在播放”
// 但迟迟没有新画面。先走普通 seek；超过这个时间仍未呈现首帧时，才对同一
// media element 做一次 load() 自救，避免每轮都重新请求视频。
const IOS_LOOP_FRAME_WATCHDOG_MS = 1200;
const IOS_LOOP_RELOAD_TIMEOUT_MS = 6000;

export type ShortsLoopWatchdogOptions = {
  enabled: boolean;
  itemId: string;
  isActive: boolean;
  isActiveRef: React.MutableRefObject<boolean>;
  shouldLoad: boolean;
  shouldLoadRef: React.MutableRefObject<boolean>;
  mutedRef: React.MutableRefObject<boolean>;
  scrubbingRef: React.MutableRefObject<boolean>;
  hasStartedPlayingRef: React.MutableRefObject<boolean>;
  isBufferingRef: React.MutableRefObject<boolean>;
  lastObservedMediaTimeRef: React.MutableRefObject<number | null>;
  playbackMotionFrameCountRef: React.MutableRefObject<number>;
  getVideoElement: () => HTMLVideoElement | null;
  isPausedByUser: () => boolean;
  needsPriority: () => void;
  setPaused: (paused: boolean) => void;
  setFastActive: (fast: boolean) => void;
  updateCurrentTime: (time: number, forceDisplay?: boolean) => void;
  scheduleBufferingIndicator: (shouldStillShow: () => boolean) => void;
  confirmPresentedPlayback: (mediaTime?: number) => void;
  exposePlaybackFailure: (failure: "media-error" | "play-rejected" | "loop-restart") => void;
  loopDebugProbeRef?: React.MutableRefObject<ShortsLoopDebugProbe | null>;
};

/**
 * 隔离 iOS/WebKit 的受控循环重播与 requestVideoFrameCallback 呈现帧确认逻辑：
 * - 片尾不依赖 WebKit 原生 loop，显式 seek(0) 并通过 watchdog 在卡帧时重建管线；
 * - 有 rVFC 时以真正送进合成器的 mediaTime 驱动进度并撤掉加载圈。
 */
export function useShortsLoopWatchdog(options: ShortsLoopWatchdogOptions) {
  const {
    enabled,
    itemId,
    isActive,
    isActiveRef,
    shouldLoad,
    shouldLoadRef,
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
  } = options;

  const loopRestartPendingRef = useRef(false);
  const loopRestartAwaitingFrameRef = useRef(false);
  const loopRestartReloadedRef = useRef(false);
  const loopRestartAttemptRef = useRef(0);
  const loopRestartTimerRef = useRef<number | null>(null);
  const loopFrameBarrierRef = useRef<number | null>(null);
  const lastPresentedMediaTimeRef = useRef<number | null>(null);

  const clearLoopRestartWatchdog = useCallback(() => {
    if (loopRestartTimerRef.current === null) return;
    window.clearTimeout(loopRestartTimerRef.current);
    loopRestartTimerRef.current = null;
  }, []);

  const resetLoopRestartState = useCallback(() => {
    clearLoopRestartWatchdog();
    loopRestartAttemptRef.current += 1;
    loopRestartPendingRef.current = false;
    loopRestartAwaitingFrameRef.current = false;
    loopRestartReloadedRef.current = false;
    loopFrameBarrierRef.current = null;
    lastObservedMediaTimeRef.current = null;
    lastPresentedMediaTimeRef.current = null;
    playbackMotionFrameCountRef.current = 0;
  }, [clearLoopRestartWatchdog, lastObservedMediaTimeRef, playbackMotionFrameCountRef]);

  const markLoopPresented = useCallback(() => {
    clearLoopRestartWatchdog();
    loopRestartPendingRef.current = false;
    loopRestartAwaitingFrameRef.current = false;
    loopRestartReloadedRef.current = false;
  }, [clearLoopRestartWatchdog]);

  // 只有活跃 slide 注册循环状态读取器，供 ?debug=1 观测面板只读轮询。
  useEffect(() => {
    if (!loopDebugProbeRef || !isActive) return;
    loopDebugProbeRef.current = () => ({
      pending: loopRestartPendingRef.current,
      awaitingFrame: loopRestartAwaitingFrameRef.current,
      reloaded: loopRestartReloadedRef.current,
      attempt: loopRestartAttemptRef.current,
      barrierSet: loopFrameBarrierRef.current !== null,
    });
    return () => {
      loopDebugProbeRef.current = null;
    };
  }, [isActive, loopDebugProbeRef]);

  useEffect(() => {
    if (!enabled || !isActive || !shouldLoad) return;
    const video = getVideoElement();
    if (!video || video.dataset.shortsVideoId !== itemId) return;

    let disposed = false;
    video.loop = false;
    resetLoopRestartState();
    const canObservePresentedFrames =
      typeof video.requestVideoFrameCallback === "function" &&
      typeof video.cancelVideoFrameCallback === "function";

    const belongsToCurrentSlide = () =>
      !disposed &&
      getVideoElement() === video &&
      isActiveRef.current &&
      shouldLoadRef.current &&
      video.dataset.shortsVideoId === itemId;

    const canContinueRestart = (attempt: number) =>
      belongsToCurrentSlide() &&
      loopRestartPendingRef.current &&
      loopRestartAttemptRef.current === attempt &&
      !scrubbingRef.current &&
      !isPausedByUser();

    const failRestart = (attempt: number) => {
      if (!canContinueRestart(attempt)) return;
      try {
        video.pause();
      } catch {
        // ignore
      }
      resetLoopRestartState();
      exposePlaybackFailure("loop-restart");
    };

    const attemptRestart = (attempt: number) => {
      if (!canContinueRestart(attempt)) return;
      if (videoSourceLoading(video) || playbackSourceError(video)) return;
      normalizeVideoPlaybackRate(video);
      applyVideoMutedState(video, mutedRef.current);

      let request: Promise<void> | undefined;
      try {
        request = video.play();
      } catch {
        failRestart(attempt);
        return;
      }
      request?.catch((error: unknown) => {
        if (!canContinueRestart(attempt)) return;
        if (getMediaErrorName(error) === "AbortError") return;
        failRestart(attempt);
      });
    };

    const startFrameWatchdog = (attempt: number) => {
      clearLoopRestartWatchdog();
      if (videoSourceLoading(video) || playbackSourceError(video)) return;
      const timeoutMs = loopRestartReloadedRef.current
        ? IOS_LOOP_RELOAD_TIMEOUT_MS
        : IOS_LOOP_FRAME_WATCHDOG_MS;
      loopRestartTimerRef.current = window.setTimeout(() => {
        loopRestartTimerRef.current = null;
        if (!canContinueRestart(attempt) || !loopRestartAwaitingFrameRef.current) {
          return;
        }
        if (loopRestartReloadedRef.current) {
          if (!reportVideoSourceTimeout(video)) failRestart(attempt);
          return;
        }
        loopRestartReloadedRef.current = true;
        loopFrameBarrierRef.current = null;
        try {
          video.pause();
          if (!reloadVideoSource(video)) video.load();
        } catch {
          failRestart(attempt);
          return;
        }
        attemptRestart(attempt);
        startFrameWatchdog(attempt);
      }, timeoutMs);
    };

    const handleIOSLoopEnded = () => {
      if (!belongsToCurrentSlide() || scrubbingRef.current || isPausedByUser()) {
        return;
      }
      if (loopRestartPendingRef.current) {
        failRestart(loopRestartAttemptRef.current);
        return;
      }

      clearLoopRestartWatchdog();
      const attempt = loopRestartAttemptRef.current + 1;
      loopRestartAttemptRef.current = attempt;
      loopRestartPendingRef.current = true;
      loopRestartAwaitingFrameRef.current = true;
      loopRestartReloadedRef.current = false;
      loopFrameBarrierRef.current = null;
      lastObservedMediaTimeRef.current = null;
      hasStartedPlayingRef.current = false;
      normalizeVideoPlaybackRate(video);
      setFastActive(false);
      updateCurrentTime(0);
      setPaused(false);
      scheduleBufferingIndicator(
        () => canContinueRestart(attempt) && loopRestartAwaitingFrameRef.current
      );
      needsPriority();

      if (canObservePresentedFrames) {
        try {
          video.currentTime = 0;
        } catch {
          // 某些 WebKit readyState 下不能直接 seek，watchdog 会用 load() 恢复。
        }
      } else {
        loopRestartReloadedRef.current = true;
        try {
          if (!reloadVideoSource(video)) video.load();
        } catch {
          failRestart(attempt);
          return;
        }
      }
      startFrameWatchdog(attempt);
      attemptRestart(attempt);
    };

    const retryRestartWhenReady = () => {
      if (!loopRestartPendingRef.current) return;
      attemptRestart(loopRestartAttemptRef.current);
    };

    const handleSourceRecoveryChange = () => {
      if (!loopRestartPendingRef.current) return;
      clearLoopRestartWatchdog();
      if (playbackSourceError(video)) {
        resetLoopRestartState();
        return;
      }
      if (canContinueRestart(loopRestartAttemptRef.current)) {
        startFrameWatchdog(loopRestartAttemptRef.current);
      }
    };

    const handleRestartSeeked = () => {
      if (loopRestartPendingRef.current && loopFrameBarrierRef.current === null) {
        loopFrameBarrierRef.current = performance.now();
      }
      retryRestartWhenReady();
    };

    const handleRestartCanPlay = () => {
      if (
        loopRestartPendingRef.current &&
        loopRestartReloadedRef.current &&
        loopFrameBarrierRef.current === null
      ) {
        loopFrameBarrierRef.current = performance.now();
      }
      retryRestartWhenReady();
    };

    const handleIOSLoopPlay = () => {
      if (!loopRestartPendingRef.current || !belongsToCurrentSlide() || isPausedByUser()) {
        return;
      }
      const attempt = loopRestartAttemptRef.current;
      setPaused(false);
      scheduleBufferingIndicator(
        () => canContinueRestart(attempt) && loopRestartAwaitingFrameRef.current
      );
      startFrameWatchdog(attempt);
    };

    video.addEventListener("ended", handleIOSLoopEnded);
    video.addEventListener("seeked", handleRestartSeeked);
    video.addEventListener("loadeddata", handleRestartCanPlay);
    video.addEventListener("canplay", handleRestartCanPlay);
    video.addEventListener("play", handleIOSLoopPlay);
    video.addEventListener(PLAYBACK_SOURCE_CHANGE, handleSourceRecoveryChange);
    video.addEventListener(PLAYBACK_SOURCE_READY, retryRestartWhenReady);

    return () => {
      disposed = true;
      video.removeEventListener("ended", handleIOSLoopEnded);
      video.removeEventListener("seeked", handleRestartSeeked);
      video.removeEventListener("loadeddata", handleRestartCanPlay);
      video.removeEventListener("canplay", handleRestartCanPlay);
      video.removeEventListener("play", handleIOSLoopPlay);
      video.removeEventListener(PLAYBACK_SOURCE_CHANGE, handleSourceRecoveryChange);
      video.removeEventListener(PLAYBACK_SOURCE_READY, retryRestartWhenReady);
      resetLoopRestartState();
    };
  }, [
    clearLoopRestartWatchdog,
    enabled,
    exposePlaybackFailure,
    getVideoElement,
    hasStartedPlayingRef,
    isActive,
    isActiveRef,
    isPausedByUser,
    itemId,
    lastObservedMediaTimeRef,
    mutedRef,
    needsPriority,
    resetLoopRestartState,
    scheduleBufferingIndicator,
    scrubbingRef,
    setFastActive,
    setPaused,
    shouldLoad,
    shouldLoadRef,
    updateCurrentTime,
  ]);

  // Safari 15.4+ 呈现帧回调：以真正送进合成器的 mediaTime 驱动进度与确认播放推进。
  useEffect(() => {
    if (!enabled || !isActive || !shouldLoad) return;
    const video = getVideoElement();
    if (
      !video ||
      video.dataset.shortsVideoId !== itemId ||
      typeof video.requestVideoFrameCallback !== "function" ||
      typeof video.cancelVideoFrameCallback !== "function"
    ) {
      return;
    }

    let disposed = false;
    let frameCallbackId: number | null = null;
    let lastProgressUpdateAt = -Infinity;

    const belongsToSlide = () =>
      !disposed &&
      getVideoElement() === video &&
      isActiveRef.current &&
      shouldLoadRef.current &&
      video.dataset.shortsVideoId === itemId;

    const requestNextFrame = () => {
      if (!belongsToSlide()) return;
      frameCallbackId = video.requestVideoFrameCallback(handlePresentedFrame);
    };

    const handlePresentedFrame: VideoFrameRequestCallback = (now, metadata) => {
      frameCallbackId = null;
      if (!belongsToSlide()) return;

      const mediaTime = metadata.mediaTime;
      if (loopRestartPendingRef.current) {
        const frameBarrier = loopFrameBarrierRef.current;
        const isNewLoopFrame =
          frameBarrier !== null && metadata.presentationTime >= frameBarrier;
        if (!isNewLoopFrame) {
          requestNextFrame();
          return;
        }
      }

      const previousPresentedMediaTime = lastPresentedMediaTimeRef.current;
      const presentedFrameAdvanced =
        previousPresentedMediaTime !== null &&
        Math.abs(mediaTime - previousPresentedMediaTime) > 0.001;
      lastPresentedMediaTimeRef.current = mediaTime;

      const canConfirmPlaybackMotion =
        presentedFrameAdvanced &&
        !video.paused &&
        !video.ended &&
        !video.seeking &&
        !scrubbingRef.current &&
        !isPausedByUser();
      const playbackNeedsMotionConfirmation =
        loopRestartPendingRef.current ||
        !hasStartedPlayingRef.current ||
        isBufferingRef.current;

      if (playbackNeedsMotionConfirmation) {
        if (canConfirmPlaybackMotion) {
          playbackMotionFrameCountRef.current += 1;
        }
        if (playbackMotionFrameCountRef.current >= 2) {
          lastProgressUpdateAt = now;
          confirmPresentedPlayback(mediaTime);
          requestNextFrame();
          return;
        }
      } else {
        playbackMotionFrameCountRef.current = 0;
      }

      if (now - lastProgressUpdateAt >= 100) {
        lastProgressUpdateAt = now;
        if (!scrubbingRef.current) {
          updateCurrentTime(mediaTime);
        }
      }

      requestNextFrame();
    };

    requestNextFrame();
    return () => {
      disposed = true;
      if (frameCallbackId !== null) {
        video.cancelVideoFrameCallback(frameCallbackId);
      }
    };
  }, [
    confirmPresentedPlayback,
    enabled,
    getVideoElement,
    hasStartedPlayingRef,
    isActive,
    isActiveRef,
    isBufferingRef,
    isPausedByUser,
    itemId,
    playbackMotionFrameCountRef,
    scrubbingRef,
    shouldLoad,
    shouldLoadRef,
    updateCurrentTime,
  ]);

  return {
    loopRestartPendingRef,
    clearLoopRestartWatchdog,
    resetLoopRestartState,
    markLoopPresented,
  };
}
