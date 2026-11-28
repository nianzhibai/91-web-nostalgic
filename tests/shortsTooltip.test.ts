import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { readTooltip, render, screen } from "./helpers/dom";
import { ShortsTooltip } from "../src/shorts/ShortsTooltip";

function renderHint(props: { disabled?: boolean } = {}) {
  render(createElement(ShortsTooltip, {
    label: "点赞",
    shortcut: "L",
    placement: "left",
    ...props,
    children: createElement("button", { type: "button" }, "赞"),
  }));
  return screen.getByRole("button", { name: "赞" });
}

test("player hints show the label with its shortcut on the dark player surface", async () => {
  const trigger = renderHint();
  assert.equal(await readTooltip(trigger), "点赞L");
  assert.equal(document.querySelector(".tooltip-content.shorts-tooltip"), null, "closed hints leave nothing behind");
});

test("player hints stay hidden for disabled actions", async () => {
  assert.equal(await readTooltip(renderHint({ disabled: true })), null);
});
