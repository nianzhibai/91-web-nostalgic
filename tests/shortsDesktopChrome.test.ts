import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import { render } from "./helpers/dom";
import { ShortsDesktopSidebar } from "../src/shorts/ShortsDesktopChrome";
import type { ShortsFeedMode } from "../src/shorts/shortsFeed";

test("ShortsDesktopSidebar renders 喜欢/最新/随机/推荐 on mobile, reverses on desktop, and tolerates legacy hot mode", () => {
  const renderSidebar = (isDesktop: boolean, mode: ShortsFeedMode) =>
    render(
      createElement(
        MemoryRouter,
        null,
        createElement(ShortsDesktopSidebar, {
          isAdmin: false,
          mode,
          isDesktop,
          onModeChange: () => undefined,
          onHomeClick: () => undefined,
          onRouteClick: () => undefined,
        })
      )
    );

  const mobileView = renderSidebar(false, "recommend");
  const mobileTabs = [
    ...mobileView.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  ];
  assert.deepEqual(
    mobileTabs.map((btn) => btn.textContent),
    ["喜欢", "最新", "随机", "推荐"]
  );
  assert.equal(mobileTabs[3].getAttribute("aria-selected"), "true");
  assert.equal(mobileTabs[3].tabIndex, 0);
  mobileView.unmount();

  const desktopView = renderSidebar(true, "recommend");
  const desktopTabs = [
    ...desktopView.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  ];
  assert.deepEqual(
    desktopTabs.map((btn) => btn.textContent),
    ["推荐", "随机", "最新", "喜欢"]
  );
  assert.equal(desktopTabs[0].getAttribute("aria-selected"), "true");
  desktopView.unmount();

  const legacyHotView = renderSidebar(false, "hot");
  const legacyTabs = [
    ...legacyHotView.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  ];
  assert.equal(
    legacyTabs.every((btn) => btn.getAttribute("aria-selected") === "false"),
    true
  );
  assert.equal(legacyTabs[0].tabIndex, 0);
  legacyHotView.unmount();
});
