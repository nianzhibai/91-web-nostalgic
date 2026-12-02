import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, render } from "./helpers/dom";
import { notifySessionCleanup } from "../src/lib/sessionCleanup";
import {
  SHORTS_ANCHOR_MAX_CONSECUTIVE_SKIPS,
  createShortsRecommendationAnchorState,
  readShortsAnchorVideoId,
  recordShortsAnchorReaction,
  recordShortsAnchorWatchEvent,
  resetShortsRecommendationAnchor,
} from "../src/shorts/shortsRecommendationAnchor";
import { useShortsFeed } from "../src/shorts/useShortsFeed";
import { loadShortsFeedState, type ShortsFeedMode } from "../src/shorts/shortsFeed";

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
