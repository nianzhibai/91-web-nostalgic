import assert from "node:assert/strict";
import test from "node:test";
import { StrictMode, createElement } from "react";
import { act, render } from "./helpers/dom";
import type { ShortsItem, ShortsWatchEventInput } from "../src/data/videos";
import { useShortsSlidePlayback } from "../src/shorts/useShortsSlidePlayback";
import { useShortsTelemetry } from "../src/lib/useShortsTelemetry";

test("useShortsTelemetry survives StrictMode, tracks visibility/pagehide/bfcache, and posts to /api/shorts/events", async (t) => {
  const sentRequests: Array<{ path: string; method?: string; keepalive?: boolean; body: unknown }> = [];
  const observedFlushed: ShortsWatchEventInput[][] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    sentRequests.push({
      path: String(input),
      method: init?.method,
      keepalive: init?.keepalive,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return Response.json({ accepted: 1 });
  });

  let api!: ReturnType<typeof useShortsTelemetry>;
  function Probe() {
    api = useShortsTelemetry({
      onEventsFlushed: (events) => observedFlushed.push([...events]),
    });
    return null;
  }

  let view!: ReturnType<typeof render>;
  t.after(async () => {
    await act(async () => view?.unmount());
  });

  await act(async () => {
    view = render(createElement(StrictMode, null, createElement(Probe)));
  });

  // StrictMode ran mount -> cleanup -> remount; collector must still be live.
  api.activate("vid-1", 10);
  api.slideCallbacks.markPresented();
  api.slideCallbacks.onTimeUpdate(0.5, 10, true);
  api.slideCallbacks.onTimeUpdate(2.5, 10, true);
  api.slideCallbacks.onTimeUpdate(4.5, 10, true);
  api.activate("vid-2", 12); // finalizes vid-1 as partial into internal queue
  api.slideCallbacks.markPresented();

  // Tab backgrounded: pauses active session and flushes already queued events with keepalive.
  (document as { hidden: boolean }).hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(sentRequests.length, 1);
  assert.equal(sentRequests[0].path, "/api/shorts/events");
  assert.equal(sentRequests[0].method, "POST");
  assert.equal(sentRequests[0].keepalive, true);
  assert.deepEqual(sentRequests[0].body, {
    events: [{ videoId: "vid-1", kind: "partial", watchMs: 4000, durationMs: 10000 }],
  });
  assert.equal(observedFlushed.length, 1);

  // Returning to foreground and hitting pagehide finalizes the active vid-2 as skip.
  (document as { hidden: boolean }).hidden = false;
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(sentRequests.length, 2);
  assert.equal(sentRequests[1].path, "/api/shorts/events");
  assert.equal(sentRequests[1].keepalive, true);
  assert.deepEqual(sentRequests[1].body, {
    events: [{ videoId: "vid-2", kind: "skip", watchMs: 0, durationMs: 12000 }],
  });

  // Non-persisted pageshow does not re-activate; persisted bfcache restore does.
  const nonPersisted = new Event("pageshow");
  Object.defineProperty(nonPersisted, "persisted", { value: false });
  window.dispatchEvent(nonPersisted);
  api.slideCallbacks.onTimeUpdate(1.0, 12, true);
  api.flush({ finalizeCurrent: true });
  assert.equal(sentRequests.length, 2);

  const persisted = new Event("pageshow");
  Object.defineProperty(persisted, "persisted", { value: true });
  window.dispatchEvent(persisted);
  api.slideCallbacks.onTimeUpdate(1.0, 12, true);
  api.slideCallbacks.onTimeUpdate(3.5, 12, true);
  api.slideCallbacks.onTimeUpdate(5.0, 12, true);
  api.flush({ finalizeCurrent: true });
  assert.equal(sentRequests.length, 3);
  assert.deepEqual(sentRequests[2].body, {
    events: [{ videoId: "vid-2", kind: "partial", watchMs: 4000, durationMs: 12000 }],
  });
});

