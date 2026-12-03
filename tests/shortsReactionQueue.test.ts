import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useRef } from "react";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render, screen } from "./helpers/dom";
import type { ShortsItem, VideoReactionResult } from "../src/data/videos";
import type { VideoReaction } from "../src/lib/videoReaction";
import { createShortsReactionQueue } from "../src/shorts/shortsReactionQueue";
import { ShortsSlide } from "../src/shorts/ShortsSlide";
import { useShortsFeed } from "../src/shorts/useShortsFeed";
import type { ShortsSlideTelemetryCallbacks } from "../src/lib/useShortsTelemetry";

const noopTelemetry: ShortsSlideTelemetryCallbacks = {
  markPresented: () => undefined,
  onTimeUpdate: () => undefined,
  onPause: () => undefined,
};

test("createShortsReactionQueue serializes per-video updates, preserves per-tap metadata, handles server clamping, and evicts settled entries", async () => {
  type Deferred = {
    videoId: string;
    reaction: VideoReaction;
    resolve: (result: VideoReactionResult) => void;
    reject: (error: Error) => void;
  };
  const pending: Deferred[] = [];
  const confirmedTransitions: Array<{
    videoId: string;
    reaction: VideoReaction;
    previous: VideoReaction;
    meta?: { mode: string };
  }> = [];

  const queue = createShortsReactionQueue<{ mode: string }>({
    submit: (videoId, reaction) =>
      new Promise<VideoReactionResult>((resolve, reject) => {
        pending.push({ videoId, reaction, resolve, reject });
      }),
    onConfirmed: (videoId, result, previous, meta) => {
      confirmedTransitions.push({ videoId, reaction: result.reaction, previous, meta });
    },
  });

  // 1) Rapid like -> none -> like issues only ONE PUT because the final target matches the in-flight request.
  const first = queue.enqueue("v1", "like", { reaction: "none", likes: 10 }, { mode: "random" });
  const second = queue.enqueue("v1", "none", first.optimistic, { mode: "random" });
  const third = queue.enqueue("v1", "like", second.optimistic, { mode: "random" });
  assert.equal(pending.length, 1);
  assert.deepEqual(first.optimistic, { reaction: "like", likes: 11 });
  assert.deepEqual(second.optimistic, { reaction: "none", likes: 10 });
  assert.deepEqual(third.optimistic, { reaction: "like", likes: 11 });
  // While in flight, read() exposes the optimistic snapshot over stale server props.
  assert.deepEqual(queue.read("v1", "none", 10), { reaction: "like", likes: 11 });

  pending.shift()!.resolve({ reaction: "like", likes: 11, dislikes: 0 });
  const [o1, o2, o3] = await Promise.all([first.promise, second.promise, third.promise]);
  assert.equal(pending.length, 0);
  assert.equal(o1.superseded, true);
  assert.equal(o2.superseded, true);
  assert.equal(o3.superseded, false);
  assert.equal(o3.status, "confirmed");
  // Once settled, the entry is evicted so fresh server batches surface updated counts.
  assert.deepEqual(queue.read("v1", "like", 25), { reaction: "like", likes: 25 });

  // 2) Rapid none -> like -> dislike serializes PUT #2 after PUT #1; if PUT #2 fails,
  //    state rolls back to PUT #1's server-confirmed "like" (likes=4), never stale "none".
  const step1 = queue.enqueue("v2", "like", { reaction: "none", likes: 3 }, { mode: "recommend" });
  const step2 = queue.enqueue("v2", "dislike", step1.optimistic, { mode: "recommend" });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].reaction, "like");

  pending.shift()!.resolve({ reaction: "like", likes: 4, dislikes: 0 });
  const step1Outcome = await step1.promise;
  assert.equal(step1Outcome.superseded, true);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].reaction, "dislike");

  pending.shift()!.reject(new Error("network"));
  const step2Outcome = await step2.promise;
  assert.equal(step2Outcome.superseded, false);
  assert.equal(step2Outcome.status, "failed");
  if (step2Outcome.status === "failed") {
    assert.deepEqual(step2Outcome.snapshot, { reaction: "like", likes: 4 });
  }
  assert.deepEqual(confirmedTransitions, [
    { videoId: "v1", reaction: "like", previous: "none", meta: { mode: "random" } },
    { videoId: "v2", reaction: "like", previous: "none", meta: { mode: "recommend" } },
  ]);

  // 3) If the server returns a different reaction than requested (e.g. clamped to "none"),
  //    the queue accepts the server result in ONE request instead of retrying infinitely.
  let overrideSubmitCalls = 0;
  const overrideQueue = createShortsReactionQueue({
    submit: async () => {
      overrideSubmitCalls += 1;
      if (overrideSubmitCalls > 5) throw new Error("infinite retry detected");
      return { reaction: "none", likes: 0, dislikes: 0 };
    },
  });
  const clamped = overrideQueue.enqueue("v-clamped", "like", { reaction: "none", likes: 0 });
  const clampedOutcome = await clamped.promise;
  assert.equal(overrideSubmitCalls, 1);
  assert.equal(clampedOutcome.status, "confirmed");
  assert.equal(clampedOutcome.superseded, false);
  assert.deepEqual(overrideQueue.read("v-clamped", "none", 0), { reaction: "none", likes: 0 });
});

