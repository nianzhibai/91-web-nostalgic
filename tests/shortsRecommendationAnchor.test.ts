import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, render } from "./helpers/dom";
import { notifySessionCleanup } from "../src/lib/sessionCleanup";
import { useShortsTelemetry } from "../src/lib/useShortsTelemetry";
import {
  SHORTS_ANCHOR_MAX_CONSECUTIVE_SKIPS,
  createShortsRecommendationAnchorState,
  nextShortsAnchorSequence,
  readShortsAnchorVideoId,
  recordShortsAnchorReaction,
  recordShortsAnchorWatchEvent,
  resetShortsRecommendationAnchor,
} from "../src/shorts/shortsRecommendationAnchor";
import { useShortsFeed } from "../src/shorts/useShortsFeed";
import {
  loadShortsFeedState,
  saveShortsFeedState,
  type ShortsFeedMode,
} from "../src/shorts/shortsFeed";

test("shorts positive anchor stays empty on cold start and updates from likes and positive watches", () => {
  const state = createShortsRecommendationAnchorState();
  assert.equal(readShortsAnchorVideoId(state), undefined);

  // Cold-start skips never invent an anchor.
  recordShortsAnchorWatchEvent(state, "cold-1", "skip");
  assert.equal(readShortsAnchorVideoId(state), undefined);

  // Partial or complete watch promotes the video to the active anchor.
  recordShortsAnchorWatchEvent(state, "ep-1", "partial");
  assert.equal(readShortsAnchorVideoId(state), "ep-1");

  // Single skip keeps the anchor; reaching the consecutive-skip threshold clears it.
  recordShortsAnchorWatchEvent(state, "other-1", "skip");
  assert.equal(readShortsAnchorVideoId(state), "ep-1");
  for (let i = 1; i < SHORTS_ANCHOR_MAX_CONSECUTIVE_SKIPS; i += 1) {
    recordShortsAnchorWatchEvent(state, `other-${i + 1}`, "skip");
  }
  assert.equal(readShortsAnchorVideoId(state), undefined);

  // Liking sets the anchor; immediately swiping away (watch skip) does not erode it.
  recordShortsAnchorReaction(state, "ep-2", "like", "none");
  assert.equal(readShortsAnchorVideoId(state), "ep-2");
  recordShortsAnchorWatchEvent(state, "ep-2", "skip");
  assert.equal(readShortsAnchorVideoId(state), "ep-2");
  assert.equal(state.consecutiveSkips, 0);

  // Unliking the liked anchor clears it cleanly.
  recordShortsAnchorReaction(state, "ep-2", "none", "like");
  assert.equal(readShortsAnchorVideoId(state), undefined);

  // Disliking clears a matching anchor and blocks a subsequent watch event on it.
  recordShortsAnchorWatchEvent(state, "ep-3", "complete");
  assert.equal(readShortsAnchorVideoId(state), "ep-3");
  recordShortsAnchorReaction(state, "ep-3", "dislike", "none");
  assert.equal(readShortsAnchorVideoId(state), undefined);
  recordShortsAnchorWatchEvent(state, "ep-3", "complete");
  assert.equal(readShortsAnchorVideoId(state), undefined);

  // Reset wipes all accumulated state.
  recordShortsAnchorReaction(state, "ep-4", "like", "none");
  resetShortsRecommendationAnchor(state);
  assert.equal(readShortsAnchorVideoId(state), undefined);
  assert.equal(state.likedIds.size, 0);
  assert.equal(state.dislikedIds.size, 0);
  assert.equal(state.anchorSeq, 0);
  assert.equal(state.nextSeq, 0);
});

