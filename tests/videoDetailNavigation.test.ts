import assert from "node:assert/strict";
import test from "node:test";
import { notifySessionCleanup } from "../src/lib/sessionCleanup";
import {
  consumePrefetchedVideoDetail,
  consumePrefetchedVideoRecommendations,
  prefetchVideoDetail,
  prefetchVideoRecommendations,
} from "../src/data/videos.ts";

test("recommendation prefetch is shared and consumed by one navigation", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json([{ id: "recommended" }]));
  const first = prefetchVideoRecommendations("current");
  assert.equal(prefetchVideoRecommendations("current"), first);
  assert.equal(consumePrefetchedVideoRecommendations("current"), first);
  assert.equal(consumePrefetchedVideoRecommendations("current"), null);
  assert.equal((await first)[0]?.id, "recommended");
  assert.equal(request.mock.callCount(), 1);
});

test("detail prefetch is shared and consumed by one navigation", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ id: "current" }));
  const first = prefetchVideoDetail("current");
  assert.equal(prefetchVideoDetail("current"), first);
  assert.equal(consumePrefetchedVideoDetail("current"), first);
  assert.equal(consumePrefetchedVideoDetail("current"), null);
  assert.equal((await first)?.id, "current");
  assert.equal(request.mock.callCount(), 1);
});

test("session cleanup discards prefetched detail and recommendations", async (t) => {
  t.mock.method(globalThis, "fetch", async (input: string) =>
    Response.json(String(input).endsWith("/recommendations") ? [{ id: "other" }] : { id: "current" })
  );
  await prefetchVideoDetail("current");
  await prefetchVideoRecommendations("current");
  notifySessionCleanup();
  assert.equal(consumePrefetchedVideoDetail("current"), null);
  assert.equal(consumePrefetchedVideoRecommendations("current"), null);
});
