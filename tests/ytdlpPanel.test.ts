import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render, within } from "./helpers/dom";
import { ToastProvider } from "../src/components/ToastContext";
import { TelegramPage } from "../src/admin/TelegramPage";
import { TelegramStatusProvider } from "../src/admin/telegram/TelegramStatusProvider";
import { resetTelegramAvailability } from "../src/admin/telegram/availability";
import { YTDLPPanel, formatJSRuntime } from "../src/admin/telegram/YTDLPPanel";

window.scrollTo = () => {};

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
  const bot = within(view.getByRole("region", { name: "连接状态" }));
  assert.equal(bot.getByText("连接异常").closest(".tg-status")?.textContent, "连接异常");
  assert.ok(bot.getByRole("button", { name: "测试连接" }));
  assert.equal(bot.queryByText("connect: timeout"), null);

  const yt = within(view.getByRole("region", { name: "外链解析" }));
  assert.equal(yt.getByRole("alert").textContent, "状态读取失败");
  assert.equal(yt.queryByText("yt-dlp 不可用"), null);
  assert.equal(yt.queryByText(error), null);
  assert.equal(view.container.querySelector(".tg-service-card details"), null);
  assert.equal(yt.queryByRole("button", { name: "检查更新" }), null);
  const retry = yt.getByRole("button", { name: "重试" });
  assert.equal(retry.querySelector("svg"), null);
  await act(async () => { fireEvent.click(retry); });
  assert.ok(yt.getByText("yt-dlp 可用"));
  assert.ok(yt.getByRole("button", { name: "检查更新" }));
  assert.equal(yt.queryByRole("alert"), null);
  assert.equal(statusReads, 1);
  assert.equal(ytReads, 2);
});

test("YTDLPPanel keeps previous metrics with a single error title after a failed refresh", async (t) => {
  let failed = false;
  t.mock.method(globalThis, "fetch", async () => failed
    ? Response.json({ error: "status unavailable" }, { status: 400 })
    : Response.json(ytdlpStatus()));
  const view = await mountYTDLPPanel();
  assert.ok(view.getByText("yt-dlp 可用"));
  failed = true;
  await act(async () => { window.dispatchEvent(new window.Event("focus")); });
  assert.equal(view.getByRole("alert").textContent, "状态刷新失败");
  assert.ok(view.getByText("/usr/local/bin/yt-dlp"));
  assert.equal(view.queryByText("yt-dlp 可用"), null);
});

test("YTDLPPanel explains a missing backend endpoint in the same status area", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "Not Found" }, { status: 404 }));
  const view = await mountYTDLPPanel();
  assert.equal(view.getByRole("alert").textContent, "后端不支持外链解析");
  assert.equal(view.queryByText("yt-dlp 不可用"), null);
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
  assert.ok(link.getByText("Example"));
  assert.equal(link.getByText("刚刚").getAttribute("datetime"), createdAt);
  assert.ok(link.getByText("10 B"));
  assert.ok(link.getByText("12345"));
  assert.equal(link.getByRole("button", { name: "重试" }).querySelector("svg"), null);
  await act(async () => { fireEvent.click(link.getByRole("button", { name: "重试" })); });
  assert.ok(link.getByText("正在下载外链"));
  assert.ok(link.getByText("已重试 1 次"));
  assert.ok(link.getByText("4 B / 10 B"));
  assert.equal(link.queryByText("10 B"), null);
  assert.equal((link.getByRole("progressbar") as HTMLProgressElement).position, 0.4);
});

test("YTDLPPanel renders unavailable status neutrally when disabled and as error when enabled", async (t) => {
  let enabled = false;
  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (String(input).endsWith("/ytdlp/status")) {
      return Response.json(
        ytdlpStatus({
          enabled,
          available: false,
          version: "",
          binaryPath: "",
          jsRuntime: "",
          jsRuntimeVersion: "",
          error: "yt-dlp not found",
        }),
      );
    }
    throw new Error(`Unexpected fetch: ${input}`);
  });

  const disabledView = await mountYTDLPPanel();
  assert.ok(disabledView.container.textContent?.includes("未启用"));
  const disabledStatus = disabledView.container.querySelector(".tg-status");
  assert.equal(disabledStatus?.classList.contains("is-error"), false);
  assert.equal(disabledStatus?.textContent, "yt-dlp 不可用");
  disabledView.unmount();

  enabled = true;
  const enabledView = await mountYTDLPPanel();
  const enabledStatus = enabledView.container.querySelector(".tg-status");
  assert.equal(enabledStatus?.classList.contains("is-error"), true);
  assert.equal(enabledStatus?.textContent, "yt-dlp 不可用");
  assert.equal(enabledView.getByRole("button", { name: "重新检测" }).querySelector("svg"), null);
});