test("useShortsSlidePlayback prevents stalled skips, ignores manual seek loops, and counts iOS loops and desktop endings", async (t) => {
  const sentBatches: ShortsWatchEventInput[][] = [];

  type MockVideo = EventTarget & {
    dataset: { shortsVideoId: string };
    currentTime: number;
    duration: number;
    paused: boolean;
    ended: boolean;
    seeking: boolean;
    readyState: number;
    playsInline: boolean;
    loop: boolean;
    muted: boolean;
    videoWidth: number;
    videoHeight: number;
    error: MediaError | null;
    buffered: { length: number; start: (i: number) => number; end: (i: number) => number };
    play: () => Promise<void>;
    pause: () => void;
    load: () => void;
    requestVideoFrameCallback?: (cb: VideoFrameRequestCallback) => number;
    cancelVideoFrameCallback?: (id: number) => void;
  };

  function createMockVideo(id: string, duration: number, withRVFC = false): {
    video: MockVideo;
    emitFrame: (mediaTime: number, presentationTime?: number) => void;
  } {
    let nextFrameId = 1;
    let pendingFrame: VideoFrameRequestCallback | null = null;
    const video: MockVideo = Object.assign(new EventTarget(), {
      dataset: { shortsVideoId: id },
      currentTime: 0,
      duration,
      paused: false,
      ended: false,
      seeking: false,
      readyState: 4,
      playsInline: true,
      loop: true,
      muted: true,
      videoWidth: 720,
      videoHeight: 1280,
      error: null,
      buffered: { length: 1, start: () => 0, end: () => duration },
      play: () => Promise.resolve(),
      pause: () => { video.paused = true; },
      load: () => undefined,
    });
    if (withRVFC) {
      video.requestVideoFrameCallback = (cb) => {
        pendingFrame = cb;
        return nextFrameId++;
      };
      video.cancelVideoFrameCallback = () => {
        pendingFrame = null;
      };
    }
    return {
      video,
      emitFrame(mediaTime: number, presentationTime = performance.now() + 50) {
        const cb = pendingFrame;
        pendingFrame = null;
        cb?.(presentationTime, {
          mediaTime,
          presentationTime,
          expectedDisplayTime: presentationTime,
          width: 720,
          height: 1280,
          presentedFrames: nextFrameId,
        });
      },
    };
  }

  let telemetryApi!: ReturnType<typeof useShortsTelemetry>;
  let activeVideo: MockVideo | null = null;
  let props = {
    id: "stalled-1",
    usesIOSLoopControl: false,
    isActive: true,
  };

  function Harness() {
    telemetryApi = useShortsTelemetry({
      send: (events) => {
        sentBatches.push(events);
      },
    });
    useShortsSlidePlayback({
      item: {
        id: props.id,
        title: props.id,
        href: `/video/${props.id}`,
        thumbnail: "",
        poster: "",
        videoSrc: "",
        previewSrc: "",
        previewStrategy: "teaser-file",
        duration: "00:10",
        views: 0,
        publishedAt: "",
      } as ShortsItem,
      index: 0,
      isActive: props.isActive,
      usesIOSLoopControl: props.usesIOSLoopControl,
      muted: true,
      isMarkedHidden: false,
      getVideoElement: () => activeVideo as unknown as HTMLVideoElement | null,
      playWithAudioFallback: () => Promise.resolve(),
      onClearScreenChange: () => undefined,
      onActiveReadyForPreload: () => undefined,
      onActiveNeedsPriority: () => undefined,
      onSourceCached: () => undefined,
      onUserPausedChange: () => undefined,
      isVideoPausedByUser: () => false,
      showHud: () => undefined,
      telemetry: telemetryApi.slideCallbacks,
    });
    return null;
  }

  // 1) Stalled video: mount sync runs handleTime(), but never plays -> must not emit skip.
  const stalled = createMockVideo("stalled-1", 10);
  stalled.video.paused = true;
  stalled.video.readyState = 0;
  activeVideo = stalled.video;
  let view!: ReturnType<typeof render>;
  t.after(async () => {
    await act(async () => view?.unmount());
  });

  await act(async () => {
    view = render(createElement(Harness));
  });
  telemetryApi.activate("stalled-1", 10);

  // 2) Manual seeking back from 90% to 0.1s must NOT count as a loop.
  const manualSeek = createMockVideo("seek-1", 10);
  activeVideo = manualSeek.video;
  props = { id: "seek-1", usesIOSLoopControl: false, isActive: true };
  await act(async () => {
    telemetryApi.activate("seek-1", 10);
    view.rerender(createElement(Harness));
  });
  manualSeek.video.dispatchEvent(new Event("playing"));
  manualSeek.video.currentTime = 8.5;
  manualSeek.video.dispatchEvent(new Event("timeupdate"));
  manualSeek.video.currentTime = 9.2;
  manualSeek.video.dispatchEvent(new Event("timeupdate"));
  manualSeek.video.seeking = true;
  manualSeek.video.dispatchEvent(new Event("seeking"));
  manualSeek.video.seeking = false;
  manualSeek.video.currentTime = 0.1;
  manualSeek.video.dispatchEvent(new Event("timeupdate"));

  // 3) Desktop ended (autoAdvance) captures the final tail into complete even
  //    when the browser dispatches `pause` with `ended = true` before `ended`.
  const autoEnd = createMockVideo("ended-1", 5);
  activeVideo = autoEnd.video;
  props = { id: "ended-1", usesIOSLoopControl: false, isActive: true };
  await act(async () => {
    telemetryApi.activate("ended-1", 5);
    view.rerender(createElement(Harness));
  });
  autoEnd.video.dispatchEvent(new Event("playing"));
  for (const sec of [0.2, 1.5, 3.0, 4.1]) {
    autoEnd.video.currentTime = sec;
    autoEnd.video.dispatchEvent(new Event("timeupdate"));
  }
  autoEnd.video.currentTime = 5;
  autoEnd.video.paused = true;
  autoEnd.video.ended = true;
  autoEnd.video.dispatchEvent(new Event("pause"));
  autoEnd.video.dispatchEvent(new Event("ended"));

  // 4) iOS controlled loop (pause -> ended -> seeking during loop restart -> rVFC frames at 0.06s)
  //    credits the tail to 10s even if the last timeupdate was below 80%, and counts loop=1.
  const iosLoop = createMockVideo("ios-1", 10, true);
  activeVideo = iosLoop.video;
  props = { id: "ios-1", usesIOSLoopControl: true, isActive: true };
  await act(async () => {
    telemetryApi.activate("ios-1", 10);
    view.rerender(createElement(Harness));
  });
  iosLoop.emitFrame(0.1);
  iosLoop.emitFrame(0.2);
  iosLoop.emitFrame(0.3);
  iosLoop.video.currentTime = 7.7;
  iosLoop.video.dispatchEvent(new Event("timeupdate"));
  iosLoop.video.currentTime = 10;
  iosLoop.video.paused = true;
  iosLoop.video.ended = true;
  iosLoop.video.dispatchEvent(new Event("pause"));
  iosLoop.video.dispatchEvent(new Event("ended"));
  // Loop watchdog seeks to 0 while loopRestartPendingRef is true.
  iosLoop.video.paused = false;
  iosLoop.video.ended = false;
  iosLoop.video.seeking = true;
  iosLoop.video.dispatchEvent(new Event("seeking"));
  iosLoop.video.seeking = false;
  iosLoop.video.dispatchEvent(new Event("seeked"));
  const afterBarrier = performance.now() + 200;
  iosLoop.emitFrame(0.02, afterBarrier);
  iosLoop.emitFrame(0.04, afterBarrier + 16);
  iosLoop.emitFrame(0.06, afterBarrier + 32);

  telemetryApi.flush({ finalizeCurrent: true });

  const allEvents = sentBatches.flat();
  assert.deepEqual(
    allEvents.map((ev) => ({
      videoId: ev.videoId,
      kind: ev.kind,
      loopCount: ev.loopCount ?? 0,
    })),
    [
      { videoId: "seek-1", kind: "skip", loopCount: 0 },
      { videoId: "ended-1", kind: "complete", loopCount: 0 },
      { videoId: "ios-1", kind: "complete", loopCount: 1 },
    ]
  );
});

