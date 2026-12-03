import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, fireEvent, render, screen } from "./helpers/dom";
import { ToastProvider } from "../src/components/ToastContext";
import { VideoActions } from "../src/components/VideoActions";
import {
  consumePrefetchedVideoDetail,
  consumePrefetchedVideoRecommendations,
  prefetchVideoDetail,
  prefetchVideoRecommendations,
  type VideoReactionResult,
} from "../src/data/videos";
import { notifySessionCleanup } from "../src/lib/sessionCleanup";
import { SHORTS_VISIT_ID_STORAGE_KEY } from "@91/client/shorts";
import {
  ALL_SHORTS_FEED_MODES,
  loadShortsFeedState,
  saveShortsFeedState,
} from "../src/shorts/shortsFeed";
import type { VideoDetail } from "../src/types";

function sampleDetail(overrides: Partial<VideoDetail> = {}): VideoDetail {
  return {
    id: "vid-1",
    title: "测试视频",
    href: "/video/vid-1",
    thumbnail: "/p/thumb/vid-1",
    poster: "/p/thumb/vid-1",
    videoSrc: "/p/stream/vid-1",
    embedUrl: "/embed/vid-1",
    previewSrc: "",
    previewStrategy: "teaser-file",
    duration: "01:00",
    views: 10,
    likes: 5,
    dislikes: 2,
    publishedAt: "2026-12-01",
    author: "作者",
    authorProfile: {
      name: "作者",
      avatar: "",
      followers: 0,
      badges: [],
    },
    commentsList: [],
    ...overrides,
  } as VideoDetail;
}

test("VideoActions hydrates account reaction, toggles without visitId, and syncs background refresh before local edit", async (t) => {
  const requests: Array<{ path: string; method?: string; body: unknown }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path: String(input), method: init?.method, body });
    const reaction = (body as { reaction?: string } | undefined)?.reaction ?? "none";
    return new Response(
      JSON.stringify({
        reaction,
        likes: reaction === "like" ? 6 : 5,
        dislikes: reaction === "dislike" ? 3 : 2,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const reported: VideoReactionResult[] = [];
  const renderActions = (video: VideoDetail) =>
    createElement(
      ToastProvider,
      null,
      createElement(VideoActions, {
        video,
        onDeleteVideo: () => undefined,
        canDelete: false,
        onReactionChange: (result) => reported.push(result),
      })
    );

  // Hydrates initial server reaction = "like".
  const view = render(renderActions(sampleDetail({ reaction: "like", likes: 6 })));
  const likeBtn = () => screen.getByRole("button", { name: /点赞/ });
  const dislikeBtn = () => screen.getByRole("button", { name: /点踩/ });

  assert.equal(likeBtn().getAttribute("aria-pressed"), "true");
  assert.equal(dislikeBtn().getAttribute("aria-pressed"), "false");

  // Background refresh before any user click updates reaction and counts cleanly.
  view.rerender(renderActions(sampleDetail({ reaction: "dislike", likes: 5, dislikes: 3 })));
  assert.equal(likeBtn().getAttribute("aria-pressed"), "false");
  assert.equal(dislikeBtn().getAttribute("aria-pressed"), "true");

  // Clicking the active dislike button clears it to "none" without sending visitId.
  await act(async () => {
    fireEvent.click(dislikeBtn());
  });
  assert.equal(dislikeBtn().getAttribute("aria-pressed"), "false");
  assert.deepEqual(requests[0], {
    path: "/api/video/vid-1/reaction",
    method: "PUT",
    body: { reaction: "none" },
  });
  assert.deepEqual(reported[0], { reaction: "none", likes: 5, dislikes: 2 });

  // After a confirmed local click, a stale background refresh must not revert reaction.
  view.rerender(renderActions(sampleDetail({ reaction: "dislike", likes: 5, dislikes: 3 })));
  assert.equal(dislikeBtn().getAttribute("aria-pressed"), "false");
});

test("VideoActions rolls back on failure and still allows later background sync", async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("error", { status: 500 })) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const renderActions = (video: VideoDetail) =>
    createElement(
      ToastProvider,
      null,
      createElement(VideoActions, {
        video,
        onDeleteVideo: () => undefined,
        canDelete: false,
      })
    );

  const view = render(renderActions(sampleDetail({ reaction: "none", likes: 5 })));
  const likeBtn = () => screen.getByRole("button", { name: /点赞/ });

  await act(async () => {
    fireEvent.click(likeBtn());
  });
  assert.equal(likeBtn().getAttribute("aria-pressed"), "false");

  // Because the mutation failed and no local change was confirmed, background sync still applies.
  view.rerender(renderActions(sampleDetail({ reaction: "like", likes: 6 })));
  assert.equal(likeBtn().getAttribute("aria-pressed"), "true");
});

test("VideoActions failure rollback preserves a background refresh that landed mid-request", async (t) => {
  let rejectRequest!: (error: Error) => void;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() =>
    new Promise<Response>((_, reject) => {
      rejectRequest = reject;
    })) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const renderActions = (video: VideoDetail) =>
    createElement(
      ToastProvider,
      null,
      createElement(VideoActions, {
        video,
        onDeleteVideo: () => undefined,
        canDelete: false,
      })
    );

  const view = render(renderActions(sampleDetail({ reaction: "none", likes: 5, dislikes: 2 })));
  const likeBtn = () => screen.getByRole("button", { name: /点赞/ });
  const dislikeBtn = () => screen.getByRole("button", { name: /点踩/ });

  fireEvent.click(likeBtn());
  assert.equal(likeBtn().getAttribute("aria-pressed"), "true");

  // Background detail refresh arrives before the failed PUT settles.
  view.rerender(renderActions(sampleDetail({ reaction: "dislike", likes: 8, dislikes: 4 })));

  await act(async () => {
    rejectRequest(new Error("network down"));
    await Promise.resolve();
  });

  assert.equal(likeBtn().getAttribute("aria-pressed"), "false");
  assert.equal(dislikeBtn().getAttribute("aria-pressed"), "true");
  assert.match(likeBtn().textContent ?? "", /8/);
  assert.match(dislikeBtn().textContent ?? "", /4/);
});

test("session cleanup clears detail/recommendation prefetches and all shorts feed bookmarks", async (t) => {
  const originalFetch = globalThis.fetch;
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
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = String(input);
    const payload = path.endsWith("/recommendations")
      ? [{ id: "rec-1" }]
      : sampleDetail({ id: "vid-cache", reaction: "like" });
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  for (const mode of ALL_SHORTS_FEED_MODES) {
    saveShortsFeedState({ feedToken: `tok-${mode}`, cursor: 4 }, mode);
  }
  storage.set(SHORTS_VISIT_ID_STORAGE_KEY, "legacy-visit-id");
  await prefetchVideoDetail("vid-cache");
  await prefetchVideoRecommendations("vid-cache");

  notifySessionCleanup();

  assert.equal(consumePrefetchedVideoDetail("vid-cache"), null);
  assert.equal(consumePrefetchedVideoRecommendations("vid-cache"), null);
  assert.equal(storage.has(SHORTS_VISIT_ID_STORAGE_KEY), false);
  for (const mode of ALL_SHORTS_FEED_MODES) {
    assert.deepEqual(loadShortsFeedState(mode), { feedToken: "", cursor: 0 });
  }
});
