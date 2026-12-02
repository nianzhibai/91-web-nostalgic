import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { reportShortsEvents, type ShortsWatchEventInput } from "@/data/videos";
import { createShortsTelemetry } from "./shortsFeed";

export type ShortsSlideTelemetryCallbacks = {
  markPresented: () => void;
  onTimeUpdate: (currentTimeSec: number, durationSec?: number, playing?: boolean) => void;
  onPause: () => void;
};

export type UseShortsTelemetryOptions = {
  onEventsFlushed?: (events: readonly ShortsWatchEventInput[]) => void;
  send?: (
    events: ShortsWatchEventInput[],
    options: { keepalive: boolean }
  ) => Promise<unknown> | void;
};

/**
 * Owns one Shorts playback telemetry collector per page lifecycle.
 *
 * - Created inside `useLayoutEffect` so React StrictMode's dev unmount/remount
 *   cycle always gets a live collector (never a permanently disposed ref), and
 *   so `activate()` runs before child playback effects and feed prefetch effects.
 * - Reports across all Shorts tabs (recommend / latest / hot) so watched items
 *   contribute to the user's positive profile and 7-day cooldown everywhere.
 * - Pauses and flushes queued events when backgrounded, finalizes on `pagehide`
 *   or unmount, and re-activates the current video when restored from bfcache.
 */
export function useShortsTelemetry(options: UseShortsTelemetryOptions = {}) {
  const telemetryRef = useRef<ReturnType<typeof createShortsTelemetry> | null>(null);
  const lastActivatedRef = useRef<{ videoId: string; durationSeconds?: number } | null>(null);
  const onEventsFlushedRef = useRef(options.onEventsFlushed);
  onEventsFlushedRef.current = options.onEventsFlushed;
  const sendRef = useRef(options.send);
  sendRef.current = options.send;

  useLayoutEffect(() => {
    const collector = createShortsTelemetry({
      send: (events, sendOptions) => {
        onEventsFlushedRef.current?.(events);
        const transport = sendRef.current ?? reportShortsEvents;
        return transport(events, { keepalive: sendOptions.keepalive });
      },
    });
    telemetryRef.current = collector;

    const handleVisibilityChange = () => {
      if (!document.hidden) return;
      collector.onPause();
      collector.flush({ keepalive: true });
    };
    const handlePageHide = () => {
      collector.flush({ keepalive: true, finalizeCurrent: true });
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const last = lastActivatedRef.current;
      if (last?.videoId) {
        collector.activate(last.videoId, last.durationSeconds);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      collector.dispose();
      if (telemetryRef.current === collector) {
        telemetryRef.current = null;
      }
    };
  }, []);

  const activate = useCallback((videoId: string, durationSeconds?: number) => {
    const trimmed = videoId.trim();
    lastActivatedRef.current = trimmed ? { videoId: trimmed, durationSeconds } : null;
    telemetryRef.current?.activate(trimmed, durationSeconds);
  }, []);

  const flush = useCallback(
    (opts?: { keepalive?: boolean; finalizeCurrent?: boolean }) => {
      telemetryRef.current?.flush(opts);
    },
    []
  );

  const slideCallbacks = useMemo<ShortsSlideTelemetryCallbacks>(
    () => ({
      markPresented: () => {
        telemetryRef.current?.markPresented();
      },
      onTimeUpdate: (currentTimeSec, durationSec, playing = true) => {
        telemetryRef.current?.onTimeUpdate(currentTimeSec, durationSec, playing);
      },
      onPause: () => {
        telemetryRef.current?.onPause();
      },
    }),
    []
  );

  return {
    activate,
    flush,
    slideCallbacks,
  };
}