test("useShortsTelemetry forwards source=detail and stays silent when a detail video is never played", async (t) => {
  const sentRequests: Array<{ path: string; keepalive?: boolean; body: unknown }> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    sentRequests.push({
      path: String(input),
      keepalive: init?.keepalive,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return Response.json({ accepted: 1 });
  });

  let api!: ReturnType<typeof useShortsTelemetry>;
  function Probe() {
    api = useShortsTelemetry({ source: "detail" });
    return null;
  }

  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(createElement(Probe));
  });

  // Activated on detail page load, never played -> unmount must not emit a skip event.
  api.activate("detail-unplayed", 60);
  await act(async () => view.unmount());
  assert.equal(sentRequests.length, 0);

  // Activated and played -> unmount flushes a keepalive source="detail" event.
  await act(async () => {
    view = render(createElement(Probe));
  });
  api.activate("detail-played", 20);
  api.slideCallbacks.markPresented();
  api.slideCallbacks.onTimeUpdate(0.5, 20, true);
  api.slideCallbacks.onTimeUpdate(2.5, 20, true);
  api.slideCallbacks.onTimeUpdate(4.5, 20, true);
  api.slideCallbacks.onTimeUpdate(6.5, 20, true);
  await act(async () => view.unmount());

  assert.equal(sentRequests.length, 1);
  assert.equal(sentRequests[0].path, "/api/shorts/events");
  assert.equal(sentRequests[0].keepalive, true);
  assert.deepEqual(sentRequests[0].body, {
    events: [
      {
        videoId: "detail-played",
        source: "detail",
        kind: "partial",
        watchMs: 6000,
        durationMs: 20000,
      },
    ],
  });
});

