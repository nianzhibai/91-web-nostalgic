import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import type { Frontend } from "@91/client";
import { act, fireEvent, render, within } from "./helpers/dom";
import { FrontendSettingsSection } from "../src/admin/settings/FrontendSettingsSection";

const frontends: Frontend[] = [
  { id: "", name: "91-web-nostalgic", version: "1.0.0", repository: "https://github.com/nianzhibai/91-web-nostalgic", builtin: true, active: true },
  { id: "91-web@1.0.0", name: "91-web", version: "1.0.0", repository: "https://github.com/nianzhibai/91-web", builtin: true, active: false },
  { id: "community@0.3.0", name: "community", version: "0.3.0", repository: "https://github.com/community/web", builtin: false, active: false },
  { id: "local@0.1.0", name: "local", version: "0.1.0", builtin: false, active: false },
];

type Call = { method: string; path: string; body?: unknown };

// Answers the frontend API; `write` decides the result of every POST.
function mockAPI(t: test.TestContext, options: { list?: Frontend[]; updates?: { name: string; version: string }[]; write?: (call: Call) => Response | Promise<Response> } = {}) {
  const calls: Call[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    const call = { method: init?.method || "GET", path: input, body: init?.body };
    calls.push(call);
    if (call.method === "POST") return options.write ? options.write(call) : Response.json({ frontends: options.list ?? frontends });
    if (input.endsWith("/updates")) return Response.json({ updates: options.updates ?? [] });
    return Response.json({ frontends: options.list ?? frontends });
  });
  return calls;
}

async function renderSection() {
  let view!: ReturnType<typeof render>;
  await act(async () => { view = render(createElement(FrontendSettingsSection)); });
  return view;
}

const writes = (calls: Call[]) => calls.filter(call => call.method === "POST").map(call => [call.path, call.body]);

test("switching to a third-party frontend is confirmed and failures keep the current one", async t => {
  const calls = mockAPI(t, { write: () => Response.json({ error: "frontend requires API >= 2.0.0" }, { status: 400 }) });
  const view = await renderSection();
  await act(async () => { fireEvent.click(view.getByRole("button", { name: "使用 community" })); });
  const dialog = view.getByRole("dialog");
  await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "取消" })); });
  assert.deepEqual(writes(calls), []);

  await act(async () => { fireEvent.click(view.getByRole("button", { name: "使用 community" })); });
  await act(async () => { fireEvent.click(within(view.getByRole("dialog")).getByRole("button", { name: "切换" })); });
  assert.deepEqual(writes(calls), [["/admin/api/frontend/activate", '{"id":"community@0.3.0"}']]);
  // The failure stays in the open dialog so the switch can be retried in place.
  const failed = view.getByRole("dialog");
  assert.match(within(failed).getByRole("alert").textContent || "", /frontend requires API/);
  await act(async () => { fireEvent.click(within(failed).getByRole("button", { name: "取消" })); });
  assert.equal(view.queryByRole("dialog"), null);
  assert.equal(view.queryByRole("alert"), null);
  assert.equal(view.getByRole("button", { name: "使用 community" }).hasAttribute("disabled"), false);
});

test("a GitHub repository is installed once after confirmation", async t => {
  let complete!: (response: Response) => void;
  const calls = mockAPI(t, { write: () => new Promise<Response>(resolve => { complete = resolve; }) });
  const view = await renderSection();
  const input = view.getByLabelText("添加前端") as HTMLInputElement;
  const install = view.getByRole("button", { name: "安装" });
  assert.equal(install.hasAttribute("disabled"), true);
  fireEvent.change(input, { target: { value: "owner/web" } });
  assert.equal(input.getAttribute("aria-invalid"), "true");
  assert.equal(install.hasAttribute("disabled"), true);

  fireEvent.change(input, { target: { value: "https://github.com/owner/web" } });
  // Enter adds the repository instead of submitting the surrounding settings form.
  const submitted = !fireEvent.keyDown(input, { key: "Enter" });
  assert.equal(submitted, true);
  const dialog = view.getByRole("dialog");
  await act(async () => {
    const confirm = within(dialog).getByRole("button", { name: "安装并切换" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
  });
  assert.deepEqual(writes(calls), [["/admin/api/frontend/install", '{"repository":"https://github.com/owner/web"}']]);
  await act(async () => { complete(Response.json({ error: "release must contain frontend.tar.gz" }, { status: 400 })); });
  assert.match(view.getByRole("alert").textContent || "", /frontend\.tar\.gz/);
  assert.equal(input.value, "https://github.com/owner/web");
});

test("a repository that is already installed is switched to without downloading", async t => {
  const calls = mockAPI(t);
  const view = await renderSection();
  const input = view.getByLabelText("添加前端");
  fireEvent.change(input, { target: { value: "https://github.com/nianzhibai/91-web.git" } });
  await act(async () => { fireEvent.click(view.getByRole("button", { name: "安装" })); });
  assert.deepEqual(writes(calls), [["/admin/api/frontend/activate", '{"id":"91-web@1.0.0"}']]);
});
