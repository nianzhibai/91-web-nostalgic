import { act, fireEvent, render } from "./helpers/dom";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import App from "../src/App";
import { AuthProvider } from "../src/admin/AuthContext";
import { loadVideoDetailPage } from "../src/lib/videoDetailRoute";
import {
  consumePrefetchedVideoDetail,
  consumePrefetchedVideoRecommendations,
  fetchVideoDetail,
  prefetchVideoDetail,
  prefetchVideoRecommendations,
} from "../src/data/videos.ts";

test("the lazy route keeps the same skeleton until the detail request settles", async (t) => {
  const first = Promise.withResolvers<Response>();
  const retry = Promise.withResolvers<Response>();
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === "/api/auth/me") return Response.json({ authenticated: true, role: "admin" });
    if (url === "/api/video/pending") return ++requests === 1 ? first.promise : retry.promise;
    return Response.json([]);
  });

  const view = render(
    createElement(
      MemoryRouter,
      { initialEntries: ["/video/pending"] },
      createElement(AuthProvider, null, createElement(App))
    )
  );
  const skeleton = () => view.queryByLabelText("视频详情加载中");
  let initial: Element | null = null;
  const observer = new MutationObserver(() => {
    initial ??= skeleton();
  });
  observer.observe(view.container, { childList: true, subtree: true });
  t.after(() => observer.disconnect());

  await act(async () => {});
  await act(async () => {
    await loadVideoDetailPage();
  });
  assert.equal(requests, 1);
  assert.ok(initial);
  assert.ok(skeleton() === initial, "Loading the page module must preserve the skeleton node");
  assert.ok(view.container.querySelector(".vd-skeleton__action--delete"));

  await act(async () => first.resolve(new Response(null, { status: 400 })));
  assert.ok(!skeleton());
  fireEvent.click(view.getByRole("button", { name: "重试" }));
  assert.equal(requests, 2);
  assert.ok(skeleton());
  await act(async () => retry.resolve(new Response(null, { status: 404 })));
  assert.ok(!skeleton());
  assert.ok(view.getByText("视频不存在或已被移除"));
});

test("recommendation prefetch is shared and consumed by one navigation", async () => {
  const originalFetch = globalThis.fetch;
  const videoID = "recommendation-prefetch-navigation-test";
  let requestCount = 0;
  globalThis.fetch = async (input) => {
    requestCount += 1;
    assert.match(String(input), /\/api\/video\/recommendation-prefetch-navigation-test\/recommendations$/);
    return new Response(JSON.stringify([{ id: "recommended-video" }]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const first = prefetchVideoRecommendations(videoID);
    const second = prefetchVideoRecommendations(videoID);
    assert.strictEqual(second, first);
    assert.strictEqual(consumePrefetchedVideoRecommendations(videoID), first);
    assert.equal(consumePrefetchedVideoRecommendations(videoID), null);
    assert.equal((await first)[0]?.id, "recommended-video");
    assert.equal(requestCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("detail-data prefetch is shared and consumed by one navigation", async () => {
  const originalFetch = globalThis.fetch;
  const videoID = "prefetch-navigation-test";
  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    return new Response(JSON.stringify({ id: videoID, title: "预取测试" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const first = prefetchVideoDetail(videoID);
    const second = prefetchVideoDetail(videoID);
    assert.strictEqual(second, first);
    assert.strictEqual(consumePrefetchedVideoDetail(videoID), first);
    assert.equal(consumePrefetchedVideoDetail(videoID), null);
    assert.equal((await first)?.id, videoID);
    assert.equal(requestCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("video detail distinguishes a missing resource from a service failure", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 404 });
    assert.equal(await fetchVideoDetail("missing-video"), null);

    globalThis.fetch = async () => new Response(null, { status: 503 });
    await assert.rejects(fetchVideoDetail("temporarily-unavailable"), /HTTP 503/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