test("useShortsTelemetry flush awaits in-flight uploads, swallows transport errors, and respects abort", async (t) => {
  let resolveUpload!: () => void;
  let callCount = 0;

  let api!: ReturnType<typeof useShortsTelemetry>;
  function Probe() {
    api = useShortsTelemetry({
      send: () => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise<void>((resolve) => {
            resolveUpload = resolve;
          });
        }
        return Promise.reject(new Error("network down"));
      },
    });
    return null;
  }

  let view!: ReturnType<typeof render>;
  t.after(async () => {
    await act(async () => view?.unmount());
  });
  await act(async () => {
    view = render(createElement(Probe));
  });

  // 1) flush() resolves only after the in-flight send settles.
  api.activate("v-1", 10);
  api.slideCallbacks.markPresented();
  api.activate("v-2", 10);
  let settled = false;
  const pending = api.flush({ keepalive: false }).then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert.equal(settled, false);
  resolveUpload();
  await pending;
  assert.equal(settled, true);

  // 2) Failed transport settles cleanly without rejecting callers.
  api.slideCallbacks.markPresented();
  await assert.doesNotReject(() => api.flush({ keepalive: false, finalizeCurrent: true }));

  // 3) AbortSignal stops waiting immediately even if a send is still pending.
  callCount = 0;
  api.activate("v-3", 10);
  api.slideCallbacks.markPresented();
  const controller = new AbortController();
  const abortedWait = api.flush({
    keepalive: false,
    finalizeCurrent: true,
    signal: controller.signal,
    maxWaitMs: 10_000,
  });
  controller.abort();
  await abortedWait;
  resolveUpload();
});