test("SDK onFinalize updates anchor immediately and tap-time reaction seq prevents slow-network clobbering", async (t) => {
  const anchorState = createShortsRecommendationAnchorState();
  let telemetryApi!: ReturnType<typeof useShortsTelemetry>;
  const sent: string[] = [];

  function Probe() {
    telemetryApi = useShortsTelemetry({
      onFinalize: (ev) => {
        recordShortsAnchorWatchEvent(anchorState, ev.videoId, ev.kind);
      },
      send: (events) => {
        sent.push(...events.map((ev) => ev.videoId));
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

  // 1) Finalizing a completed clip updates the anchor immediately via SDK onFinalize
  //    (before any batch flush), so a later like on v2 is never overwritten by v1's flush.
  telemetryApi.activate("v1", 5);
  telemetryApi.slideCallbacks.markPresented();
  telemetryApi.slideCallbacks.onTimeUpdate(0.2, 5, true);
  telemetryApi.slideCallbacks.onTimeUpdate(2.5, 5, true);
  telemetryApi.slideCallbacks.onTimeUpdate(4.8, 5, true);
  telemetryApi.activate("v-stalled", 5);
  telemetryApi.activate("v2", 5);
  assert.equal(sent.length, 0);
  assert.equal(readShortsAnchorVideoId(anchorState), "v1");

  const v2LikeSeq = nextShortsAnchorSequence(anchorState);
  recordShortsAnchorReaction(anchorState, "v2", "like", "none", v2LikeSeq);
  assert.equal(readShortsAnchorVideoId(anchorState), "v2");
  await telemetryApi.flush({ keepalive: false });
  assert.deepEqual(sent, ["v1"]);
  assert.equal(readShortsAnchorVideoId(anchorState), "v2");

  // 2) Slow-network reaction: tap like on v2, swipe to v3 and watch v3 completely,
  //    then v2's slow PUT confirms later -> v3 stays the active anchor.
  const slowLikeSeq = nextShortsAnchorSequence(anchorState);
  telemetryApi.slideCallbacks.markPresented();
  telemetryApi.activate("v3", 5);
  telemetryApi.slideCallbacks.markPresented();
  telemetryApi.slideCallbacks.onTimeUpdate(0.2, 5, true);
  telemetryApi.slideCallbacks.onTimeUpdate(2.5, 5, true);
  telemetryApi.slideCallbacks.onTimeUpdate(4.8, 5, true);
  telemetryApi.activate("v4", 5);
  assert.equal(readShortsAnchorVideoId(anchorState), "v3");

  recordShortsAnchorReaction(anchorState, "v2", "like", "none", slowLikeSeq);
  assert.equal(readShortsAnchorVideoId(anchorState), "v3");

  // 3) Rapid like-then-swipe before PUT confirms: old anchor v3 has 1 skip (v4),
  //    user taps like on v5 and swipes away immediately (v5's own skip clears v3),
  //    then v5's PUT confirms -> v5 still becomes anchor.
  telemetryApi.slideCallbacks.markPresented();
  telemetryApi.activate("v5", 10);
  assert.equal(readShortsAnchorVideoId(anchorState), "v3");
  const v5LikeSeq = nextShortsAnchorSequence(anchorState);
  telemetryApi.slideCallbacks.markPresented();
  telemetryApi.activate("v6", 10);
  assert.equal(readShortsAnchorVideoId(anchorState), undefined);
  recordShortsAnchorReaction(anchorState, "v5", "like", "none", v5LikeSeq);
  assert.equal(readShortsAnchorVideoId(anchorState), "v5");

  // 4) Skipping past >= SHORTS_ANCHOR_MAX_CONSECUTIVE_SKIPS clips before PUT returns
  //    prevents the stale like from resurrecting.
  telemetryApi.slideCallbacks.markPresented();
  telemetryApi.activate("v7", 10);
  const v7LikeSeq = nextShortsAnchorSequence(anchorState);
  telemetryApi.slideCallbacks.markPresented();
  telemetryApi.activate("v8", 10);
  telemetryApi.slideCallbacks.markPresented();
  telemetryApi.activate("v9", 10);
  telemetryApi.slideCallbacks.markPresented();
  telemetryApi.activate("v10", 10);
  recordShortsAnchorReaction(anchorState, "v7", "like", "none", v7LikeSeq);
  assert.equal(readShortsAnchorVideoId(anchorState), undefined);
});

test("useShortsFeed flushes before recommend fetches and sends after only in recommend mode", async (t) => {
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });

  const requestedUrls: URL[] = [];
  let flushCalls = 0;
  let anchor: string | undefined;

  let batchSeq = 0;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    requestedUrls.push(url);
    const cursor = Number(url.searchParams.get("cursor") ?? "0");
    const count = Number(url.searchParams.get("count") ?? "2");
    batchSeq += 1;
    const items = Array.from({ length: count }, (_, idx) => ({
      id: `v-${batchSeq}-${idx}`,
      feedCursor: cursor + idx + 1,
    }));
    return Response.json({
      items,
      total: 20,
      feedToken: `tok-${url.searchParams.get("mode")}`,
      nextCursor: cursor + count,
      roundComplete: false,
    });
  });

  let renderer: ReturnType<typeof render> | undefined;
  t.after(async () => {
    await act(async () => renderer?.unmount());
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  function Probe({ activeIndex, mode }: { activeIndex: number; mode: ShortsFeedMode }) {
    useShortsFeed(activeIndex, () => undefined, mode, {
      prepareAfterVideoId: () => {
        flushCalls += 1;
        if (flushCalls === 2) {
          // Simulate synchronous flush promoting the first positively watched clip.
          anchor = "v-1-0";
        }
        return anchor;
      },
    });
    return null;
  }

  await act(async () => {
    renderer = render(createElement(Probe, { activeIndex: 0, mode: "recommend" }));
  });

  // First batch (initial cold start) has no `after`; immediate prefetch batch sees flushed anchor.
  assert.ok(requestedUrls.length >= 2);
  assert.equal(requestedUrls[0].searchParams.get("mode"), "recommend");
  assert.equal(requestedUrls[0].searchParams.get("after"), null);
  assert.equal(requestedUrls[0].searchParams.get("visitId"), null);
  assert.equal(requestedUrls[1].searchParams.get("after"), "v-1-0");

  // Switching to latest mode must not send `after` or flush for recommend anchoring.
  const flushCountBeforeLatest = flushCalls;
  const countBeforeLatest = requestedUrls.length;
  await act(async () => {
    renderer!.rerender(createElement(Probe, { activeIndex: 0, mode: "latest" }));
  });
  assert.equal(flushCalls, flushCountBeforeLatest);
  assert.ok(requestedUrls.length > countBeforeLatest);
  for (const url of requestedUrls.slice(countBeforeLatest)) {
    assert.equal(url.searchParams.get("mode"), "latest");
    assert.equal(url.searchParams.get("after"), null);
  }
});

test("session cleanup cancels pending 500ms shorts bookmark writes and prevents unmount write-back", async (t) => {
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });

  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      items: [
        { id: "v-1", feedCursor: 1 },
        { id: "v-2", feedCursor: 2 },
      ],
      total: 2,
      feedToken: "tok-account-a",
      nextCursor: 2,
      roundComplete: true,
    })
  );

  let renderer: ReturnType<typeof render> | undefined;
  t.after(async () => {
    await act(async () => renderer?.unmount());
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  function Probe() {
    useShortsFeed(0, () => undefined, "recommend");
    return null;
  }

  await act(async () => {
    renderer = render(createElement(Probe));
  });

  // At this point the 500ms debounce timer is pending for tok-account-a.
  // Triggering 401/logout cleanup and immediately unmounting (redirect to /login)
  // must keep localStorage empty rather than flushing the stale bookmark back.
  notifySessionCleanup();
  await act(async () => {
    renderer!.unmount();
    renderer = undefined;
  });
  await new Promise((resolve) => setTimeout(resolve, 600));

  assert.deepEqual(loadShortsFeedState("recommend"), { feedToken: "", cursor: 0 });
});

