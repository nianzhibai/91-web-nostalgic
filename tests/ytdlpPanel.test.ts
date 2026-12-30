import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render, within } from "./helpers/dom";
import { ToastProvider } from "../src/components/ToastContext";
import { TelegramPage } from "../src/admin/TelegramPage";
import { TelegramStatusProvider } from "../src/admin/telegram/TelegramStatusProvider";
import { resetTelegramAvailability } from "../src/admin/telegram/availability";
import { YTDLPPanel } from "../src/admin/telegram/YTDLPPanel";

function ytdlpStatus(overrides: Record<string, unknown> = {}) {
  return {
    available: true,
    binaryPath: "/usr/local/bin/yt-dlp",
    cookies: [],
    cookiesDir: "/data/ytdlp/cookies",
    enabled: true,
    jsRuntime: "deno",
    jsRuntimePath: "/usr/local/bin/deno",
    jsRuntimeVersion: "2.3.0",
    version: "2026.05.01",
    ...overrides,
  };
}

async function mountYTDLPPanel() {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(createElement(ToastProvider, null, createElement(YTDLPPanel)));
  });
  return view;
}

async function mountTelegramPage() {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(createElement(MemoryRouter, null, createElement(ToastProvider, null,
      createElement(TelegramStatusProvider, { workspaceActive: true }, createElement(TelegramPage)),
    )));
  });
  return view;
}

test("Telegram keeps connection faults separate from status read failures and retries only the failed request", async (t) => {
  t.after(resetTelegramAvailability);
  let statusReads = 0;
  let ytReads = 0;
  const error = "api.getYTDLPStatus is not a function";
  t.mock.method(globalThis, "fetch", async (path: string) => {
    switch (path) {
      case "/admin/api/telegram/availability":
        return Response.json({ enabled: true });
      case "/admin/api/telegram/status":
        statusReads++;
        return Response.json({ enabled: true, connection: { enabled: true, state: "error", username: "example_bot", error: "connect: timeout" } });
      case "/admin/api/ytdlp/status":
        if (++ytReads === 1) return Response.json({ error }, { status: 400 });
        return Response.json(ytdlpStatus());
      case "/admin/api/config.yaml":
        return new Response("telegram: { enabled: true }", { headers: { ETag: '"v1"' } });
      case "/admin/api/drives":
      case "/admin/api/import-jobs?source=telegram&limit=32":
        return Response.json([]);
      default:
        throw new Error(`Unexpected fetch: ${path}`);
    }
  });
  const view = await mountTelegramPage();

  const yt = within(view.getByRole("region", { name: "外链解析" }));
  assert.ok(yt.getByRole("alert"));
  await act(async () => { fireEvent.click(yt.getByRole("button", { name: "重试" })); });
  assert.equal(yt.queryByRole("alert"), null);
  assert.equal(statusReads, 1);
  assert.equal(ytReads, 2);
});

test("Telegram renders the bot's mixed feed once and retries a link by job ID", async (t) => {
  t.after(resetTelegramAvailability);
  const requests: string[] = [];
  const createdAt = new Date().toISOString();
  let retried = false;
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    if (path.startsWith("/admin/api/import-jobs")) requests.push(path);
    switch (path) {
      case "/admin/api/telegram/availability":
        return Response.json({ enabled: true });
      case "/admin/api/telegram/status":
        return Response.json({ enabled: true, connection: { enabled: true, state: "connected" } });
      case "/admin/api/ytdlp/status":
        return Response.json(ytdlpStatus());
      case "/admin/api/config.yaml":
        return new Response("telegram: { enabled: true }", { headers: { ETag: '"v1"' } });
      case "/admin/api/drives":
        return Response.json([]);
      case "/admin/api/import-jobs?source=telegram&limit=32":
        return Response.json([
          {
            id: "link", sourceKind: "ytdlp", sourceLabel: "Example", title: "Link video",
            createdAt, senderId: "12345", retryCount: retried ? 1 : 0,
            state: retried ? "downloading" : "failed", canRetry: !retried,
            stage: retried ? "ytdlp_downloading" : "", bytesDownloaded: 4, totalBytes: 10,
          },
          { id: "native", sourceKind: "telegram", title: "Bot video", state: "completed" },
        ]);
      case "/admin/api/import-jobs/link/retry":
        assert.equal(init.method, "POST");
        retried = true;
        return new Response(null, { status: 204 });
      default:
        throw new Error(`Unexpected fetch: ${path}`);
    }
  });
  const view = await mountTelegramPage();
  assert.deepEqual(requests, ["/admin/api/import-jobs?source=telegram&limit=32"]);
  assert.equal(view.getAllByRole("article").length, 2);
  const link = within(view.getAllByRole("article")[0]);
  await act(async () => { fireEvent.click(link.getByRole("button", { name: "重试" })); });
  assert.equal(retried, true);
  assert.equal((link.getByRole("progressbar") as HTMLProgressElement).position, 0.4);
});

test("YTDLPPanel clears a stale update button once status already matches the target version", async (t) => {
  let version = "2026.05.01";
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = String(input);
    if (url.endsWith("/ytdlp/status")) {
      return Response.json(ytdlpStatus({ version }));
    }
    if (url.endsWith("/ytdlp/update/check")) {
      return Response.json({
        assetName: "yt-dlp_linux",
        canUpdate: true,
        checkedAt: "2026-06-01T00:00:00Z",
        currentVersion: version,
        hasUpdate: true,
        latestVersion: "2026.06.01",
        releaseUrl: "https://example.com/release",
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  const view = await mountYTDLPPanel();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "检查更新" }));
  });
  assert.ok(view.getByRole("button", { name: "更新到 2026.06.01" }));

  // Simulate an external update picked up on window focus refresh.
  version = "2026.06.01";
  await act(async () => {
    window.dispatchEvent(new window.Event("focus"));
  });
  assert.ok(view.getByRole("button", { name: "检查更新" }));
});

test("YTDLPPanel cookies dialog confirms deletion inline without a nested modal", async (t) => {
  let cookies = [{ domain: "youtube.com", updatedAt: "2026-06-01T00:00:00Z" }];
  let deletedDomain = "";
  t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/ytdlp/status")) {
      return Response.json(ytdlpStatus({ cookies }));
    }
    if (url.endsWith("/ytdlp/cookies/youtube.com") && init?.method === "DELETE") {
      deletedDomain = "youtube.com";
      cookies = [];
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  const view = await mountYTDLPPanel();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "1 个站点" }));
  });

  const dialog = within(view.getByRole("dialog", { name: "Cookies" }));
  fireEvent.click(dialog.getByRole("button", { name: "删除 youtube.com" }));
  assert.equal(view.getAllByRole("dialog").length, 1);
  assert.equal(document.activeElement, dialog.getByRole("button", { name: "取消" }));

  fireEvent.click(dialog.getByRole("button", { name: "取消" }));
  assert.equal(deletedDomain, "");

  fireEvent.click(dialog.getByRole("button", { name: "删除 youtube.com" }));
  await act(async () => {
    fireEvent.click(dialog.getByRole("button", { name: "确认删除" }));
  });
  assert.equal(deletedDomain, "youtube.com");
  assert.ok(view.getByRole("button", { name: "添加" }));
});
