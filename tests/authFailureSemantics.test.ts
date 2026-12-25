import { fireEvent, render } from "./helpers/dom";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import {
  SHORTS_VISIT_ID_STORAGE_KEY,
  loadShortsFeedState,
  saveShortsFeedState,
} from "@91/client/shorts";
import { AuthProvider, useAuth } from "../src/admin/AuthContext";
import { RequireAuth } from "../src/admin/RequireAuth";
import { notifySessionCleanup } from "../src/lib/sessionCleanup";
import { ALL_SHORTS_FEED_MODES } from "../src/lib/shortsFeedModes";

test("cold-start notifySessionCleanup clears persisted shorts bookmarks without lazy data modules loaded", (t) => {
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
  t.after(() => {
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  for (const mode of ALL_SHORTS_FEED_MODES) {
    saveShortsFeedState({ feedToken: `stale-${mode}`, cursor: 3 }, mode);
    assert.equal(loadShortsFeedState(mode).cursor, 3);
  }
  storage.set(SHORTS_VISIT_ID_STORAGE_KEY, "stale-legacy-visit");

  notifySessionCleanup();

  assert.equal(storage.has(SHORTS_VISIT_ID_STORAGE_KEY), false);
  for (const mode of ALL_SHORTS_FEED_MODES) {
    assert.deepEqual(loadShortsFeedState(mode), { feedToken: "", cursor: 0 });
  }
});

test("initial /api/auth/me 503 or network error keeps status unavailable and blocks redirect to /login", async (t) => {
  const failures: Array<{ name: string; respond: () => Promise<Response> }> = [
    { name: "HTTP 503", respond: async () => new Response("service unavailable", { status: 503 }) },
    { name: "network error", respond: async () => { throw new TypeError("Failed to fetch"); } },
  ];

  for (const failure of failures) {
    let shouldFail = true;
    const fetchMock = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
      assert.equal(new URL(String(input), window.location.origin).pathname, "/api/auth/me");
      if (shouldFail) return failure.respond();
      return Response.json({ authenticated: true, role: "user" });
    });

    let currentStatus = "";
    function StatusProbe() {
      currentStatus = useAuth().status;
      return null;
    }

    const view = render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/protected"] },
        createElement(
          AuthProvider,
          null,
          createElement(StatusProbe),
          createElement(
            Routes,
            null,
            createElement(Route, {
              path: "/protected",
              element: createElement(RequireAuth, null, createElement("div", null, "Protected Content")),
            }),
            createElement(Route, {
              path: "/login",
              element: createElement("div", null, "Login Page"),
            })
          )
        )
      )
    );

    await view.findByRole("alert");
    assert.equal(currentStatus, "unavailable", failure.name);
    assert.equal(view.queryByText("Login Page"), null, failure.name);
    assert.equal(view.queryByText("Protected Content"), null, failure.name);

    shouldFail = false;
    fireEvent.click(view.getByRole("button", { name: "重试" }));
    await view.findByText("Protected Content");
    assert.equal(currentStatus, "authed", failure.name);

    view.unmount();
    fetchMock.mock.restore();
  }
});
