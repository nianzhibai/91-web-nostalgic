import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { fireEvent, render } from "./helpers/dom";
import { VideoThumbnail } from "../src/components/VideoThumbnail";

test("failed thumbnails recover when the source changes and ignore old image events", () => {
  const { container, rerender } = render(createElement(VideoThumbnail, { src: "/broken.jpg" }));
  const oldImage = container.querySelector("img")!;
  fireEvent.error(oldImage);
  assert.equal(container.querySelector(".thumb-placeholder")!.getAttribute("data-state"), "failed");
  assert.equal(oldImage.getAttribute("src"), "/broken.jpg");

  rerender(createElement(VideoThumbnail, { src: "/replacement.jpg" }));
  const image = container.querySelector("img")!;
  assert.equal(image.getAttribute("src"), "/replacement.jpg");
  assert.equal(container.querySelector(".thumb-placeholder")!.getAttribute("data-state"), "loading");
  fireEvent.load(oldImage);
  assert.equal(container.querySelector(".thumb-placeholder")!.getAttribute("data-state"), "loading");
  fireEvent.load(image);
  assert.equal(container.querySelector(".thumb-placeholder")!.getAttribute("data-state"), "ready");
});

for (const { name, width, state } of [
  { name: "loaded", width: 320, state: "ready" },
  { name: "broken", width: 0, state: "failed" },
]) {
  test(`a cached ${name} thumbnail settles without a load or error event`, (t) => {
    const prototype = window.HTMLImageElement.prototype;
    t.mock.getter(prototype, "complete", () => true);
    t.mock.getter(prototype, "naturalWidth", () => width);
    const { container, rerender } = render(createElement(VideoThumbnail, { src: "/first.jpg" }));

    for (const src of ["/first.jpg", "/replacement.jpg"]) {
      rerender(createElement(VideoThumbnail, { src }));
      assert.equal(container.querySelector(".thumb-placeholder")!.getAttribute("data-state"), state);
    }
  });
}
