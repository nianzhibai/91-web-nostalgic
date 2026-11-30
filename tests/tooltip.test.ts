import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { act, fireEvent, readTooltip, render, screen } from "./helpers/dom";
import { Tooltip, TooltipProvider } from "../src/components/Tooltip";

/** The events a real mouse sends when it moves onto, or off, an element. */
function hover(element: Element) {
  fireEvent.pointerEnter(element, { pointerType: "mouse" });
  fireEvent.mouseEnter(element);
  fireEvent.pointerMove(element, { pointerType: "mouse" });
  fireEvent.mouseMove(element);
}

function unhover(element: Element) {
  fireEvent.pointerLeave(element, { pointerType: "mouse" });
  fireEvent.mouseLeave(element);
}

function renderTrigger(props: Partial<Parameters<typeof Tooltip>[0]>, child = createElement("button", { type: "button" }, "目标")) {
  return render(createElement(Tooltip, { label: "提示", ...props, children: child }));
}

test("tooltip describes its trigger while open, with or without a shared provider", async () => {
  const view = renderTrigger({ label: "返回主站" });
  const trigger = screen.getByRole("button", { name: "目标" });
  assert.equal(trigger.getAttribute("title"), null);
  await act(async () => trigger.focus());
  assert.equal(screen.getByRole("tooltip").textContent, "返回主站");
  assert.equal(trigger.getAttribute("aria-describedby"), screen.getByRole("tooltip").id);
  view.unmount();

  render(createElement(TooltipProvider, null,
    createElement(Tooltip, { label: "主题外观", children: createElement("button", { type: "button" }, "主题") })));
  assert.equal(await readTooltip(screen.getByRole("button", { name: "主题" })), "主题外观");
});