test("YTDLPPanel confirms up-to-date inline and updates when a newer version is available", async (t) => {
  let currentVersion = "2026.05.01";
  let hasUpdate = false;
  let updateCalls = 0;

  t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/ytdlp/status")) {
      return Response.json(ytdlpStatus({ version: currentVersion }));
    }
    if (url.endsWith("/ytdlp/update/check")) {
      return Response.json({
        assetName: "yt-dlp_linux",
        canUpdate: true,
        checkedAt: "2026-06-01T00:00:00Z",
        currentVersion,
        hasUpdate,
        latestVersion: "2026.06.01",
        releaseUrl: "https://example.com/release",
      });
    }
    if (url.endsWith("/ytdlp/update") && init?.method === "POST") {
      updateCalls += 1;
      currentVersion = "2026.06.01";
      return Response.json({
        binaryPath: "/usr/local/bin/yt-dlp",
        currentVersion,
        previousVersion: "2026.05.01",
        updated: true,
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  const view = await mountYTDLPPanel();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "检查更新" }));
  });
  assert.ok(view.getByRole("button", { name: "已是最新" }));

  hasUpdate = true;
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "已是最新" }));
  });
  const updateButton = view.getByRole("button", { name: "更新到 2026.06.01" });
  await act(async () => {
    fireEvent.click(updateButton);
  });
  assert.equal(updateCalls, 1);
  assert.ok(view.getByRole("button", { name: "检查更新" }));
  assert.ok(view.container.textContent?.includes("2026.06.01"));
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

test("YTDLPPanel cookies dialog supports saving immediately and deleting without a warning icon", async (t) => {
  let cookies: Array<{ domain: string; sizeBytes: number; updatedAt: string }> = [];
  let savedPayload: { domain: string; content: string } | null = null;
  let deletedDomain = "";

  t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/ytdlp/status")) {
      return Response.json(ytdlpStatus({ cookies }));
    }
    if (url.includes("/ytdlp/cookies/") && init?.method === "PUT") {
      const domain = decodeURIComponent(url.split("/ytdlp/cookies/")[1]);
      const body = JSON.parse(String(init.body)) as { content: string };
      savedPayload = { domain, content: body.content };
      const entry = {
        domain,
        sizeBytes: body.content.length,
        updatedAt: "2026-06-01T00:00:00Z",
      };
      cookies = [...cookies.filter((item) => item.domain !== domain), entry];
      return Response.json(entry);
    }
    if (url.includes("/ytdlp/cookies/") && init?.method === "DELETE") {
      deletedDomain = decodeURIComponent(url.split("/ytdlp/cookies/")[1]);
      cookies = cookies.filter((item) => item.domain !== deletedDomain);
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  const view = await mountYTDLPPanel();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "添加" }));
  });

  // Empty list opens straight into the add form.
  const domainInput = view.getByLabelText("域名") as HTMLInputElement;
  const contentInput = view.getByLabelText("内容") as HTMLTextAreaElement;
  const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
  assert.ok(fileInput);

  const content = "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\ttest\tvalue\n";
  const cookieFile = new window.File([content], "youtube.txt", {
    type: "text/plain",
  });
  Object.defineProperty(cookieFile, "text", {
    value: async () => content,
  });
  await act(async () => {
    fireEvent.change(domainInput, { target: { value: " youtube.com " } });
    fireEvent.change(fileInput, { target: { files: [cookieFile] } });
  });
  assert.equal(contentInput.value, content);
  await act(async () => {
    fireEvent.click(within(document.body).getByRole("button", { name: "保存" }));
  });

  assert.deepEqual(savedPayload, {
    domain: "youtube.com",
    content,
  });
  assert.ok(document.body.textContent?.includes("youtube.com"));
  assert.ok(view.getByRole("button", { name: "1 个站点" }));

  // Delete confirmation dialog omits the warning icon.
  await act(async () => {
    fireEvent.click(within(document.body).getByRole("button", { name: "删除 youtube.com" }));
  });
  const confirmModal = document.querySelector(".admin-modal--confirm");
  assert.ok(confirmModal);
  assert.equal(confirmModal.querySelector(".admin-confirm__icon"), null);

  await act(async () => {
    fireEvent.click(within(confirmModal as HTMLElement).getByRole("button", { name: "删除" }));
  });
  assert.equal(deletedDomain, "youtube.com");
  assert.ok(within(view.container).getByRole("button", { name: "添加" }));
});

test("YTDLPPanel deduplicates verbose JS runtime versions and drops build triples", async (t) => {
  assert.equal(
    formatJSRuntime("deno", "deno 2.9.9 (stable, release, x86_64-unknown-linux-gnu)"),
    "deno 2.9.9",
  );
  assert.equal(formatJSRuntime("deno", "2.3.0"), "deno 2.3.0");
  assert.equal(formatJSRuntime("deno", "deno"), "deno");
  assert.equal(formatJSRuntime("node", "v22.14.0"), "node v22.14.0");
  assert.equal(formatJSRuntime("quickjs", "QuickJS version 2025-04-26"), "quickjs 2025-04-26");
  assert.equal(
    formatJSRuntime("deno", "deno 2.9.9 (stable, release, x86_64-unknown-linux-gnu)\nv8 14.5"),
    "deno 2.9.9",
  );
  assert.equal(formatJSRuntime("deno", ""), "deno");
  assert.equal(formatJSRuntime("", "2.9.9"), "—");

  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (String(input).endsWith("/ytdlp/status")) {
      return Response.json(
        ytdlpStatus({
          jsRuntime: "deno",
          jsRuntimePath: "/usr/local/bin/deno",
          jsRuntimeVersion: "deno 2.9.9 (stable, release, x86_64-unknown-linux-gnu)",
        }),
      );
    }
    throw new Error(`Unexpected fetch: ${input}`);
  });

  const view = await mountYTDLPPanel();
  const runtimeLabel = view.getByText("JS 运行时");
  const runtimeValue = runtimeLabel.parentElement?.querySelector("dd");
  assert.equal(runtimeValue?.textContent, "deno 2.9.9");
  assert.equal(runtimeValue?.getAttribute("title"), "/usr/local/bin/deno");
});
