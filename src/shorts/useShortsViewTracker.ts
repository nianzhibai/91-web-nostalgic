import { useEffect, useRef } from "react";
import { recordView } from "@/data/videos";

export const SHORTS_VIEW_MIN_SECONDS = 3;
export const SHORTS_VIEW_SHORT_CLIP_RATIO = 0.3;
export const SHORTS_VIEW_SHORT_CLIP_FLOOR_SECONDS = 1;

export function computeShortsViewThresholdSeconds(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return SHORTS_VIEW_MIN_SECONDS;
  }
  return Math.min(
    SHORTS_VIEW_MIN_SECONDS,
    Math.max(SHORTS_VIEW_SHORT_CLIP_FLOOR_SECONDS, durationSeconds * SHORTS_VIEW_SHORT_CLIP_RATIO)
  );
}

/**
 * 统计短视频真实播放量：仅在活跃视频持续有效播放达到阈值（3 秒，或超短视频
 * 播放满 30% 且至少 1 秒）后异步上报 POST /api/video/:id/view。每个会话对同一
 * 视频最多上报一次，不阻塞切屏或起播。
 */
export function useShortsViewTracker(options: {
  videoId: string;
  isActive: boolean;
  getVideoElement: () => HTMLVideoElement | null;
  viewedIdsRef: React.MutableRefObject<Set<string>>;
}) {
  const { videoId, isActive, getVideoElement, viewedIdsRef } = options;
  const reportedRef = useRef(false);

  useEffect(() => {
    reportedRef.current = viewedIdsRef.current.has(videoId);
    if (!isActive || reportedRef.current) return;
    const video = getVideoElement();
    if (!video) return;

    let accumulatedMs = 0;
    let playingSince: number | null =
      !video.paused && !video.ended && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        ? performance.now()
        : null;
    let timer: number | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };

    const report = () => {
      if (reportedRef.current || viewedIdsRef.current.has(videoId)) return;
      reportedRef.current = true;
      viewedIdsRef.current.add(videoId);
      clearTimer();
      void recordView(videoId).catch(() => {
        // 统计失败不影响播放体验；保留已记录状态避免反复重试打扰网络。
      });
    };

    const flushAccumulated = () => {
      if (playingSince === null) return;
      accumulatedMs += Math.max(0, performance.now() - playingSince);
      playingSince = null;
    };

    const scheduleCheck = () => {
      clearTimer();
      if (reportedRef.current) return;
      const thresholdMs = computeShortsViewThresholdSeconds(video.duration) * 1000;
      const elapsed =
        accumulatedMs + (playingSince !== null ? Math.max(0, performance.now() - playingSince) : 0);
      if (elapsed >= thresholdMs) {
        report();
        return;
      }
      if (playingSince !== null) {
        timer = window.setTimeout(report, Math.max(50, Math.ceil(thresholdMs - elapsed)));
      }
    };

    const handlePlaying = () => {
      if (reportedRef.current || video.paused || video.ended) return;
      if (playingSince === null) playingSince = performance.now();
      scheduleCheck();
    };

    const handlePauseOrWait = () => {
      flushAccumulated();
      clearTimer();
    };

    const handleEnded = () => {
      flushAccumulated();
      if (accumulatedMs >= SHORTS_VIEW_SHORT_CLIP_FLOOR_SECONDS * 1000) {
        report();
      } else {
        clearTimer();
      }
    };

    if (playingSince !== null) scheduleCheck();
    video.addEventListener("playing", handlePlaying);
    video.addEventListener("timeupdate", handlePlaying);
    video.addEventListener("pause", handlePauseOrWait);
    video.addEventListener("waiting", handlePauseOrWait);
    video.addEventListener("ended", handleEnded);

    return () => {
      clearTimer();
      video.removeEventListener("playing", handlePlaying);
      video.removeEventListener("timeupdate", handlePlaying);
      video.removeEventListener("pause", handlePauseOrWait);
      video.removeEventListener("waiting", handlePauseOrWait);
      video.removeEventListener("ended", handleEnded);
    };
  }, [getVideoElement, isActive, videoId, viewedIdsRef]);
}