test("ShortsSlide exposes tri-state dislike button with in-place feedback, auto-advance callback, rollback, and remount like count sync", async () => {
  const calls: Array<{ videoId: string; reaction: VideoReaction }> = [];
  const huds: string[] = [];
  const dislikedKeys: string[] = [];
  let cancelCount = 0;
  let shouldFail = false;
  let queueItemState: { reaction: VideoReaction; likes: number } = {
    reaction: "like",
    likes: 3,
  };

  const reactionQueue = createShortsReactionQueue({
    submit: async (videoId, reaction): Promise<VideoReactionResult> => {
      calls.push({ videoId, reaction });
      if (shouldFail) throw new Error("failed");
      return {
        reaction,
        likes: reaction === "like" ? 4 : 2,
        dislikes: reaction === "dislike" ? 1 : 0,
      };
    },
    onConfirmed: (_videoId, result) => {
      queueItemState = { reaction: result.reaction, likes: result.likes };
    },
  });

  function Harness({
    serverReaction,
    serverLikes,
  }: {
    serverReaction?: VideoReaction;
    serverLikes?: number;
  }) {
    const viewedIdsRef = useRef(new Set<string>());
    return createElement(
      MemoryRouter,
      null,
      createElement(ShortsSlide, {
        item: {
          id: "short-1",
          title: "短视频 1",
          href: "/video/short-1",
          thumbnail: "/thumb.jpg",
          poster: "/thumb.jpg",
          videoSrc: "/v.mp4",
          previewSrc: "",
          previewStrategy: "teaser-file",
          duration: "00:15",
          views: 10,
          likes: serverLikes ?? queueItemState.likes,
          publishedAt: "2026-12-01",
          reaction: serverReaction ?? queueItemState.reaction,
        } as ShortsItem,
        itemKey: "tok:1",
        index: 0,
        isActive: false,
        isDesktop: true,
        usesIOSLoopControl: false,
        canGoPrevious: false,
        canGoNext: true,
        shouldRenderContent: true,
        keyboardFastPlayback: false,
        videoSlotRef: () => undefined,
        getVideoForIndex: () => null,
        muted: true,
        playWithAudioFallback: () => Promise.resolve(),
        onToggleMute: () => undefined,
        volume: 1,
        onVolumeChange: () => undefined,
        autoAdvance: false,
        onAutoAdvanceChange: () => undefined,
        playbackRate: 1,
        onPlaybackRateChange: () => undefined,
        clearScreen: false,
        fullscreenSupported: false,
        isFullscreen: false,
        onRequestFullscreen: async () => false,
        onClearScreenChange: () => undefined,
        onReactionChange: (videoId, next, baseline) =>
          reactionQueue.enqueue(videoId, next, baseline),
        getReactionState: (id, reaction, likes) =>
          reactionQueue.read(id, reaction, likes),
        subscribeReactionState: (id, listener) =>
          reactionQueue.subscribe(id, listener),
        onDislikeSuccess: (key) => dislikedKeys.push(key),
        onCancelDislikeAdvance: () => {
          cancelCount += 1;
        },
        registerKeyboardLikeHandler: () => undefined,
        canHide: false,
        onHideSuccess: () => undefined,
        onGoToSlide: () => undefined,
        onActiveReadyForPreload: () => undefined,
        onActiveNeedsPriority: () => undefined,
        onSourceCached: () => undefined,
        onUserPausedChange: () => undefined,
        isVideoPausedByUser: () => false,
        viewedIdsRef,
        telemetry: noopTelemetry,
        onRouteClick: () => undefined,
        showHud: (text) => huds.push(text),
        onShareCopied: () => undefined,
      })
    );
  }

  const view = render(createElement(Harness, { serverReaction: "like" }));
  const dislikeBtn = () => screen.getByRole("button", { name: /点踩/ });
  const likeBtn = () => screen.getByRole("button", { name: /点赞/ });

  assert.equal(likeBtn().getAttribute("aria-pressed"), "true");
  assert.equal(dislikeBtn().getAttribute("aria-pressed"), "false");

  // Disliking a liked clip clears like, triggers auto-advance callback, and emits no success toast.
  await act(async () => {
    fireEvent.click(dislikeBtn());
  });
  assert.equal(likeBtn().getAttribute("aria-pressed"), "false");
  assert.equal(dislikeBtn().getAttribute("aria-pressed"), "true");
  assert.deepEqual(calls[0], { videoId: "short-1", reaction: "dislike" });
  assert.deepEqual(huds, []);
  assert.deepEqual(dislikedKeys, ["tok:1"]);

  // Clicking dislike again undoes it silently and cancels pending advance.
  await act(async () => {
    fireEvent.click(dislikeBtn());
  });
  assert.equal(dislikeBtn().getAttribute("aria-pressed"), "false");
  assert.deepEqual(huds, []);
  assert.ok(cancelCount >= 1);

  // Failed request rolls back to previous reaction and shows error HUD.
  await act(async () => {
    fireEvent.click(dislikeBtn());
  });
  shouldFail = true;
  await act(async () => {
    fireEvent.click(dislikeBtn());
  });
  assert.equal(dislikeBtn().getAttribute("aria-pressed"), "true");
  assert.deepEqual(huds, ["操作失败，请重试"]);

  // Remounting the slide after liking reads the queue-synced item state (4), and
  // a later fresh server batch with an updated count (12) is not shadowed by stale cache.
  shouldFail = false;
  await act(async () => {
    fireEvent.click(likeBtn());
  });
  assert.equal(likeBtn().textContent, "4");
  await act(async () => {
    view.unmount();
  });
  const remounted = render(createElement(Harness, {}));
  assert.equal(likeBtn().getAttribute("aria-pressed"), "true");
  assert.equal(likeBtn().textContent, "4");
  await act(async () => {
    remounted.unmount();
  });
  render(createElement(Harness, { serverReaction: "like", serverLikes: 12 }));
  assert.equal(likeBtn().getAttribute("aria-pressed"), "true");
  assert.equal(likeBtn().textContent, "12");
});