test("useShortsFeed passes after only on new random rounds, skips liked, and defers cycleReset callback until entering reset batch", async (t) => {
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });

  const requestedUrls: URL[] = [];
  const prepareCalls: Array<{ mode: ShortsFeedMode; isNewRound: boolean }> = [];
  const resetEvents: ShortsFeedMode[] = [];
  let activeId = "";
  let randomRound = 0;

  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    requestedUrls.push(url);
    const mode = url.searchParams.get("mode");
    const token = url.searchParams.get("feedToken") ?? "";
    const cursor = Number(url.searchParams.get("cursor") ?? "0");

    if (mode === "random") {
      if (!token) {
        randomRound += 1;
        if (randomRound === 1) {
          return Response.json({
            items: [
              { id: "rnd-1", feedCursor: 1 },
              { id: "rnd-2", feedCursor: 2 },
            ],
            total: 3,
            feedToken: "tok-rnd-1",
            nextCursor: 2,
            roundComplete: false,
          });
        }
        return Response.json({
          items: [{ id: "rnd-cycle2-1", feedCursor: 1 }],
          total: 3,
          feedToken: "tok-rnd-2",
          nextCursor: 1,
          roundComplete: false,
          cycleReset: true,
        });
      }
      return Response.json({
        items: [{ id: "rnd-3", feedCursor: 3 }],
        total: 3,
        feedToken: token,
        nextCursor: cursor + 1,
        roundComplete: true,
      });
    }

    return Response.json({
      items: [
        { id: "liked-1", feedCursor: 1 },
        { id: "liked-2", feedCursor: 2 },
      ],
      total: 2,
      feedToken: "tok-liked-1",
      nextCursor: 2,
      roundComplete: true,
    });
  });

  let renderer: ReturnType<typeof render> | undefined;
  t.after(async () => {
    await act(async () => renderer?.unmount());
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  // Seed sibling recommend bookmark so we can verify cycleReset clears it immediately.
  saveShortsFeedState({ feedToken: "tok-rec-old", cursor: 4 }, "recommend");

  let feedState!: ReturnType<typeof useShortsFeed>;
  function Probe({ activeIndex, mode }: { activeIndex: number; mode: ShortsFeedMode }) {
    feedState = useShortsFeed(activeIndex, () => undefined, mode, {
      prepareAfterVideoId: (context) => {
        prepareCalls.push({ mode: context.mode, isNewRound: context.isNewRound });
        return activeId || undefined;
      },
      onCycleReset: (resetMode) => {
        resetEvents.push(resetMode);
      },
    });
    activeId = feedState.items[activeIndex]?.id ?? "";
    return null;
  }

  // Initial random mount fetches batch 1 (token="") then prefetches batch 2 (token="tok-rnd-1").
  await act(async () => {
    renderer = render(createElement(Probe, { activeIndex: 0, mode: "random" }));
  });
  assert.equal(requestedUrls.length, 2);
  assert.equal(requestedUrls[0].searchParams.get("feedToken"), null);
  assert.equal(requestedUrls[0].searchParams.get("after"), null);
  assert.equal(requestedUrls[1].searchParams.get("feedToken"), "tok-rnd-1");
  assert.equal(requestedUrls[1].searchParams.get("after"), null);
  // Only the new-round request called prepareAfterVideoId; mid-round continuation did not.
  assert.deepEqual(prepareCalls, [{ mode: "random", isNewRound: true }]);
  assert.equal(loadShortsFeedState("recommend").feedToken, "tok-rec-old");

  // Reaching the last item (index 2, id="rnd-3") triggers a new random round with after="rnd-3",
  // and since round 2 batch 1 returned only 1 item (`remainingAfterActive = 1 < PREFETCH_THRESHOLD`),
  // a continuation request for `tok-rnd-2` follows without calling prepareAfterVideoId or sending `after`.
  await act(async () => {
    renderer!.rerender(createElement(Probe, { activeIndex: 2, mode: "random" }));
  });
  assert.equal(requestedUrls.length, 4);
  assert.equal(requestedUrls[2].searchParams.get("feedToken"), null);
  assert.equal(requestedUrls[2].searchParams.get("after"), "rnd-3");
  assert.equal(requestedUrls[3].searchParams.get("feedToken"), "tok-rnd-2");
  assert.equal(requestedUrls[3].searchParams.get("after"), null);
  assert.deepEqual(prepareCalls, [
    { mode: "random", isNewRound: true },
    { mode: "random", isNewRound: true },
  ]);
  // Sibling recommend bookmark is cleared immediately on cycleReset, while the
  // HUD notification waits until the user actually swipes into tok-rnd-2.
  assert.deepEqual(loadShortsFeedState("recommend"), { feedToken: "", cursor: 0 });
  assert.deepEqual(resetEvents, []);

  // Advancing onto the first item of the reset batch fires onCycleReset once.
  await act(async () => {
    renderer!.rerender(createElement(Probe, { activeIndex: 3, mode: "random" }));
  });
  assert.deepEqual(resetEvents, ["random"]);

  // Switching to liked mode must never invoke prepareAfterVideoId or send after.
  const prepareCountBeforeLiked = prepareCalls.length;
  const urlCountBeforeLiked = requestedUrls.length;
  await act(async () => {
    renderer!.rerender(createElement(Probe, { activeIndex: 0, mode: "liked" }));
  });
  assert.equal(prepareCalls.length, prepareCountBeforeLiked);
  for (const url of requestedUrls.slice(urlCountBeforeLiked)) {
    assert.equal(url.searchParams.get("mode"), "liked");
    assert.equal(url.searchParams.get("after"), null);
  }
});

