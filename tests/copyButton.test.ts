import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, fireEvent, render } from "./helpers/dom";
import { CopyButton } from "../src/components/CopyButton";

type Deferred = {
  resolve: () => void;
  reject: (cause: Error) => void;
};

function installClipboard(t: test.TestContext, writeText: (text: string) => Promise<void>) {
  const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  t.after(() => {
    if (originalDescriptor) {
      Object.defineProperty(navigator, "clipboard", originalDescriptor);
    } else {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });
}

function mockTimers(t: test.TestContext) {
  let nextId = 1;
  const timers = new Map<number, { fn: () => void; delay: number }>();
  t.mock.method(window, "setTimeout", ((fn: () => void, delay = 0) => {
    const id = nextId++;
    timers.set(id, { fn, delay });
    return id;
  }) as typeof window.setTimeout);
  t.mock.method(window, "clearTimeout", ((id: number) => {
    timers.delete(id);
  }) as typeof window.clearTimeout);
  return {
    timers,
    flush() {
      const pending = [...timers.entries()];
      timers.clear();
      for (const [, entry] of pending) entry.fn();
    },
  };
}

test("CopyButton confirms success on the button, announces politely, and resets", async (t) => {
  const copiedTexts: string[] = [];
  installClipboard(t, async (text) => {
    copiedTexts.push(text);
  });
  const clock = mockTimers(t);

  let built = 0;
  let view!: ReturnType<typeof render>;
  t.after(async () => { await act(async () => view?.unmount()); });

  await act(async () => {
    view = render(
      createElement(CopyButton, {
        label: "复制文本",
        copiedLabel: "已复制文本",
        text: () => {
          built += 1;
          return `payload-${built}`;
        },
      })
    );
  });

  assert.equal(built, 0, "lazy text builder should not run before click");
  const button = () => view.getByRole("button");
  const status = () => view.container.querySelector<HTMLElement>('.sr-only[role="status"]')!;
  assert.equal(button().textContent, "复制文本");
  assert.equal(status().textContent, "");

  await act(async () => {
    fireEvent.click(button());
  });

  assert.deepEqual(copiedTexts, ["payload-1"]);
  assert.equal(button().textContent, "已复制文本");
  assert.equal(status().textContent, "已复制文本");
  assert.equal(clock.timers.size, 1);

  await act(async () => {
    clock.flush();
  });

  assert.equal(button().textContent, "复制文本");
  assert.equal(status().textContent, "");
});

test("CopyButton reports failure inline and recovers after timeout", async (t) => {
  installClipboard(t, async () => {
    throw new Error("denied");
  });
  const originalExecCommand = document.execCommand;
  document.execCommand = () => false;
  t.after(() => {
    document.execCommand = originalExecCommand;
  });
  const clock = mockTimers(t);

  let view!: ReturnType<typeof render>;
  t.after(async () => { await act(async () => view?.unmount()); });

  await act(async () => {
    view = render(createElement(CopyButton, { label: "复制", text: "secret" }));
  });

  await act(async () => {
    fireEvent.click(view.getByRole("button"));
  });

  assert.equal(view.getByRole("button").textContent, "复制失败");
  const status = () => view.container.querySelector<HTMLElement>('.sr-only[role="status"]')!;
  assert.equal(status().textContent, "复制失败，请手动复制");

  await act(async () => {
    clock.flush();
  });

  assert.equal(view.getByRole("button").textContent, "复制");
  assert.equal(status().textContent, "");
});

test("CopyButton ignores stale clicks and copy writes settling after unmount", async (t) => {
  const pending: Deferred[] = [];
  installClipboard(t, () => new Promise<void>((resolve, reject) => {
    pending.push({ resolve, reject });
  }));
  const originalExecCommand = document.execCommand;
  document.execCommand = () => false;
  t.after(() => {
    document.execCommand = originalExecCommand;
  });
  mockTimers(t);

  let view!: ReturnType<typeof render>;
  t.after(async () => { await act(async () => view?.unmount()); });

  await act(async () => {
    view = render(createElement(CopyButton, { label: "复制", text: "token" }));
  });

  await act(async () => {
    fireEvent.click(view.getByRole("button"));
    fireEvent.click(view.getByRole("button"));
  });
  assert.equal(pending.length, 2);

  // Second click succeeds before the first click fails; the stale failure must be ignored.
  await act(async () => {
    pending[1].resolve();
  });
  assert.equal(view.getByRole("button").textContent, "已复制");

  await act(async () => {
    pending[0].reject(new Error("stale failure"));
  });
  assert.equal(view.getByRole("button").textContent, "已复制");

  // A third click settles after unmount without throwing or mutating state.
  await act(async () => {
    fireEvent.click(view.getByRole("button"));
  });
  await act(async () => {
    view.unmount();
  });
  await act(async () => {
    pending[2].resolve();
  });
});
