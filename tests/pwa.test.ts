import "./helpers/dom";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  consumeStandaloneResumeTarget,
  getPwaInstallSnapshot,
  initializePwaEnvironment,
  isIOSSafariBrowser,
  rememberStandaloneRoute,
  resetPwaStateForTests,
  subscribePwaInstallState,
  triggerPwaInstallPrompt,
  type BeforeInstallPromptEvent,
} from "../src/lib/pwa";
import { bindVideoMediaSession } from "../src/lib/mediaSession";
import { bindPlaybackWakeLock } from "../src/lib/wakeLock";

const manifest = JSON.parse(
  readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8")
) as {
  id: string;
  display: string;
  display_override?: string[];
  orientation?: string;
  background_color: string;
  theme_color: string;
  icons: Array<{ src: string; sizes: string; purpose: string }>;
  shortcuts?: Array<{ name: string; url: string; icons?: Array<{ src: string }> }>;
};
const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const tokensCss = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
const navigationCss = readFileSync(new URL("../src/styles/navigation.css", import.meta.url), "utf8");
const baseCss = readFileSync(new URL("../src/styles/base.css", import.meta.url), "utf8");

test("manifest declares stable id, theme colors, shortcuts and existing relative icons", () => {
  assert.equal(manifest.id, "/");
  assert.equal(manifest.display, "standalone");
  assert.deepEqual(manifest.display_override, ["standalone", "minimal-ui"]);
  assert.equal(manifest.orientation, "any");
  assert.equal(manifest.background_color, "#0b0c10");
  assert.equal(manifest.theme_color, "#0b0c10");

  for (const icon of manifest.icons) {
    assert.ok(!icon.src.startsWith("/"), `icon ${icon.src} should stay relative`);
    assert.ok(
      existsSync(new URL(`../public/${icon.src}`, import.meta.url)),
      `icon asset public/${icon.src} must exist`
    );
  }

  assert.ok(manifest.shortcuts && manifest.shortcuts.length >= 3);
  assert.deepEqual(
    manifest.shortcuts.map((s) => s.url),
    ["/shorts", "/list", "/admin/drives"]
  );
  for (const shortcut of manifest.shortcuts) {
    for (const icon of shortcut.icons ?? []) {
      assert.ok(!icon.src.startsWith("/"));
      assert.ok(existsSync(new URL(`../public/${icon.src}`, import.meta.url)));
    }
  }
});

