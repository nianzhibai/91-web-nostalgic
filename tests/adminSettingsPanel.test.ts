import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render, within } from "./helpers/dom";
import { ToastProvider } from "../src/components/ToastContext";

Object.defineProperty(globalThis, "Window", { configurable: true, value: window.Window });
window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
window.Range.prototype.getBoundingClientRect = () => new window.DOMRect();
const { SettingsPage } = await import("../src/admin/SettingsPage");

async function openSettings(path: string) {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(ToastProvider, null, createElement(SettingsPage))
      )
    );
  });
  return view;
}

test("preparing a config diff locks edits and mode switching until the preview is ready", async (t) => {
  let resolvePrepare!: (response: Response) => void;
  let configRequests = 0;
  const initialYAML = "logging:\n  max_total_size_mb: 30\n";
  t.mock.method(globalThis, "fetch", (input: string) => {
    if (!String(input).endsWith("config.yaml")) {
      return Promise.reject(new Error(`Unexpected fetch: ${input}`));
    }
    configRequests += 1;
    if (configRequests === 1) {
      return Promise.resolve(new Response(initialYAML, { headers: { ETag: '"v1"' } }));
    }
    return new Promise<Response>((resolve) => {
      resolvePrepare = resolve;
    });
  });

  const view = await openSettings("/admin/settings?section=other");
  const sizeInput = () => view.getByLabelText("日志大小上限") as HTMLInputElement;
  const saveButton = () => view.getByRole("button", { name: "预览并保存配置" }) as HTMLButtonElement;
  const sourceMode = () => view.getByRole("button", { name: "源码编辑" }) as HTMLButtonElement;

  await act(async () => {
    fireEvent.change(sizeInput(), { target: { value: "128" } });
    fireEvent.blur(sizeInput());
  });

  await act(async () => {
    fireEvent.click(saveButton());
  });
  assert.equal(configRequests, 2);
  assert.equal(sizeInput().disabled, true);
  assert.equal(saveButton().disabled, true);
  assert.equal(sourceMode().disabled, true);

  await act(async () => {
    resolvePrepare(new Response(initialYAML, { headers: { ETag: '"v1"' } }));
  });
  assert.ok(view.baseElement.textContent?.includes("max_total_size_mb: 128"));
});

test("yt-dlp settings convert decimal limits and block fractional playlist sizes until reset", async (t) => {
  const initialYAML =
    "telegram:\n  enabled: true\nytdlp:\n  enabled: true\n  max_file_size_bytes: 4294967296\n  max_duration: 14400\n  max_playlist_items: 10\n";
  let configRequests = 0;

  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (String(input).endsWith("config.yaml")) {
      configRequests += 1;
      return new Response(initialYAML, { headers: { ETag: '"v1"' } });
    }
    throw new Error(`Unexpected fetch: ${input}`);
  });

  const view = await openSettings("/admin/settings?section=telegram");
  const ytdlpSection = view.container.querySelector('[aria-labelledby="tg-ytdlp-title"]') as HTMLElement;
  assert.ok(ytdlpSection);
  const fileSizeInput = within(ytdlpSection).getByLabelText("文件上限（GiB）") as HTMLInputElement;
  const durationInput = within(ytdlpSection).getByLabelText("时长上限（分钟）") as HTMLInputElement;
  const playlistInput = within(ytdlpSection).getByLabelText("合集展开上限") as HTMLInputElement;
  const saveButton = () => view.getByRole("button", { name: "预览并保存配置" });
  const resetButton = () => view.getByRole("button", { name: "还原更改" });

  // Typing a decimal intermediate ("1.") stays editable and commits 1.5 cleanly.
  await act(async () => {
    fireEvent.focus(fileSizeInput);
    fireEvent.change(fileSizeInput, { target: { value: "1." } });
  });
  assert.equal(fileSizeInput.value, "1.");

  await act(async () => {
    fireEvent.change(fileSizeInput, { target: { value: "1.5" } });
    fireEvent.blur(fileSizeInput);
    fireEvent.focus(durationInput);
    fireEvent.change(durationInput, { target: { value: "1.5" } });
    fireEvent.blur(durationInput);
  });
  assert.equal(fileSizeInput.value, "1.5");
  assert.equal(durationInput.value, "1.5");

  // Previewing the diff confirms rounded bytes and seconds are written to YAML.
  await act(async () => {
    fireEvent.click(saveButton());
  });
  assert.ok(document.body.textContent?.includes(`max_file_size_bytes: ${Math.round(1.5 * 1024 ** 3)}`));
  assert.ok(document.body.textContent?.includes("max_duration: 90"));
  await act(async () => {
    fireEvent.click(within(document.body).getByRole("button", { name: "返回修改" }));
  });

  const requestsBeforeInvalid = configRequests;
  await act(async () => {
    fireEvent.focus(playlistInput);
    fireEvent.change(playlistInput, { target: { value: "1.5" } });
    fireEvent.keyDown(playlistInput, { key: "Enter" });
    fireEvent.submit(view.container.querySelector("#config-visual-form")!);
  });
  assert.equal(saveButton().hasAttribute("disabled"), true);
  assert.equal(configRequests, requestsBeforeInvalid);

  // Reset restores all values and clears the validation error.
  await act(async () => {
    fireEvent.click(resetButton());
  });
  const resetFileSizeInput = within(ytdlpSection).getByLabelText("文件上限（GiB）") as HTMLInputElement;
  const resetPlaylistInput = within(ytdlpSection).getByLabelText("合集展开上限") as HTMLInputElement;
  assert.equal(resetFileSizeInput.value, "4");
  assert.equal(resetPlaylistInput.value, "10");
});

test("frontend switching is independent of unsaved configuration changes", async t => {
  const writes: { path: string; body: unknown }[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    if (input.endsWith("config.yaml")) return new Response('nightly:\n  start_time: "01:00"\n', { headers: { ETag: '"v1"' } });
    if (init?.method === "POST") writes.push({ path: input, body: init.body });
    if (input.endsWith("/updates")) return Response.json({ updates: [] });
    return Response.json({ frontends: [
      { id: "", name: "web", version: "1.0.0", builtin: true, active: true },
      { id: "other@1.0.0", name: "other", version: "1.0.0", builtin: true, active: false },
    ] });
  });
  const view = await openSettings("/admin/settings");
  fireEvent.change(view.getByLabelText("启动时间"), { target: { value: "02:30" } });
  await act(async () => { fireEvent.click(view.getByRole("tab", { name: "前端配置" })); });
  await act(async () => { fireEvent.click(view.getByRole("button", { name: "使用 other" })); });
  assert.deepEqual(writes, [{ path: "/admin/api/frontend/activate", body: '{"id":"other@1.0.0"}' }]);
});
