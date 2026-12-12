import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const shortsCss = readFileSync(
  new URL("../src/styles/shorts.css", import.meta.url),
  "utf8"
);
const shortsPageSource = readFileSync(
  new URL("../src/pages/ShortsPage.tsx", import.meta.url),
  "utf8"
);
const shortsPlatformSource = readFileSync(
  new URL("../src/shorts/platform.ts", import.meta.url),
  "utf8"
);
const indexHtml = readFileSync(
  new URL("../index.html", import.meta.url),
  "utf8"
);
const manifest = JSON.parse(
  readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8")
) as { icons: Array<{ src: string; sizes: string; purpose: string }> };

// iOS Safari/WebKit does not composite an inline <video> nested inside a
// `position: fixed` ancestor — the video decodes and plays but never paints
// (black screen on iOS only). The shorts page wrapper must therefore not be
// position:fixed; it locks the viewport via html/body overflow + 100svh height.
test("shorts page wrapper is not position:fixed (breaks iOS <video> compositing)", () => {
  const pageRule = /\.shorts-page \{[\s\S]*?\}/.exec(shortsCss);
  assert.ok(pageRule, ".shorts-page rule should exist");
  assert.doesNotMatch(pageRule[0], /position:\s*fixed/);
  assert.match(pageRule[0], /position:\s*relative/);
  assert.match(pageRule[0], /height:\s*100svh/);
});

test("iPhone browser preserves document scrolling with capability-gated native fullscreen", () => {
  assert.match(shortsPlatformSource, /function shouldUseDocumentScrollForShorts\(\)/);
  assert.match(shortsPlatformSource, /function isIPhoneBrowserShell\(\)/);
  assert.match(shortsPageSource, /root:\s*null/);
  assert.doesNotMatch(shortsPageSource, /supportsElementFullscreenAPI/);
  assert.match(shortsPageSource, /fullscreenSupported && !isFullscreen && \(/);
  assert.doesNotMatch(shortsPageSource, /aria-label=\{isFullscreen \? "退出全屏" : "进入全屏"\}/);
  assert.doesNotMatch(shortsPageSource, /function handleFullscreenButtonPointerDown/);
  assert.doesNotMatch(shortsPageSource, /onPointerDown=\{handleFullscreenButtonPointerDown\}/);
  assert.doesNotMatch(shortsPageSource, /onFirstPointer/);
  assert.doesNotMatch(shortsPageSource, /currentPage\.addEventListener\("pointerdown"/);
  assert.match(shortsCss, /html\.shorts-document-scroll[\s\S]*scroll-snap-type:\s*y mandatory/);
  assert.match(shortsCss, /\.shorts-page\.is-document-scroll \.shorts-feed[\s\S]*overflow-y:\s*visible/);
  assert.match(shortsCss, /\.shorts-page\.is-document-scroll \.shorts-header,[\s\S]*\.shorts-page\.is-document-scroll \.shorts-hud-toast[\s\S]*position:\s*fixed/);
});

test("app has standalone display metadata for iPhone home-screen launch", () => {
  assert.match(indexHtml, /<link rel="manifest" href="\/manifest\.webmanifest" \/>/);
  assert.match(
    indexHtml,
    /<link rel="apple-touch-icon" sizes="180x180" href="\/apple-touch-icon-v4\.png" \/>/
  );
  assert.match(indexHtml, /<meta name="apple-mobile-web-app-capable" content="yes" \/>/);
  assert.match(indexHtml, /<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" \/>/);
});

test("the original favicon stays independent of the standard and maskable PWA icons", () => {
  const favicon = /<link rel="icon"[^>]*href="([^"]+)"/.exec(indexHtml)?.[1];
  assert.equal(favicon, "/app-icon-512-v4.png");
  // Manifest icons are relative so they resolve against the versioned manifest URL.
  const standardIcons = manifest.icons.filter((icon) => icon.purpose === "any");
  const maskableIcons = manifest.icons.filter((icon) => icon.purpose === "maskable");
  assert.ok(manifest.icons.every((icon) => !icon.src.startsWith("/")));
  assert.ok(manifest.icons.every((icon) => `/${icon.src}` !== favicon));
  assert.deepEqual(standardIcons.map((icon) => icon.sizes).sort(), ["192x192", "512x512"]);
  assert.ok(
    manifest.icons.every((icon) => icon.purpose === "any" || icon.purpose === "maskable"),
    "Icons must not combine 'any' and 'maskable' on the same artwork"
  );
  assert.ok(maskableIcons.length >= 1, "A dedicated maskable icon should be provided for adaptive launchers");
  assert.ok(
    maskableIcons.every((icon) => !standardIcons.some((standard) => standard.src === icon.src)),
    "Maskable icons should use separate safe-zone artwork"
  );
});