test("theme tokens and standalone stylesheets handle color-scheme and light status bar contrast", () => {
  assert.match(indexHtml, /data-display-mode/);
  assert.match(tokensCss, /:root,\s*:root\[data-theme="dark"\]\s*\{\s*color-scheme:\s*dark;/);
  assert.match(tokensCss, /:root\[data-theme="light"\]\s*\{\s*color-scheme:\s*light;/);
  assert.match(
    navigationCss,
    /html\[data-theme="light"\]\[data-display-mode="standalone"\]\s*\.main-nav::before/
  );
  assert.match(baseCss, /html\[data-display-mode="standalone"\]/);
});

test("initializePwaEnvironment tracks display-mode, beforeinstallprompt and appinstalled", async (t) => {
  resetPwaStateForTests();
  t.after(resetPwaStateForTests);

  const cleanup = initializePwaEnvironment(window, document);
  t.after(cleanup);

  assert.equal(document.documentElement.getAttribute("data-display-mode"), "browser");
  assert.equal(getPwaInstallSnapshot().action, "none");

  let notifications = 0;
  const unsub = subscribePwaInstallState(() => {
    notifications += 1;
  });
  t.after(unsub);

  let prompted = false;
  const event = new Event("beforeinstallprompt", { cancelable: true }) as BeforeInstallPromptEvent;
  event.prompt = async () => {
    prompted = true;
  };
  Object.defineProperty(event, "userChoice", {
    value: Promise.resolve({ outcome: "accepted", platform: "web" }),
  });

  window.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(getPwaInstallSnapshot().action, "prompt");
  assert.ok(notifications >= 1);

  const outcome = await triggerPwaInstallPrompt();
  assert.equal(prompted, true);
  assert.equal(outcome, "accepted");
  assert.equal(getPwaInstallSnapshot().action, "none");
});

test("isIOSSafariBrowser detects Safari on iOS and excludes third-party shells and standalone", () => {
  const browserWindow = {
    matchMedia: () => ({ matches: false }) as unknown as MediaQueryList,
  } as unknown as Window;

  assert.equal(
    isIOSSafariBrowser(browserWindow, {
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      maxTouchPoints: 5,
    } as Navigator & { standalone?: boolean }),
    true
  );

  assert.equal(
    isIOSSafariBrowser(browserWindow, {
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      maxTouchPoints: 5,
    } as Navigator & { standalone?: boolean }),
    false
  );

  assert.equal(
    isIOSSafariBrowser(browserWindow, {
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      maxTouchPoints: 5,
      standalone: true,
    } as Navigator & { standalone?: boolean }),
    false
  );
});

test("standalone cold launch offers a one-time resume target within the 30-minute window", () => {
  const baseNow = 1_700_000_000_000;
  rememberStandaloneRoute("/video/abc123", baseNow, true);

  // Same process session must not re-prompt.
  assert.equal(consumeStandaloneResumeTarget("/", baseNow + 1_000, true), null);

  // Simulate OS reclaiming the standalone process (sessionStorage cleared, localStorage kept).
  window.sessionStorage.clear();
  assert.deepEqual(consumeStandaloneResumeTarget("/", baseNow + 5 * 60 * 1000, true), {
    path: "/video/abc123",
    label: "继续上次观看的视频",
  });
  // Consumed once for this cold launch.
  assert.equal(consumeStandaloneResumeTarget("/", baseNow + 6 * 60 * 1000, true), null);

  // Expired entries are dropped.
  window.sessionStorage.clear();
  assert.equal(consumeStandaloneResumeTarget("/", baseNow + 31 * 60 * 1000, true), null);
});

test("bindVideoMediaSession syncs metadata, handlers and cleans up on dispose", (t) => {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  const positions: MediaPositionState[] = [];
  const fakeSession: {
    metadata: unknown;
    playbackState: MediaSessionPlaybackState;
    setActionHandler: (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => void;
    setPositionState: (state: MediaPositionState) => void;
  } = {
    metadata: null,
    playbackState: "none",
    setActionHandler(action, handler) {
      handlers.set(action, handler);
    },
    setPositionState(state) {
      positions.push(state);
    },
  };

  class FakeMediaMetadata {
    title: string;
    artist: string;
    artwork: MediaImage[];
    constructor(init: MediaMetadataInit) {
      this.title = init.title ?? "";
      this.artist = init.artist ?? "";
      this.artwork = init.artwork ?? [];
    }
  }

  Object.defineProperty(navigator, "mediaSession", {
    value: fakeSession,
    configurable: true,
  });
  const previousMediaMetadata = (globalThis as Record<string, unknown>).MediaMetadata;
  (globalThis as Record<string, unknown>).MediaMetadata = FakeMediaMetadata;
  t.after(() => {
    if (previousMediaMetadata === undefined) {
      delete (globalThis as Record<string, unknown>).MediaMetadata;
    } else {
      (globalThis as Record<string, unknown>).MediaMetadata = previousMediaMetadata;
    }
  });

  const video = document.createElement("video");
  Object.defineProperty(video, "duration", { value: 120, configurable: true });
  Object.defineProperty(video, "paused", { value: false, configurable: true });
  video.currentTime = 30;

  let prevCalls = 0;
  let nextCalls = 0;
  const handle = bindVideoMediaSession(video, {
    title: "示例视频",
    artworkSrc: "https://example.com/poster.jpg",
    seekStepSeconds: 10,
    onPreviousTrack: () => {
      prevCalls += 1;
    },
    onNextTrack: () => {
      nextCalls += 1;
    },
  });

  assert.equal((fakeSession.metadata as FakeMediaMetadata).title, "示例视频");
  assert.equal(fakeSession.playbackState, "playing");
  assert.equal(positions.at(-1)?.duration, 120);

  handlers.get("seekforward")?.({ action: "seekforward" });
  assert.equal(video.currentTime, 40);
  handlers.get("seekbackward")?.({ action: "seekbackward" });
  assert.equal(video.currentTime, 30);
  handlers.get("previoustrack")?.({ action: "previoustrack" });
  handlers.get("nexttrack")?.({ action: "nexttrack" });
  assert.equal(prevCalls, 1);
  assert.equal(nextCalls, 1);

  handle.updateMetadata({ title: "新标题" });
  assert.equal((fakeSession.metadata as FakeMediaMetadata).title, "新标题");

  handle.dispose();
  assert.equal(fakeSession.playbackState, "none");
  assert.equal(handlers.get("play"), null);
  assert.equal(handlers.get("nexttrack"), null);
});

test("bindPlaybackWakeLock acquires during playback and releases on pause, hide and dispose", async (t) => {
  let requestCount = 0;
  let releaseCount = 0;
  const fakeNav = {
    wakeLock: {
      request: async () => {
        requestCount += 1;
        return {
          release: async () => {
            releaseCount += 1;
          },
        };
      },
    },
  } as unknown as Navigator;

  document.visibilityState = "visible";
  t.after(() => {
    document.visibilityState = "visible";
  });

  const video = document.createElement("video");
  let paused = true;
  Object.defineProperty(video, "paused", { get: () => paused, configurable: true });

  const unbind = bindPlaybackWakeLock(video, document, fakeNav);
  assert.equal(requestCount, 0);

  paused = false;
  video.dispatchEvent(new Event("playing"));
  await Promise.resolve();
  assert.equal(requestCount, 1);

  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(releaseCount, 1);

  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await Promise.resolve();
  assert.equal(requestCount, 2);

  paused = true;
  video.dispatchEvent(new Event("pause"));
  assert.equal(releaseCount, 2);

  unbind();
});
