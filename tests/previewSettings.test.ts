import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { previewController } from "../src/lib/previewController";
import { applyPreviewEnabled, syncPreviewSettings, watchPreviewSettings } from "../src/lib/previewSettings";
import { updateConfigYAML } from "../src/admin/api";

function mockPreviewPage(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  const windowTarget = Object.assign(new EventTarget(), {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  });
  const documentTarget = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of [["window", windowTarget], ["document", documentTarget]] as const) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  let stop = () => {};
  t.after(() => {
    stop();
    for (const [name, original] of originals) {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  return {
    start() {
      stop = watchPreviewSettings();
      return stop;
    },
    focus: () => windowTarget.dispatchEvent(new Event("focus")),
    visibility(state: "visible" | "hidden") {
      documentTarget.visibilityState = state;
      documentTarget.dispatchEvent(new Event("visibilitychange"));
    },
    async advance(ms = 0) {
      t.mock.timers.tick(ms);
      await new Promise<void>(resolve => setImmediate(resolve));
    },
  };
}

test("a delayed settings response cannot undo a freshly saved global switch", async (t) => {
  let respond!: (response: Response) => void;
  t.mock.method(globalThis, "fetch", () => new Promise<Response>(resolve => { respond = resolve; }));
  const pending = syncPreviewSettings();
  applyPreviewEnabled(false);
  respond(Response.json({ previewEnabled: true }));
  await pending;
  assert.equal(previewController.isEnabled(), false);
});

test("failed or malformed settings responses do not enable previews", async (t) => {
  for (const response of [
    new Response(null, { status: 503 }),
    Response.json({}),
    Response.json({ previewEnabled: "true" }),
    new Response("invalid-json"),
  ]) {
    const mock = t.mock.method(globalThis, "fetch", async () => response);
    applyPreviewEnabled(true);
    await syncPreviewSettings();
    assert.equal(previewController.isEnabled(), false);
    assert.equal(previewController.getPolicy(), null);
    mock.mock.restore();
  }
});

test("saving config immediately updates the shared frontend policy", async (t) => {
  const result = { settings: { previewEnabled: false, telegramEnabled: false }, restartRequired: false };
  t.mock.method(globalThis, "fetch", async () => Response.json(result));
  applyPreviewEnabled(true);
  assert.deepEqual(await updateConfigYAML("preview: {enabled: false}", "version"), result);
  assert.equal(previewController.isEnabled(), false);
});

test("lifecycle replay and simultaneous refresh events send only one request", async (t) => {
  const page = mockPreviewPage(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ previewEnabled: true }));
  const stop = page.start();
  stop();
  page.start();
  page.focus();
  page.visibility("visible");
  await page.advance();
  assert.equal(fetch.mock.callCount(), 1);

  page.focus();
  page.visibility("visible");
  await page.advance();
  await page.advance(1_000);
  page.focus();
  await page.advance();
  assert.equal(fetch.mock.callCount(), 1);

  await page.advance(14_000);
  page.focus();
  page.visibility("visible");
  await page.advance();
  assert.equal(fetch.mock.callCount(), 2);
});

test("hidden pages pause polling and resume with one fresh request", async (t) => {
  const page = mockPreviewPage(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ previewEnabled: true }));
  page.visibility("hidden");
  page.start();
  page.focus();
  await page.advance(60_000);
  assert.equal(fetch.mock.callCount(), 0);

  page.visibility("visible");
  page.focus();
  await page.advance();
  assert.equal(fetch.mock.callCount(), 1);
  page.visibility("hidden");
  await page.advance(60_000);
  assert.equal(fetch.mock.callCount(), 1);
  page.visibility("visible");
  page.focus();
  await page.advance();
  assert.equal(fetch.mock.callCount(), 2);
});

test("stopping aborts the active request and ignores its late response", async (t) => {
  const page = mockPreviewPage(t);
  let signal!: AbortSignal;
  let respond!: (response: Response) => void;
  const fetch = t.mock.method(globalThis, "fetch", (_url: string, init: RequestInit) => {
    signal = init.signal!;
    return new Promise<Response>(resolve => { respond = resolve; });
  });
  applyPreviewEnabled(false);
  const stop = page.start();
  await page.advance();
  stop();
  assert.equal(signal.aborted, true);
  respond(Response.json({ previewEnabled: true }));
  await page.advance();
  assert.equal(previewController.isEnabled(), false);
  page.focus();
  page.visibility("visible");
  await page.advance(60_000);
  assert.equal(fetch.mock.callCount(), 1);
});

test("a timed-out request disables previews and polling retries", async (t) => {
  const page = mockPreviewPage(t);
  const fetch = t.mock.method(globalThis, "fetch", (_url: string, init: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
    })
  );
  applyPreviewEnabled(true);
  page.start();
  await page.advance();
  await page.advance(10_000);
  assert.equal(previewController.isEnabled(), false);
  fetch.mock.mockImplementation(async () => Response.json({ previewEnabled: true }));
  await page.advance(15_000);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(previewController.isEnabled(), true);
});
