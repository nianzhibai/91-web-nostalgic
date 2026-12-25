import { after } from "node:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});

for (const name of [
  "window", "document", "navigator", "localStorage", "Node", "HTMLElement", "HTMLButtonElement",
  "HTMLInputElement", "HTMLVideoElement", "Event", "EventTarget", "MouseEvent",
  "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver", "DOMException",
] as const) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: dom.window[name],
    writable: true,
  });
}

// Base UI primitives (the shared Select and Tooltip) check element and fragment classes,
// read computed styles, and measure and scroll their popups. Expose what jsdom
// implements and stub the layout APIs it does not.
for (const name of Object.getOwnPropertyNames(dom.window)) {
  if (/^(?:HTML\w*Element|Element|DocumentFragment|Text|ShadowRoot)$/.test(name) && !(name in globalThis)) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: dom.window[name as keyof typeof dom.window],
      writable: true,
    });
  }
}
for (const name of ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
  if (!(name in globalThis)) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: dom.window[name].bind(dom.window),
      writable: true,
    });
  }
}
// jsdom has no layout engine. Modals restore the page position on close.
dom.window.scrollTo = () => {};
const elementPrototype = dom.window.HTMLElement.prototype;
elementPrototype.scrollIntoView ??= () => {};
elementPrototype.hasPointerCapture ??= () => false;
elementPrototype.releasePointerCapture ??= () => {};
dom.window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
if (!("ResizeObserver" in globalThis)) {
  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    value: dom.window.ResizeObserver,
    writable: true,
  });
}

Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
  writable: true,
});
Object.defineProperties(dom.window.document, {
  hidden: { configurable: true, value: false, writable: true },
  visibilityState: { configurable: true, value: "visible", writable: true },
});
dom.window.matchMedia = (query: string) => Object.assign(new dom.window.EventTarget(), {
  matches: false,
  media: query,
  onchange: null,
  addListener() {},
  removeListener() {},
});

after(() => dom.window.close());