test("tooltip preserves and merges a trigger's own aria-describedby", async () => {
  const view = renderTrigger(
    { label: "帮助说明", delayDuration: 0 },
    createElement("button", { type: "button", "aria-describedby": "field-help" }, "目标"),
  );
  const trigger = screen.getByRole("button", { name: "目标" });
  assert.equal(trigger.getAttribute("aria-describedby"), "field-help");

  await act(async () => { hover(trigger); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const tooltipId = screen.getByRole("tooltip").id;
  assert.equal(trigger.getAttribute("aria-describedby"), `field-help ${tooltipId}`);

  await act(async () => { unhover(trigger); });
  assert.equal(trigger.getAttribute("aria-describedby"), "field-help");

  // Explicit `aria-describedby={undefined}` on the child must not drop the tooltip ID.
  await act(async () => view.rerender(createElement(Tooltip, {
    label: "帮助说明",
    delayDuration: 0,
    children: createElement("button", { type: "button", "aria-describedby": undefined }, "目标"),
  })));
  await act(async () => { hover(trigger); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(trigger.getAttribute("aria-describedby"), screen.getByRole("tooltip").id);
});

test("an empty label never opens and keeps the trigger mounted when it appears", async () => {
  const view = renderTrigger({ label: undefined });
  const trigger = screen.getByRole("button", { name: "目标" });
  assert.equal(await readTooltip(trigger), null);

  await act(async () => view.rerender(createElement(Tooltip, {
    label: "已出现",
    children: createElement("button", { type: "button" }, "目标"),
  })));
  assert.equal(screen.getByRole("button", { name: "目标" }), trigger);
  assert.equal(await readTooltip(trigger), "已出现");
});

test("clearing a label while open does not reopen when the label returns", async () => {
  const view = renderTrigger({ label: "分享", delayDuration: 0 });
  const trigger = screen.getByRole("button", { name: "目标" });
  await act(async () => { hover(trigger); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(screen.getByRole("tooltip").textContent, "分享");

  await act(async () => view.rerender(createElement(Tooltip, {
    label: undefined,
    delayDuration: 0,
    children: createElement("button", { type: "button", disabled: true }, "目标"),
  })));
  assert.equal(screen.queryByRole("tooltip"), null);

  await act(async () => view.rerender(createElement(Tooltip, {
    label: "分享",
    delayDuration: 0,
    children: createElement("button", { type: "button" }, "目标"),
  })));
  assert.equal(screen.queryByRole("tooltip"), null);
});

test("overflow-only tooltips require genuine clipping and do not prime provider skip-delay", async () => {
  render(createElement(TooltipProvider, null,
    createElement(Tooltip, {
      label: "很长的文件名.mp4",
      overflowOnly: true,
      children: createElement("button", { type: "button" }, createElement("span", null, "很长的文件名.mp4")),
    }),
    createElement(Tooltip, {
      label: "相邻操作",
      children: createElement("button", { type: "button" }, "操作"),
    }),
  ));
  const trigger = screen.getByRole("button", { name: "很长的文件名.mp4" });
  const text = trigger.querySelector("span")!;
  const neighbour = screen.getByRole("button", { name: "操作" });

  // Subpixel 1px rounding must not count as clipped.
  Object.defineProperty(text, "scrollWidth", { configurable: true, value: 161 });
  Object.defineProperty(text, "clientWidth", { configurable: true, value: 160 });
  assert.equal(await readTooltip(trigger), null);

  // Elements with overflow: visible are not visually clipped.
  text.style.overflow = "visible";
  Object.defineProperty(text, "scrollWidth", { configurable: true, value: 240 });
  assert.equal(await readTooltip(trigger), null);

  // Hovering an unclipped overflow-only trigger must not prime skip-delay for neighbours.
  await act(async () => { hover(trigger); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
  assert.equal(screen.queryByRole("tooltip"), null);
  await act(async () => { unhover(trigger); });
  await act(async () => { hover(neighbour); });
  assert.equal(screen.queryByRole("tooltip"), null);
  await act(async () => { unhover(neighbour); });

  // Genuine hidden overflow opens the tooltip.
  text.style.overflow = "hidden";
  assert.equal(await readTooltip(trigger), "很长的文件名.mp4");
});

type Rect = { left: number; top: number; width: number; height: number };

function placeAt(element: Element, { left, top, width, height }: Rect) {
  element.getBoundingClientRect = () => ({
    left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {},
  });
}

/**
 * jsdom has no layout: give the viewport a size so collision handling has
 * room, and give tooltip surfaces a size so they can be centred.
 */
async function withLayout(hint: { width: number; height: number }, run: () => Promise<void>) {
  const root = document.documentElement;
  Object.defineProperty(root, "clientWidth", { configurable: true, value: 1280 });
  Object.defineProperty(root, "clientHeight", { configurable: true, value: 800 });
  const sizeOf = (axis: "width" | "height") => function (this: HTMLElement) {
    return this.classList.contains("tooltip-positioner") ? hint[axis] : 0;
  };
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: sizeOf("width") });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: sizeOf("height") });
  try {
    await run();
  } finally {
    delete (root as unknown as Record<string, unknown>).clientWidth;
    delete (root as unknown as Record<string, unknown>).clientHeight;
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetWidth;
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetHeight;
  }
}

async function openAndReadPosition(trigger: HTMLElement) {
  // Earlier mouse input leaves jsdom treating focus as pointer focus; open as keyboard focus would.
  const ownMatches = Object.getOwnPropertyDescriptor(trigger, "matches");
  const originalMatches = trigger.matches.bind(trigger);
  Object.defineProperty(trigger, "matches", {
    configurable: true,
    value: (selector: string) => selector === ":focus-visible" || originalMatches(selector),
  });
  try {
    await act(async () => { trigger.focus(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    return document.querySelector<HTMLElement>(".tooltip-positioner")!.style.transform;
  } finally {
    if (ownMatches) {
      Object.defineProperty(trigger, "matches", ownMatches);
    } else {
      delete (trigger as { matches?: Element["matches"] }).matches;
    }
  }
}

test("anchored tooltips centre on an element inside the trigger", async () => {
  renderTrigger(
    { label: "点赞", side: "left", anchor: "svg" },
    createElement("button", { type: "button" },
      createElement("svg", { "data-testid": "icon" }),
      createElement("span", null, "12")),
  );
  const button = screen.getByRole("button");
  placeAt(button, { left: 1180, top: 300, width: 58, height: 80 });
  placeAt(screen.getByTestId("icon"), { left: 1194, top: 306, width: 30, height: 30 });

  await withLayout({ width: 60, height: 36 }, async () => {
    // Icon centre is y=321; a 36px hint centred there starts at 303.
    assert.match(await openAndReadPosition(button), /^translate\([^,]+, 303px\)/);
  });
});

test("non-keyboard focus does not open a tooltip", async (t) => {
  renderTrigger({ label: "打开后台菜单" });
  const trigger = screen.getByRole("button", { name: "目标" });
  const originalMatches = trigger.matches.bind(trigger);
  let keyboardFocus = false;
  t.mock.method(trigger, "matches", (selector: string) =>
    selector === ":focus-visible" ? keyboardFocus : originalMatches(selector),
  );

  await act(async () => trigger.focus());
  assert.equal(screen.queryByRole("tooltip"), null);

  await act(async () => trigger.blur());
  keyboardFocus = true;
  await act(async () => trigger.focus());
  assert.equal(screen.getByRole("tooltip").textContent, "打开后台菜单");
});

test("touch-only devices suppress tooltips for both focus and pointer input", async (t) => {
  t.mock.method(window, "matchMedia", (query: string) => Object.assign(new EventTarget(), {
    matches: query === "(hover: none) and (pointer: coarse)",
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
  }));

  renderTrigger({ label: "打开后台菜单", delayDuration: 0 });
  const trigger = screen.getByRole("button", { name: "目标" });

  await act(async () => trigger.focus());
  assert.equal(screen.queryByRole("tooltip"), null);

  await act(async () => trigger.blur());
  await act(async () => { hover(trigger); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  assert.equal(screen.queryByRole("tooltip"), null);
});
