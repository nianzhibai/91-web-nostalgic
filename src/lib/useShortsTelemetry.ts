import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { createShortsTelemetry } from "@91/client/shorts";
import { reportShortsEvents, type ShortsWatchEventInput } from "@/data/videos";

export type PlaybackTelemetryCallbacks = {
  markPresented: () => void;
  onTimeUpdate: (currentTimeSec: number, durationSec?: number, playing?: boolean) => void;
  onPause: () => void;
};

export type ShortsSlideTelemetryCallbacks = PlaybackTelemetryCallbacks;

export type UseShortsTelemetryOptions = {
  /** Event origin (`"shorts"` by default on the server, or `"detail"` for the video detail page). */
  source?: ShortsWatchEventInput["source"];
  /** Synchronous callback invoked when the SDK finalizes a watch session into an event. */
  onFinalize?: (event: Readonly<ShortsWatchEventInput>) => void;
  onEventsFlushed?: (events: readonly ShortsWatchEventInput[]) => void;
  send?: (
    events: ShortsWatchEventInput[],
    options: { keepalive: boolean }
  ) => Promise<unknown> | void;
};

/**
 * Owns one playback watch telemetry collector per page lifecycle.
 *
 * - Created inside `useLayoutEffect` so React StrictMode's dev unmount/remount
 *   cycle always gets a live collector (never a permanently disposed ref), and
 *   so `activate()` runs before child playback effects and feed prefetch effects.
 * - Used on Shorts (all tabs) and VideoDetailPage (`source: "detail"`) so real
 *   playback feeds the account recommendation profile and current seen cycle.
 * - Pauses and flushes queued events when backgrounded, finalizes on `pagehide`
 *   or unmount, and re-activates the current video when restored from bfcache.
 */
export function useShortsTelemetry(options: UseShortsTelemetryOptions = {}) {
  const source = options.source;
  const telemetryRef = useRef<ReturnType<typeof createShortsTelemetry> | null>(null);
  const inFlightRef = useRef<Set<Promise<void>>>(new Set());
  const lastActivatedRef = useRef<{ videoId: string; durationSeconds?: number } | null>(null);
  const onFinalizeRef = useRef(options.onFinalize);
  onFinalizeRef.current = options.onFinalize;
  const onEventsFlushedRef = useRef(options.onEventsFlushed);
  onEventsFlushedRef.current = options.onEventsFlushed;
  const sendRef = useRef(options.send);
  sendRef.current = options.send;

  useLayoutEffect(() => {
    const inFlight = inFlightRef.current;
    const collector = createShortsTelemetry({
      source,
      onFinalize: (event) => {
        onFinalizeRef.current?.(event);
      },
      send: (events, sendOptions) => {
        onEventsFlushedRef.current?.(events);
        const transport = sendRef.current ?? reportShortsEvents;
        const result = transport(events, { keepalive: sendOptions.keepalive });
        if (result && typeof (result as Promise<unknown>).then === "function") {
          const tracked: Promise<void> = Promise.resolve(result)
            .then(() => undefined, () => undefined)
            .finally(() => {
              inFlight.delete(tracked);
            });
          inFlight.add(tracked);
          return tracked;
        }
        return result;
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
  }, [source]);

  const activate = useCallback((videoId: string, durationSeconds?: number) => {
    const trimmed = videoId.trim();
    lastActivatedRef.current = trimmed ? { videoId: trimmed, durationSeconds } : null;
    telemetryRef.current?.activate(trimmed, durationSeconds);
  }, []);

  const flush = useCallback(
    (opts?: {
      keepalive?: boolean;
      finalizeCurrent?: boolean;
      maxWaitMs?: number;
      signal?: AbortSignal;
    }): Promise<void> => {
      telemetryRef.current?.flush(opts);
      const pending = [...inFlightRef.current];
      if (pending.length === 0) return Promise.resolve();
      const settled = Promise.all(pending).then(() => undefined);
      const maxWaitMs = opts?.maxWaitMs;
      const signal = opts?.signal;
      if ((maxWaitMs === undefined || maxWaitMs <= 0) && !signal) {
        return settled;
      }
      if (signal?.aborted) return Promise.resolve();
      return new Promise<void>((resolve) => {
        let done = false;
        let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
        const finish = () => {
          if (done) return;
          done = true;
          if (timer !== null) {
            globalThis.clearTimeout(timer);
            timer = null;
          }
          signal?.removeEventListener("abort", finish);
          resolve();
        };
        if (maxWaitMs !== undefined && maxWaitMs > 0) {
          timer = globalThis.setTimeout(finish, maxWaitMs);
        }
        signal?.addEventListener("abort", finish, { once: true });
        void settled.then(finish);
      });
    },
    []
  );

  const slideCallbacks = useMemo<PlaybackTelemetryCallbacks>(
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
