import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, fireEvent, render } from "./helpers/dom";
import { GPUAccelerationSettings } from "../src/admin/settings/GPUAccelerationSettings";

test("GPU switch verifies hardware before editing the draft and ignores an older status response", async (t) => {
  let renderer: ReturnType<typeof render> | undefined;
  t.after(async () => { await act(async () => renderer?.unmount()); });
  const requests: { url: string; resolve: (response: Response) => void }[] = [];
  t.mock.method(globalThis, "fetch", (input: RequestInfo | URL) => new Promise<Response>((resolve) => {
    requests.push({ url: String(input), resolve });
  }));
  const changes: boolean[] = [];
  const props = {
    enabled: false, disabled: false,
    onChange: (enabled: boolean) => changes.push(enabled),
  };
  await act(async () => { renderer = render(createElement(GPUAccelerationSettings, props)); });
  const toggle = () => renderer!.container.querySelector<HTMLButtonElement>("#generation-gpu-toggle")!;
  const detail = () => renderer!.container.querySelector<HTMLElement>("#generation-gpu-detail")!;
  assert.equal(toggle().getAttribute("aria-checked"), "false");
  await act(async () => fireEvent.click(toggle()));
  assert.equal(requests[1].url, "/admin/api/generation/gpu/probe");
  assert.equal(toggle().disabled, true);
  assert.deepEqual(changes, []);
  await act(async () => requests[1].resolve(Response.json({
    enabled: false, checked: true, available: false, reason: "缺少 GPU 设备", fallbackCount: 0,
  })));
  assert.deepEqual(changes, []);
  assert.equal(toggle().disabled, false);
  await act(async () => fireEvent.click(toggle()));
  await act(async () => requests[2].resolve(Response.json({
    enabled: false, checked: true, available: true, backend: "cuda", device: "0",
    name: "NVIDIA GeForce RTX 4060 Laptop GPU", fallbackCount: 0,
  })));
  assert.deepEqual(changes, [true]);
  await act(async () => renderer!.rerender(createElement(GPUAccelerationSettings, {
    ...props, enabled: true,
  })));
  const device = detail().textContent;
  assert.ok(device);
  await act(async () => requests[0].resolve(Response.json({
    enabled: false, checked: true, available: false, reason: "过期的 GPU 检测错误", fallbackCount: 0,
  })));
  assert.equal(detail().textContent, device);
  assert.deepEqual(changes, [true]);
});