test("useShortsFeed preserves cycleReset across an intermediate drained retry", async (t) => {
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });

  let callIndex = 0;
  t.mock.method(globalThis, "fetch", async () => {
    callIndex += 1;
    if (callIndex === 1) {
      // First response resets the cycle but drains before delivering items.
      return Response.json({
        items: [],
        total: 2,
        feedToken: "tok-drained",
        nextCursor: 2,
        roundComplete: true,
        cycleReset: true,
      });
    }
    return Response.json({
      items: [
        { id: "rec-1", feedCursor: 1 },
        { id: "rec-2", feedCursor: 2 },
      ],
      total: 2,
      feedToken: "tok-recovered",
      nextCursor: 2,
      roundComplete: true,
    });
  });

  const resetEvents: ShortsFeedMode[] = [];
  let renderer: ReturnType<typeof render> | undefined;
  t.after(async () => {
    await act(async () => renderer?.unmount());
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  saveShortsFeedState({ feedToken: "tok-rnd-stale", cursor: 3 }, "random");

  function Probe() {
    useShortsFeed(0, () => undefined, "recommend", {
      onCycleReset: (resetMode) => resetEvents.push(resetMode),
    });
    return null;
  }

  await act(async () => {
    renderer = render(createElement(Probe));
  });

  assert.equal(callIndex, 2);
  assert.deepEqual(loadShortsFeedState("random"), { feedToken: "", cursor: 0 });
  assert.deepEqual(resetEvents, ["recommend"]);
});

