import { act, render, within } from "./helpers/dom";
import assert from "node:assert/strict";
import test from "node:test";
import { StrictMode, createElement } from "react";
import { waitFor } from "@testing-library/react/pure";
import { MemoryRouter, useNavigate } from "react-router";
import Artplayer from "artplayer";
import SharedVideoPage from "../src/pages/SharedVideoPage";

for (const name of ["HTMLCanvasElement", "Image"] as const) {
  Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
}
Object.assign(globalThis, {
  screen: window.screen,
  location: window.location,
});
Artplayer.LOG_VERSION = false;
window.HTMLMediaElement.prototype.load = () => {};
window.HTMLMediaElement.prototype.pause = () => {};
window.HTMLMediaElement.prototype.play = async () => {};
window.HTMLMediaElement.prototype.canPlayType = () => "probably";

function shareClaim(title = "一次性分享视频") {
  return {
    shareId: "share-1",
    expiresAt: "2026-12-31T00:00:00Z",
    video: {
      id: "video-1",
      title,
      videoSrc: "/p/share/share-1/stream",
      poster: "/p/share/share-1/poster",
      views: 42,
      likes: 3,
      dislikes: 0,
      sourceLabel: "115网盘",
      publishedAt: "2026-10-01",
      tags: ["精选"],
    },
  };
}

test("opening /share#<token> posts token in JSON body, strips the fragment, and renders the video", async (t) => {
  window.history.replaceState(null, "", "/share#secret-token-1");
  const replaceState = t.mock.method(window.history, "replaceState");
  t.after(() => {
    window.history.replaceState(null, "", "/");
    document.title = "";
  });

  let resolveClaim!: (response: Response) => void;
  const requests: Array<{ url: string; method?: string; body?: string }> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      url: String(input),
      method: init?.method,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    return new Promise<Response>((resolve) => {
      resolveClaim = resolve;
    });
  });

  const view = render(
    createElement(
      MemoryRouter,
      { initialEntries: ["/share#secret-token-1"] },
      createElement(SharedVideoPage)
    )
  );

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "/api/share/consume");
  assert.equal(requests[0].method, "POST");
  assert.doesNotMatch(requests[0].url, /secret-token-1/);
  assert.deepEqual(JSON.parse(requests[0].body ?? "{}"), { token: "secret-token-1" });
  assert.equal(replaceState.mock.callCount(), 0);
  assert.equal(window.location.hash, "#secret-token-1");

  await act(async () => {
    resolveClaim(Response.json(shareClaim("一次性分享测试视频")));
  });

  await view.findByRole("heading", { name: "一次性分享测试视频" });
  assert.equal(replaceState.mock.callCount(), 1);
  assert.equal(replaceState.mock.calls[0].arguments[2], "/share");
  assert.equal(window.location.pathname, "/share");
  assert.equal(window.location.hash, "");
  assert.equal(document.title, "一次性分享测试视频 - 视频分享");
  await waitFor(() => {
    const video = view.container.querySelector("video");
    assert.ok(video);
    assert.equal(video.getAttribute("aria-label"), "一次性分享测试视频");
    assert.equal(video.getAttribute("src"), "/p/share/share-1/stream");
  });
});

test("duplicate mounts and StrictMode only issue a single /api/share/consume request", async (t) => {
  t.after(() => {
    window.history.replaceState(null, "", "/");
    document.title = "";
  });

  let resolveFetch!: (response: Response) => void;
  let fetchCount = 0;
  t.mock.method(globalThis, "fetch", async () => {
    fetchCount++;
    return new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
  });

  const view = render(
    createElement(
      StrictMode,
      null,
      createElement(
        MemoryRouter,
        { initialEntries: ["/share#dedupe-token"] },
        createElement(SharedVideoPage),
        createElement(SharedVideoPage)
      )
    )
  );

  assert.equal(fetchCount, 1);

  await act(async () => {
    resolveFetch(Response.json(shareClaim("共享领取视频")));
  });

  const headings = await view.findAllByRole("heading", { name: "共享领取视频" });
  assert.equal(headings.length, 2);
  assert.equal(fetchCount, 1);
});

test("missing token or 404/410 claim renders unavailable alert without leaving stale ready state", async (t) => {
  t.after(() => {
    window.history.replaceState(null, "", "/");
    document.title = "";
  });

  let fetchCount = 0;
  let resolveGone!: (response: Response) => void;
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    fetchCount++;
    const { token } = JSON.parse(String(init?.body ?? "{}")) as { token?: string };
    if (token === "valid-token") return Response.json(shareClaim("有效分享视频"));
    if (token === "missing-404") return new Response("not found", { status: 404 });
    if (token === "used-410") {
      return new Promise<Response>((resolve) => {
        resolveGone = resolve;
      });
    }
    return new Response("unexpected", { status: 500 });
  });

  const missingView = render(
    createElement(MemoryRouter, { initialEntries: ["/share"] }, createElement(SharedVideoPage))
  );
  const missingAlert = await within(missingView.getByRole("main")).findByRole("alert");
  assert.match(missingAlert.textContent ?? "", /当前链接已失效/);
  assert.equal(fetchCount, 0);
  missingView.unmount();

  const notFoundView = render(
    createElement(
      MemoryRouter,
      { initialEntries: ["/share#missing-404"] },
      createElement(SharedVideoPage)
    )
  );
  const notFoundAlert = await within(notFoundView.getByRole("main")).findByRole("alert");
  assert.match(notFoundAlert.textContent ?? "", /当前链接已失效/);
  notFoundView.unmount();

  let navigateTo!: (to: string) => void;
  function Harness() {
    navigateTo = useNavigate();
    return createElement(SharedVideoPage);
  }

  const transitionView = render(
    createElement(MemoryRouter, { initialEntries: ["/share#valid-token"] }, createElement(Harness))
  );
  await transitionView.findByRole("heading", { name: "有效分享视频" });

  await act(async () => {
    navigateTo("/share#used-410");
  });
  assert.equal(transitionView.queryByRole("heading", { name: "有效分享视频" }), null);
  assert.equal(transitionView.container.querySelector("video"), null);
  assert.ok(transitionView.container.querySelector('[aria-busy="true"]'));

  await act(async () => {
    resolveGone(new Response("gone", { status: 410 }));
  });
  const goneAlert = await within(transitionView.getByRole("main")).findByRole("alert");
  assert.match(goneAlert.textContent ?? "", /当前链接已失效/);
  assert.equal(transitionView.queryByRole("heading", { name: "有效分享视频" }), null);
  assert.equal(transitionView.container.querySelector("video"), null);
  assert.equal(document.title, "分享链接已失效");
});
