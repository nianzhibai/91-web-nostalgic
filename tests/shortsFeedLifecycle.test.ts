import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, render } from "./helpers/dom";
import { useShortsFeed } from "../src/shorts/useShortsFeed";
import { loadShortsFeedState, saveShortsFeedState, type ShortsFeedMode } from "../src/shorts/shortsFeed";

test("switching shorts modes aborts old work and ignores late responses after returning", async (t) => {
  let renderer: ReturnType<typeof render> | undefined;
  const pending: { mode: string; signal: AbortSignal; resolve: (value: Response) => void }[] = [];
  t.mock.method(globalThis, "fetch", (input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>(resolve => {
    pending.push({ mode: new URL(String(input), "http://localhost").searchParams.get("mode")!,
      signal: init!.signal as AbortSignal, resolve });
  }));
  let state!: ReturnType<typeof useShortsFeed>;
  function Probe({ mode }: { mode: ShortsFeedMode }) {
    state = useShortsFeed(0, () => {}, mode);
    return null;
  }
  const response = (token: string) => Response.json({
    items: [1, 2].map(feedCursor => ({ id: `${token}-${feedCursor}`, feedCursor })),
    total: 2, feedToken: token, nextCursor: 2, roundComplete: true,
  });
  saveShortsFeedState({ feedToken: "latest-bookmark", cursor: 5 }, "latest");
  await act(async () => { renderer = render(createElement(Probe, { mode: "latest" })); });
  assert.equal(pending[0].mode, "latest");
  await act(async () => renderer!.rerender(createElement(Probe, { mode: "hot" })));
  assert.equal(pending[0].signal.aborted, true);
  await act(async () => pending[1].resolve(response("hot-feed")));
  assert.equal(state.items[0].id, "hot-feed-1");
  await act(async () => renderer!.rerender(createElement(Probe, { mode: "latest" })));
  assert.equal(state.loading, true);
  await act(async () => pending[0].resolve(response("stale-feed")));
  assert.equal(state.items.length, 0);
  assert.equal(state.loading, true);
  assert.equal(loadShortsFeedState("latest").feedToken, "latest-bookmark");
  await act(async () => pending[2].resolve(response("fresh-feed")));
  assert.equal(state.items[0].id, "fresh-feed-1");
  assert.equal(state.loading, false);
  await act(async () => window.dispatchEvent(new Event("pagehide")));
  assert.equal(loadShortsFeedState("latest").feedToken, "fresh-feed");
  assert.equal(loadShortsFeedState("hot").feedToken, "hot-feed");
});

test("an expired bookmark restarts the feed and persists only the watched cursor", async (t) => {
  saveShortsFeedState({ feedToken: "expired", cursor: 9 }, "latest");
  const requests: URLSearchParams[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    requests.push(new URL(String(input), window.location.href).searchParams);
    if (requests.length === 1) return new Response(null, { status: 410 });
    return Response.json({
      items: [{ id: "current", feedCursor: 1 }, { id: "next", feedCursor: 2 }],
      total: 2, feedToken: "fresh", nextCursor: 2, roundComplete: true,
    });
  });
  let state!: ReturnType<typeof useShortsFeed>;
  function Probe() {
    state = useShortsFeed(0, () => {}, "latest");
    return null;
  }

  await act(async () => { render(createElement(Probe)); });
  assert.deepEqual(requests.map(query => query.get("feedToken")), ["expired", null]);
  assert.deepEqual(state.items.map(item => item.id), ["current", "next"]);
  window.dispatchEvent(new Event("pagehide"));
  assert.deepEqual(loadShortsFeedState("latest"), { feedToken: "fresh", cursor: 1 });
});