test("useShortsFeed awaits async prepareAfterVideoId before fetching and aborts cleanly on mode switch", async (t) => {
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });

  const order: string[] = [];
  let releaseFirstFlush!: () => void;
  let flushIndex = 0;

  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    order.push(`fetch:${url.searchParams.get("mode")}:${url.searchParams.get("after") ?? ""}`);
    return Response.json({
      items: [
        { id: "v-1", feedCursor: 1 },
        { id: "v-2", feedCursor: 2 },
      ],
      total: 2,
      feedToken: `tok-${url.searchParams.get("mode")}`,
      nextCursor: 2,
      roundComplete: true,
    });
  });

  let renderer: ReturnType<typeof render> | undefined;
  t.after(async () => {
    await act(async () => renderer?.unmount());
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  function Probe({ mode }: { mode: ShortsFeedMode }) {
    useShortsFeed(0, () => undefined, mode, {
      prepareAfterVideoId: async ({ mode: requestMode, signal }) => {
        flushIndex += 1;
        const seq = flushIndex;
        order.push(`flush-start:${requestMode}:${seq}`);
        if (seq === 1) {
          await new Promise<void>((resolve) => {
            releaseFirstFlush = resolve;
            signal.addEventListener("abort", () => resolve(), { once: true });
          });
        }
        order.push(`flush-end:${requestMode}:${seq}`);
        return "v-active";
      },
    });
    return null;
  }

  // Mount in recommend: GET /api/shorts/next must wait until flush resolves.
  await act(async () => {
    renderer = render(createElement(Probe, { mode: "recommend" }));
  });
  assert.deepEqual(order, ["flush-start:recommend:1"]);

  // Switching to latest while recommend's flush is pending aborts recommend without issuing its GET.
  await act(async () => {
    renderer!.rerender(createElement(Probe, { mode: "latest" }));
  });
  releaseFirstFlush();
  await act(async () => {
    await Promise.resolve();
  });
  assert.equal(order.some((entry) => entry.startsWith("fetch:recommend")), false);
  assert.equal(order.some((entry) => entry.startsWith("fetch:latest")), true);

  // Switching back to recommend lets flush complete first, then issues GET with after="v-active".
  const countBeforeReturn = order.length;
  await act(async () => {
    renderer!.rerender(createElement(Probe, { mode: "recommend" }));
  });
  const afterReturn = order.slice(countBeforeReturn);
  assert.deepEqual(afterReturn.slice(0, 3), [
    "flush-start:recommend:2",
    "flush-end:recommend:2",
    "fetch:recommend:v-active",
  ]);
});