test("remounted ShortsSlide receives failure rollback via queue subscription", async () => {
  let rejectInFlight!: (error: Error) => void;
  const reactionQueue = createShortsReactionQueue({
    submit: () =>
      new Promise<VideoReactionResult>((_resolve, reject) => {
        rejectInFlight = reject;
      }),
  });

  function Harness() {
    const viewedIdsRef = useRef(new Set<string>());
    return createElement(
      MemoryRouter,
      null,
      createElement(ShortsSlide, {
        item: {
          id: "short-inflight",
          title: "在途测试",
          href: "/video/short-inflight",
          thumbnail: "/thumb.jpg",
          poster: "/thumb.jpg",
          videoSrc: "/v.mp4",
          previewSrc: "",
          previewStrategy: "teaser-file",
          duration: "00:15",
          views: 10,
          likes: 3,
          publishedAt: "2026-12-01",
          reaction: "none",
        } as ShortsItem,
        itemKey: "tok:inflight",
        index: 0,
        isActive: false,
        isDesktop: true,
        usesIOSLoopControl: false,
        canGoPrevious: false,
        canGoNext: true,
        shouldRenderContent: true,
        keyboardFastPlayback: false,
        videoSlotRef: () => undefined,
        getVideoForIndex: () => null,
        muted: true,
        playWithAudioFallback: () => Promise.resolve(),
        onToggleMute: () => undefined,
        volume: 1,
        onVolumeChange: () => undefined,
        autoAdvance: false,
        onAutoAdvanceChange: () => undefined,
        playbackRate: 1,
        onPlaybackRateChange: () => undefined,
        clearScreen: false,
        fullscreenSupported: false,
        isFullscreen: false,
        onRequestFullscreen: async () => false,
        onClearScreenChange: () => undefined,
        onReactionChange: (videoId, next, baseline) =>
          reactionQueue.enqueue(videoId, next, baseline),
        getReactionState: (id, reaction, likes) =>
          reactionQueue.read(id, reaction, likes),
        subscribeReactionState: (id, listener) =>
          reactionQueue.subscribe(id, listener),
        onDislikeSuccess: () => undefined,
        onCancelDislikeAdvance: () => undefined,
        registerKeyboardLikeHandler: () => undefined,
        canHide: false,
        onHideSuccess: () => undefined,
        onGoToSlide: () => undefined,
        onActiveReadyForPreload: () => undefined,
        onActiveNeedsPriority: () => undefined,
        onSourceCached: () => undefined,
        onUserPausedChange: () => undefined,
        isVideoPausedByUser: () => false,
        viewedIdsRef,
        telemetry: noopTelemetry,
        onRouteClick: () => undefined,
        showHud: () => undefined,
        onShareCopied: () => undefined,
      })
    );
  }

  const firstMount = render(createElement(Harness));
  const likeBtn = () => screen.getByRole("button", { name: /点赞/ });

  // Click like (optimistically liked, likes=4), then unmount and remount while PUT is still in flight.
  await act(async () => {
    fireEvent.click(likeBtn());
  });
  assert.equal(likeBtn().getAttribute("aria-pressed"), "true");
  assert.equal(likeBtn().textContent, "4");

  await act(async () => {
    firstMount.unmount();
  });
  render(createElement(Harness));
  assert.equal(likeBtn().getAttribute("aria-pressed"), "true");
  assert.equal(likeBtn().textContent, "4");

  // When the in-flight PUT fails, the newly mounted slide must roll back to none / 3.
  await act(async () => {
    rejectInFlight(new Error("network"));
  });
  assert.equal(likeBtn().getAttribute("aria-pressed"), "false");
  assert.equal(likeBtn().textContent, "3");
});

test("useShortsFeed updateItemReaction patches matching queued items in place", async (t) => {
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
        { id: "v-1", feedCursor: 1, reaction: "none", likes: 3 },
        { id: "v-2", feedCursor: 2, reaction: "none", likes: 7 },
      ],
      total: 2,
      feedToken: "tok-sync",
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

  let feed!: ReturnType<typeof useShortsFeed>;
  function Probe() {
    feed = useShortsFeed(0, () => undefined, "latest");
    return null;
  }

  await act(async () => {
    renderer = render(createElement(Probe));
  });

  await act(async () => {
    feed.updateItemReaction("v-1", { reaction: "like", likes: 4 });
  });
  assert.equal(feed.items[0].reaction, "like");
  assert.equal(feed.items[0].likes, 4);
  assert.equal(feed.items[1].reaction, "none");
  assert.equal(feed.items[1].likes, 7);
});
