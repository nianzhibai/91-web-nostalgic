import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const shortsPageOnlySource = readFileSync(
  new URL("../src/pages/ShortsPage.tsx", import.meta.url),
  "utf8"
);
const shortsSlideSource = readFileSync(
  new URL("../src/shorts/ShortsSlide.tsx", import.meta.url),
  "utf8"
);
const shortsPlaybackSource = readFileSync(
  new URL("../src/shorts/useShortsSlidePlayback.ts", import.meta.url),
  "utf8"
);
const shortsLoopWatchdogSource = readFileSync(
  new URL("../src/shorts/useShortsLoopWatchdog.ts", import.meta.url),
  "utf8"
);
const shortsOverlaysSource = readFileSync(
  new URL("../src/shorts/ShortsSlideOverlays.tsx", import.meta.url),
  "utf8"
);
const shortsProgressBarSource = readFileSync(
  new URL("../src/shorts/ShortsSlideProgressBar.tsx", import.meta.url),
  "utf8"
);
const shortsActionRailSource = readFileSync(
  new URL("../src/shorts/ShortsSlideActionRail.tsx", import.meta.url),
  "utf8"
);
const shortsViewTrackerSource = readFileSync(
  new URL("../src/shorts/useShortsViewTracker.ts", import.meta.url),
  "utf8"
);
const shortsFormatSource = readFileSync(
  new URL("../src/shorts/shortsFormat.ts", import.meta.url),
  "utf8"
);
const playerPoolSource = readFileSync(
  new URL("../node_modules/@91/client/src/shorts/playerPool.ts", import.meta.url),
  "utf8"
);
const shortsPageSource = [
  shortsPageOnlySource,
  shortsSlideSource,
  shortsPlaybackSource,
  shortsLoopWatchdogSource,
  shortsOverlaysSource,
  shortsProgressBarSource,
  shortsActionRailSource,
  shortsViewTrackerSource,
  shortsFormatSource,
  playerPoolSource,
].join("\n");

const shortsCssSource = readFileSync(
  new URL("../src/styles/shorts.css", import.meta.url),
  "utf8"
);
const videosDataSource = readFileSync(
  new URL("../node_modules/@91/client/src/videos.ts", import.meta.url),
  "utf8"
);
const shortsItemSource = /  ShortsItemDTO: \{[^}]*\}/.exec(
  readFileSync(
    new URL("../node_modules/@91/client/src/contract.ts", import.meta.url),
    "utf8"
  )
)![0];
const shareClipboardSource = readFileSync(
  new URL("../src/lib/videoShareClipboard.ts", import.meta.url),
  "utf8"
);
const shortsFeedSource = readFileSync(
  new URL("../node_modules/@91/client/src/shorts/feed.ts", import.meta.url),
  "utf8"
);
const useShortsFeedSource = readFileSync(
  new URL("../src/shorts/useShortsFeed.ts", import.meta.url),
  "utf8"
);
const mediaBufferSource = readFileSync(
  new URL("../node_modules/@91/client/src/shorts/mediaBuffer.ts", import.meta.url),
  "utf8"
);
const shortsPlatformSource = readFileSync(
  new URL("../src/shorts/platform.ts", import.meta.url),
  "utf8"
);
const useShortsKeyboardSource = readFileSync(
  new URL("../src/shorts/useShortsKeyboard.tsx", import.meta.url),
  "utf8"
);
const slideGesturesSource = readFileSync(
  new URL("../src/shorts/useShortsSlideGestures.ts", import.meta.url),
  "utf8"
);
const shortsHudSource = readFileSync(
  new URL("../src/shorts/ShortsDebugHud.tsx", import.meta.url),
  "utf8"
);

test("shorts feeds use server token cursor with account reactions and no legacy client preference payload", () => {
  assert.doesNotMatch(shortsPageSource, /currentTime\s*>=\s*3/);
  assert.doesNotMatch(shortsPageSource, /onPreferenceReady/);
  assert.doesNotMatch(shortsPageSource, /preferredFromVideoId/);
  assert.doesNotMatch(videosDataSource, /preferredFromVideoId/);
  assert.doesNotMatch(shortsFeedSource + useShortsFeedSource, /preferred|watchTime|seenIds/i);

  assert.match(shortsPageOnlySource, /submit:\s*setVideoReaction/);
  assert.doesNotMatch(videosDataSource, /JSON\.stringify\(\{ seenIds, count \}\)/);
  assert.match(
    videosDataSource,
    /const params = new URLSearchParams\(\{\s*cursor: String\(cursor\),\s*count: String\(count\),/
  );
  assert.match(videosDataSource, /read<ShortsNextResponse>\(\s*`\/api\/shorts\/next\?/);
});

test("shorts uses account reactions, watch telemetry, positive after-anchor, rolling prewarm and non-blocking view tracking", () => {
  assert.match(shortsItemSource, /reaction\?:/);
  assert.doesNotMatch(shortsPageOnlySource, /visitId|loadOrCreateShortsVisitId/);
  assert.match(shortsPageOnlySource, /useShortsTelemetry\(/);
  assert.match(shortsPageOnlySource, /createShortsReactionQueue(?:<[^>]+>)?\(/);
  assert.match(shortsPageOnlySource, /prepareAfterVideoId:/);
  assert.match(shortsActionRailSource, /data-shorts-dislike=""/);
  assert.match(shortsPageOnlySource, /prewarmShorts\(upcoming,/);
  assert.match(shortsSlideSource, /useShortsViewTracker\(/);
  assert.match(shortsViewTrackerSource, /void recordView\(videoId\)/);
});

test("shorts progress dragging uses immediate pointer state", () => {
  assert.match(shortsPlaybackSource, /const scrubbingRef = useRef\(false\)/);
  assert.match(slideGesturesSource, /scrubbingRef\.current = true;/);
  assert.match(slideGesturesSource, /if \(!options\.scrubbingRef\.current\) return;/);
  assert.doesNotMatch(shortsPageSource + slideGesturesSource, /if \(!scrubbing\) return;/);
  assert.match(shortsPlaybackSource, /function getSeekDuration/);
  assert.match(shortsProgressBarSource, /onLostPointerCapture=\{onPointerEnd\}/);
});

test("mobile shorts scrubbing time is shown at the top", () => {
  assert.match(
    shortsProgressBarSource,
    /\{scrubbing && \(\s*<div\s*ref=\{progressTimeRef\}\s*className="shorts-slide__progress-time"\s*aria-live="polite"\s*>\s*\{formatClock\(currentTimeRef\.current\)\} \/ \{formatClock\(duration\)\}/
  );
  assert.doesNotMatch(
    shortsProgressBarSource,
    /className=\{`shorts-slide__progress[\s\S]*?<div className="shorts-slide__progress-time"/
  );
  assert.match(
    shortsCssSource,
    /@media \(hover: none\) and \(pointer: coarse\) \{\s*\.shorts-slide__progress-time \{\s*top: calc\(env\(safe-area-inset-top\) \+ 76px\);\s*bottom: auto;/
  );
});

test("mobile shorts title stays plain text without creating a gesture dead zone", () => {
  assert.match(
    shortsSlideSource,
    /<h2\s+className="shorts-slide__title"[^>]*>\s*\{item\.title\}\s*<\/h2>/
  );
  assert.match(shortsSlideSource, /<div className="shorts-slide__overlay">/);
  assert.doesNotMatch(shortsPageSource, /shorts-slide__title-link/);
  assert.doesNotMatch(shortsCssSource, /\.shorts-slide__overlay \* \{/);
});

test("the shorts drive badge is the only video detail link", () => {
  assert.match(
    shortsSlideSource,
    /const detailPath = `\/video\/\$\{encodeURIComponent\(item\.id\)\}`;/
  );
  assert.match(
    shortsActionRailSource,
    /<Link\s+to=\{detailPath\}\s+className="shorts-drive-badge"[\s\S]*?aria-label="来源"/
  );
  assert.doesNotMatch(shortsPageSource, /shorts-slide__detail|<Info\b|>查看详情</);
  assert.doesNotMatch(shortsCssSource, /\.shorts-slide__detail/);
  assert.match(
    shortsCssSource,
    /\.shorts-drive-badge\s*\{[^}]*cursor:\s*pointer;[^}]*-webkit-tap-highlight-color:\s*transparent;/s
  );
});

test("low-height landscape shorts keep actions below the header", () => {
  assert.match(
    shortsCssSource,
    /\.shorts-slide__actions \{[\s\S]*?right: calc\(14px \+ env\(safe-area-inset-right\)\);/
  );
  assert.match(
    shortsCssSource,
    /@media \(orientation: landscape\) and \(max-height: 520px\) \{\s*\.shorts-slide__actions \{\s*top: calc\(env\(safe-area-inset-top\) \+ 68px\);\s*bottom: auto;\s*gap: 12px;\s*\}/
  );
  assert.doesNotMatch(shortsCssSource, /\.shorts-drive-badge\s*\{[^}]*display:\s*none;/s);
  assert.match(
    shortsCssSource,
    /padding: env\(safe-area-inset-top\)\s*calc\(16px \+ env\(safe-area-inset-right\)\) 0\s*calc\(16px \+ env\(safe-area-inset-left\)\);/
  );
});

test("shorts media seek is throttled and commits the final position", () => {
  assert.match(slideGesturesSource, /export const SHORTS_MEDIA_SEEK_INTERVAL_MS = 80;/);
  assert.match(slideGesturesSource, /video\.fastSeek\(time\);/);
  assert.match(slideGesturesSource, /flushMediaSeek\(video, time\);/);
});

test("shorts progress listeners bind cleanly to active pooled videos", () => {
  assert.match(shortsPageOnlySource, /playerPoolRef\.current\?\.syncActive\(/);
  assert.match(shortsPlaybackSource, /if \(!isActive\) return;\s*const video = getVideoElement\(\);/);
  assert.match(shortsPlaybackSource, /getVideoElement,\s*isActive,\s*isPausedByUser,\s*item\.id,/);
});

test("shorts paused overlay follows native video playback events", () => {
  assert.match(
    shortsPlaybackSource,
    /const handlePlay = \(\) => \{[\s\S]*?if \(isPausedByUser\(\)\) \{[\s\S]*?video\.pause\(\);[\s\S]*?setPaused\(true\);[\s\S]*?return;[\s\S]*?setPaused\(false\);/
  );
  assert.match(
    shortsPlaybackSource,
    /const handlePause = \(\) => \{[\s\S]*?if \(video\.ended\) return;[\s\S]*?setPaused\(true\);[\s\S]*?setIsBuffering\(false\);/
  );
  assert.match(shortsPlaybackSource, /video\.addEventListener\("play", handlePlay\);/);
  assert.match(shortsPlaybackSource, /video\.addEventListener\("pause", handlePause\);/);
  assert.match(shortsPlaybackSource, /video\.removeEventListener\("play", handlePlay\);/);
  assert.match(shortsPlaybackSource, /video\.removeEventListener\("pause", handlePause\);/);
});

test("shorts preserves a user pause while the active video is still loading", () => {
  assert.match(shortsPageOnlySource, /const userPausedIndexRef = useRef<number \| null>\(null\);/);
  assert.match(shortsPageOnlySource, /const setUserPausedForIndex = useCallback/);
  assert.match(shortsPlaybackSource, /const canContinue = \(\) =>[\s\S]*?!isPausedByUser\(\);/);
  assert.match(
    shortsPlaybackSource,
    /const shouldResume = isPausedByUser\(\) \|\| \(video\.paused && !isBuffering\);/
  );
  assert.match(
    shortsPlaybackSource,
    /setPausedByUser\(true\);\s*video\.pause\(\);\s*setPaused\(true\);\s*setIsBuffering\(false\);/
  );
  assert.match(
    shortsPlaybackSource,
    /const handleCanPlay = \(\) => \{[\s\S]*?if \(isPausedByUser\(\)\) \{[\s\S]*?video\.pause\(\);[\s\S]*?setPaused\(true\);[\s\S]*?return;/
  );
});

test("shorts retries interrupted active playback and exposes rejected autoplay", () => {
  assert.match(shortsPlaybackSource, /const attemptPlay = \(\) => \{/);
  assert.match(shortsPlaybackSource, /playWithAudioFallback\(video, canContinue\)\.catch/);
  assert.match(
    shortsPlaybackSource,
    /errorName === "AbortError" && retryCount < 2[\s\S]*?window\.setTimeout\(attemptPlay, retryCount \* 120\)/
  );
  assert.match(shortsPlaybackSource, /video\.addEventListener\("loadeddata", retryWhenReady\);/);
  assert.match(shortsPlaybackSource, /video\.addEventListener\("canplay", retryWhenReady\);/);
  assert.match(
    shortsPlaybackSource,
    /const markPlayBlocked = \(\) => \{[\s\S]*?setIsBuffering\(false\);[\s\S]*?setPaused\(true\);/
  );
  assert.match(playerPoolSource, /video\.autoplay = true;/);
  assert.match(
    shortsPlaybackSource,
    /function shouldResumeImmediately\(\) \{[\s\S]*?video\?\.paused && !isBuffering && !playbackFailure && !isPausedByUser\(\)/
  );
  assert.match(
    shortsPlaybackSource,
    /function handleImmediateResume\(\) \{[\s\S]*?video\.play\(\)\.catch/
  );
  assert.match(
    slideGesturesSource,
    /onImmediateResume: \(\) => optionsRef\.current\.onImmediateResume\(\)/
  );
});

test("shorts exposes media failures separately from pause and retries in place", () => {
  assert.match(
    shortsOverlaysSource,
    /export type ShortsPlaybackFailure =\s*\| "media-error"\s*\| "play-rejected"\s*\| "loop-restart";/
  );
  assert.match(
    shortsPlaybackSource,
    /const \[playbackFailure, setPlaybackFailure\] = useState<ShortsPlaybackFailure \| null>\(null\);/
  );

  const mediaErrorStart = shortsPlaybackSource.indexOf("const handleError = () => {");
  const mediaErrorEnd = shortsPlaybackSource.indexOf("handleLoaded();", mediaErrorStart);
  assert.ok(mediaErrorStart >= 0 && mediaErrorEnd > mediaErrorStart);
  const mediaErrorBlock = shortsPlaybackSource.slice(mediaErrorStart, mediaErrorEnd);
  assert.match(mediaErrorBlock, /exposePlaybackFailure\("media-error"\);/);
  assert.doesNotMatch(mediaErrorBlock, /setPaused\(true\)/);

  assert.match(shortsPlaybackSource, /exposePlaybackFailure\("play-rejected"\);/);
  assert.match(shortsLoopWatchdogSource, /exposePlaybackFailure\("loop-restart"\);/);
  assert.match(
    shortsOverlaysSource,
    /\{paused &&\s*!sourceState\?\.processing &&\s*!playbackFailure &&\s*isActive &&\s*!scrubbing &&\s*!isMarkedHidden && \(/
  );
  assert.match(
    shortsOverlaysSource,
    /className="shorts-slide__playback-error"\s*role="alert"[\s\S]*?<div className="shorts-slide__playback-error-title">播放失败<\/div>[\s\S]*?className="shorts-slide__playback-retry"[\s\S]*?>\s*重试播放\s*<\/button>/
  );
  assert.doesNotMatch(shortsPageSource, /视频暂时无法播放|>重新播放</);
  const retryButtonMarkup =
    /<button\s+[^>]*className="shorts-slide__playback-retry"[^>]*>[\s\S]*?<\/button>/.exec(
      shortsOverlaysSource
    );
  assert.ok(retryButtonMarkup, "playback retry button should be present");
  assert.doesNotMatch(retryButtonMarkup[0], /<Play/);
  assert.doesNotMatch(shortsCssSource, /shorts-slide__playback-error-copy/);

  const retryStart = shortsPlaybackSource.indexOf("function handlePlaybackRetry(");
  const retryEnd = shortsPlaybackSource.indexOf("function getSeekDuration(", retryStart);
  assert.ok(retryStart >= 0 && retryEnd > retryStart);
  const retryBlock = shortsPlaybackSource.slice(retryStart, retryEnd);
  assert.match(retryBlock, /resetLoopRestartState\(\);/);
  assert.match(retryBlock, /video\.load\(\);/);
  assert.match(retryBlock, /\.play\(\)/);
  assert.match(
    shortsSlideSource,
    /disabled: !isActive \|\| isMarkedHidden \|\| playback\.playbackFailure !== null/
  );
  assert.match(slideGesturesSource, /if \(options\.disabled\) return;/);
  assert.match(
    shortsCssSource,
    /\.shorts-slide__playback-error \{[\s\S]*?width:\s*min\(240px, calc\(100% - 48px\)\);[\s\S]*?z-index: 18;[\s\S]*?backdrop-filter: blur\(14px\);/
  );
});

test("shorts keyboard play pause does not show a toast", () => {
  const keyboardBlock = /else if \(e\.key === " "\) \{[\s\S]*?\} else if \(e\.key === "m"/.exec(
    useShortsKeyboardSource
  );
  assert.ok(keyboardBlock, "space key handler should be present");
  assert.doesNotMatch(keyboardBlock[0], /showHud\("播放"|showHud\("暂停"/);
});

test("shorts double space likes without toggling playback", () => {
  assert.match(useShortsKeyboardSource, /const SHORTS_KEYBOARD_DOUBLE_SPACE_MS = 280;/);
  assert.match(
    useShortsKeyboardSource,
    /let pendingSpaceTimer: number \| null = null;[\s\S]*?let pendingSpaceTarget:/
  );
  assert.match(
    useShortsKeyboardSource,
    /pendingSpaceTimer = window\.setTimeout\(\(\) => \{[\s\S]*?toggleKeyboardPlayback\(target\);[\s\S]*?SHORTS_KEYBOARD_DOUBLE_SPACE_MS/
  );
  assert.match(shortsPageOnlySource, /registerKeyboardLikeHandler=\{registerKeyboardLikeHandler\}/);
  assert.match(
    shortsSlideSource,
    /keyboardLikeHandlerRef\.current = \(\) => \{[\s\S]*?slideRef\.current\?\.getBoundingClientRect\(\);[\s\S]*?handleDoubleClickLike\(slideRect\.width \/ 2, slideRect\.height \/ 2\);/
  );
  assert.match(
    shortsSlideSource,
    /registerKeyboardLikeHandler\(itemKey, handleKeyboardLike\);[\s\S]*?registerKeyboardLikeHandler\(itemKey, null\);/
  );
  assert.doesNotMatch(shortsPageSource + useShortsKeyboardSource, /new MouseEvent\("click"/);
  assert.match(shortsActionRailSource, /data-shorts-like=""/);
  assert.match(
    useShortsKeyboardSource,
    /window\.removeEventListener\("blur", handleWindowBlur\);[\s\S]*?clearKeyboardSpaceTimer\(\);/
  );
});

test("shorts keeps the full like burst animation when reduced motion is enabled", () => {
  assert.match(
    shortsCssSource,
    /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.shorts-slide__like-burst\s*\{\s*animation:\s*shorts-like-pop 650ms cubic-bezier\(0\.175,\s*0\.885,\s*0\.32,\s*1\.275\) forwards !important;/
  );
});

test("desktop left-key seeking and held right-key playback keep distinct semantics", () => {
  assert.match(
    useShortsKeyboardSource,
    /type ShortsKeyboardSeekPreview = \{[\s\S]*?itemKey: string;[\s\S]*?currentTime: number;[\s\S]*?duration: number;/
  );
  assert.match(
    useShortsKeyboardSource,
    /const baseTime = canContinuePendingTarget[\s\S]*?pendingTarget\.currentTime[\s\S]*?: activeVideo\.currentTime;[\s\S]*?const currentTime = clamp\(baseTime \+ delta, 0, duration\);/
  );
  assert.match(
    useShortsKeyboardSource,
    /setKeyboardSeekPreview\(\{ itemKey, currentTime, duration \}\);/
  );
  assert.match(
    useShortsKeyboardSource,
    /if \(e\.key !== "ArrowLeft"\) return;[\s\S]*?keyboardSeekHeldKeysRef\.current\.delete\(e\.key\);[\s\S]*?size === 0\) finishKeyboardSeek\(\)/
  );
  const previewStart = useShortsKeyboardSource.indexOf("const previewKeyboardSeek");
  const keydownStart = useShortsKeyboardSource.indexOf("const handleKeyDown", previewStart);
  assert.ok(previewStart >= 0 && keydownStart > previewStart);
  assert.doesNotMatch(
    useShortsKeyboardSource.slice(previewStart, keydownStart),
    /\.currentTime\s*=/
  );
  assert.match(
    useShortsKeyboardSource,
    /const commitKeyboardSeek = \(\) => \{[\s\S]*?target\.video\.currentTime = nextTime;/
  );
  assert.match(
    useShortsKeyboardSource,
    /SHORTS_KEYBOARD_SEEK_IDLE_COMMIT_MS[\s\S]*?scheduleKeyboardSeekIdleCommit/
  );
  assert.match(useShortsKeyboardSource, /const SHORTS_KEYBOARD_FAST_PLAYBACK_DELAY_MS = 400;/);
  assert.match(
    useShortsKeyboardSource,
    /else if \(e\.key === "ArrowRight"\) \{\s*e\.preventDefault\(\);\s*if \(e\.repeat\) return;\s*startKeyboardRightPress\(\);/
  );
  assert.match(
    useShortsKeyboardSource,
    /keyboardRightPressTimer = window\.setTimeout\([\s\S]*?target\.video\.playbackRate = 2;[\s\S]*?setKeyboardFastPlaybackKey\(target\.itemKey\);[\s\S]*?SHORTS_KEYBOARD_FAST_PLAYBACK_DELAY_MS/
  );
  assert.match(
    useShortsKeyboardSource,
    /if \(target\.fastPlaybackActive\) \{[\s\S]*?restoreShortsPlaybackRate\(target\.video\);[\s\S]*?setKeyboardFastPlaybackKey\(null\);/
  );
  assert.match(
    useShortsKeyboardSource,
    /if \(e\.key === "ArrowRight"\) \{[\s\S]*?finishKeyboardRightPress\(true\);/
  );
  assert.match(
    useShortsKeyboardSource,
    /seekOnShortPress[\s\S]*?previewKeyboardSeek\(\s*SHORTS_KEYBOARD_SEEK_SECONDS,\s*"ArrowRight"\s*\);/
  );
  assert.match(
    useShortsKeyboardSource,
    /const handleWindowBlur = \(\) => \{\s*finishKeyboardRightPress\(false\);/
  );
  assert.match(useShortsKeyboardSource, /window\.addEventListener\("keyup", handleKeyUp\);/);
  assert.match(
    shortsPageOnlySource,
    /className="shorts-keyboard-seek-time" aria-live="polite"[\s\S]*?formatClock\(keyboardSeekPreview\.currentTime\)[\s\S]*?formatClock\(keyboardSeekPreview\.duration\)/
  );
  assert.match(
    shortsCssSource,
    /\.shorts-keyboard-seek-time \{\s*top: calc\(env\(safe-area-inset-top\) \+ 76px\);\s*z-index: 40;/
  );
  assert.match(
    shortsPageOnlySource,
    /keyboardSeekPreview=\{[\s\S]*?keyboardSeekPreview\?\.itemKey === itemKey[\s\S]*?\? keyboardSeekPreview/
  );
  assert.match(
    shortsPageOnlySource,
    /keyboardFastPlayback=\{keyboardFastPlaybackKey === itemKey\}/
  );
  assert.match(
    shortsOverlaysSource,
    /\{\(fastActive \|\| keyboardFastPlayback\) && \([\s\S]*?2 倍速/
  );
  assert.match(
    shortsPlaybackSource,
    /const writeProgressDisplay = useCallback\([\s\S]*?progressTrackRef\.current\?\.style\.setProperty\("--progress", String\(ratio\)\);/
  );
  assert.match(
    shortsPlaybackSource,
    /useLayoutEffect\(\(\) => \{[\s\S]*?lastKeyboardSeekPreviewTimeRef\.current = keyboardSeekPreview\.currentTime;[\s\S]*?writeProgressDisplay\([\s\S]*?updateCurrentTime\(lastPreviewTime, true\);[\s\S]*?\}, \[keyboardSeekPreview, updateCurrentTime, writeProgressDisplay\]\);/
  );
});

test("shorts play pause does not render transient center hud", () => {
  assert.doesNotMatch(shortsPageSource, /function shouldShowPlayPauseHud\(\)/);
  assert.doesNotMatch(shortsPageSource, /setPlayPauseHud/);
  assert.doesNotMatch(shortsPageSource, /playPauseHud/);
  assert.doesNotMatch(shortsPageSource, /shorts-slide__hud-pulse/);
  assert.doesNotMatch(shortsCssSource, /\.shorts-slide__hud-pulse/);
  assert.doesNotMatch(shortsCssSource, /@keyframes shorts-hud-pop/);
  assert.match(
    shortsOverlaysSource,
    /\{paused &&\s*!sourceState\?\.processing &&\s*!playbackFailure &&\s*isActive &&\s*!scrubbing &&\s*!isMarkedHidden && \(\s*<div className="shorts-slide__paused"/
  );
  assert.match(
    shortsOverlaysSource,
    /<span className="shorts-slide__paused-icon">[\s\S]*?<Play size=\{22\} fill="currentColor" strokeWidth=\{1\.75\} \/>/
  );
  assert.match(
    shortsCssSource,
    /\.shorts-slide__paused-icon\s*\{[\s\S]*?width:\s*52px;[\s\S]*?height:\s*52px;[\s\S]*?border-radius:\s*50%;/
  );
  assert.doesNotMatch(shortsPageSource, />\s*▶\s*</);
});

test("shorts screen taps do not show the browser tap highlight", () => {
  assert.match(
    shortsCssSource,
    /\.shorts-slide\s*\{[^}]*-webkit-tap-highlight-color:\s*transparent;/s
  );
});

test("shorts hud toast keeps icon and text close together", () => {
  assert.match(shortsCssSource, /\.shorts-hud-toast\s*\{[\s\S]*gap:\s*4px;/);
});

test("shorts loading spinner covers video buffering and initial feed loading", () => {
  assert.match(shortsOverlaysSource, /export function ShortsLoadingSpinner/);
  const spinnerStart = shortsOverlaysSource.indexOf("export function ShortsLoadingSpinner");
  const spinnerEnd = shortsOverlaysSource.indexOf("type ShortsSlideOverlaysProps", spinnerStart);
  assert.ok(spinnerStart >= 0 && spinnerEnd > spinnerStart);
  const spinnerBlock = shortsOverlaysSource.slice(spinnerStart, spinnerEnd);
  assert.doesNotMatch(spinnerBlock, /requestAnimationFrame|style\.transform/);
  assert.match(shortsOverlaysSource, /"--shorts-spinner-size": `\$\{size\}px`/);
  assert.match(shortsPageSource, /<ShortsLoadingSpinner size=\{30\} \/>/);
  assert.doesNotMatch(shortsPageSource, /<ShortsLoadingSpinner size=\{16\} \/>/);
  assert.doesNotMatch(shortsPageSource, /加载中…/);
  assert.match(shortsPageOnlySource, /className="shorts-empty shorts-loading" aria-live="polite"/);
  assert.match(shortsPageOnlySource, /正在加载短视频/);
  assert.match(
    shortsCssSource,
    /\.shorts-slide__loading-spinner\s*\{[\s\S]*width:\s*var\(--shorts-spinner-size,\s*30px\);[\s\S]*height:\s*var\(--shorts-spinner-size,\s*30px\);[\s\S]*border:\s*3px solid rgba\(255,\s*255,\s*255,\s*0\.24\);[\s\S]*border-top-color:\s*rgba\(255,\s*255,\s*255,\s*0\.98\);[\s\S]*border-radius:\s*50%;/
  );
  assert.match(shortsCssSource, /animation:\s*spin 0\.8s linear infinite;/);
  assert.match(shortsCssSource, /\.shorts-loading \.shorts-slide__loading-spinner\s*\{/);
  const bufferingRule =
    shortsCssSource.match(/\.shorts-slide__buffering\s*\{[^}]*\}/s)?.[0] ?? "";
  assert.doesNotMatch(
    bufferingRule,
    /background:|backdrop-filter:|box-shadow:|border:|border-radius:|width:|height:/
  );
  const mobileBufferingRule =
    shortsCssSource.match(
      /@media \(max-width:\s*640px\)\s*\{[\s\S]*?\.shorts-slide__buffering\s*\{[^}]*\}/
    )?.[0] ?? "";
  assert.match(mobileBufferingRule, /--shorts-spinner-size:\s*24px;/);
  assert.doesNotMatch(mobileBufferingRule, /width:\s*56px|height:\s*56px/);
});

test("shorts prepares the next video lightly until the active buffer is healthy", () => {
  assert.match(shortsPageOnlySource, /const \[activeReadyForPreload, setActiveReadyForPreload\] = useState\(false\);/);
  assert.match(mediaBufferSource, /const ACTIVE_PRELOAD_BUFFER_SECONDS = 12;/);
  assert.match(mediaBufferSource, /export const PRELOAD_AHEAD_COUNT = 2;/);
  assert.match(
    shortsPageOnlySource,
    /const preloadOffset = index - activeIndex;[\s\S]*?\} = planSlideMedia\(\{\s*offset: preloadOffset,[\s\S]*?activeReadyForPreload,[\s\S]*?cached: cacheableSourceIds\.has\(item\.id\),/
  );
  assert.match(playerPoolSource, /const preload = spec\.eager \? "auto" : "metadata";/);
  assert.match(shortsPageOnlySource, /setActiveReadyForPreload\(false\);\s*setActiveIndex\(nextIndex\);/);
  assert.match(shortsPlaybackSource, /function syncActivePreloadReadiness\(currentVideo: HTMLVideoElement\)/);
  assert.match(
    shortsPlaybackSource,
    /if \(videoHasComfortableBuffer\(currentVideo, preloadBufferSeconds\)\) \{\s*readyForPreload\(\);/
  );
  assert.match(shortsPlaybackSource, /video\.addEventListener\("progress", handleProgress\);/);
  assert.match(playerPoolSource, /video\.removeAttribute\("src"\)/);
  assert.doesNotMatch(shortsPageSource, /item\.previewSrc/);
});

test("shorts preload grant uses high/low watermark hysteresis", () => {
  assert.match(mediaBufferSource, /const ACTIVE_PRELOAD_KEEP_SECONDS = 4;/);
  assert.match(
    shortsPlaybackSource,
    /\} else if \(videoBufferIsCritical\(currentVideo, preloadKeepSeconds\)\) \{[\s\S]*?needsPriority\(\);/
  );
  assert.match(
    mediaBufferSource,
    /function videoBufferIsCritical\(\s*video: BufferedMediaProbe,\s*keepSeconds = ACTIVE_PRELOAD_KEEP_SECONDS\s*\)/
  );
  assert.match(
    mediaBufferSource,
    /function videoHasComfortableBuffer\(\s*video: BufferedMediaProbe,\s*bufferSeconds = ACTIVE_PRELOAD_BUFFER_SECONDS\s*\)/
  );
  assert.match(mediaBufferSource, /function videoBufferedToEnd\(video: BufferedMediaProbe\)/);
  assert.match(mediaBufferSource, /if \(videoBufferedToEnd\(video\)\) return true;[\s\S]*?>= bufferSeconds;/);
  assert.match(mediaBufferSource, /if \(videoBufferedToEnd\(video\)\) return false;[\s\S]*?< keepSeconds;/);
});

test("shorts only advances viewed cursors and waits for queue end before starting a new feed", () => {
  assert.doesNotMatch(shortsPageSource + shortsFeedSource + useShortsFeedSource, /seenIdsRef|saveSeenIds/);
  assert.match(
    useShortsFeedSource,
    /const persistedFeedHighPositionRef = useRef\(-1\);\s*const queueStartOffsetRef = useRef\(0\);\s*const queueStartOffset = queueStartOffsetRef\.current;/
  );
  assert.match(
    useShortsFeedSource,
    /const activeQueuePosition = queueStartOffset \+ activeIndex;\s*if \(activeQueuePosition > persistedFeedHighPositionRef\.current\) \{\s*persistedFeedHighPositionRef\.current = activeQueuePosition;\s*schedulePersistedFeed\(\{\s*feedToken: active\.feedToken,\s*cursor: active\.feedCursor,/
  );
  assert.match(useShortsFeedSource, /const SHORTS_FEED_SAVE_DELAY_MS = 500;/);
  assert.match(
    useShortsFeedSource,
    /window\.addEventListener\("pagehide", flushPersistedFeed\);[\s\S]*?flushPersistedFeed\(\);/
  );
  assert.doesNotMatch(shortsPageOnlySource, /saveShortsFeedState/);
  assert.match(
    shortsFeedSource,
    /if \(input\.roundComplete\) \{\s*return input\.remainingAfterActive > 0 \? "none" : "new-round";/
  );
  assert.match(
    useShortsFeedSource,
    /if \(plan === "new-round"\) \{\s*requestFeedRef\.current = EMPTY_SHORTS_FEED;\s*setRoundComplete\(false\);\s*\}\s*void loadMore\(\);/
  );
});

test("shorts returns the first playable pair before fetching normal batches", () => {
  assert.match(shortsFeedSource, /export const INITIAL_BATCH_SIZE = 2;/);
  assert.match(shortsFeedSource, /export const BATCH_SIZE = 5;/);
  assert.match(useShortsFeedSource, /const hasLoadedBatchRef = useRef\(false\);/);
  assert.match(useShortsFeedSource, /count: hasLoadedBatchRef\.current \? BATCH_SIZE : INITIAL_BATCH_SIZE,/);
  assert.match(
    useShortsFeedSource,
    /const outcome = await requestShortsBatch\([\s\S]*?hasLoadedBatchRef\.current = true;/
  );
});

test("shorts distinguishes feed failures from a genuinely empty library", () => {
  assert.match(shortsFeedSource, /if \(resp\.total === 0\) \{\s*return \{ kind: "empty" \};/);
  assert.match(
    useShortsFeedSource,
    /if \(outcome\.kind === "empty"\) \{\s*setEmpty\(true\);[\s\S]*?onQueueResetRef\.current\(\);\s*setItems\(\[\]\);[\s\S]*?setRoundComplete\(false\);\s*requestFeedRef\.current = EMPTY_SHORTS_FEED;\s*cancelPendingPersistedFeed\(\);\s*clearShortsFeedState\(mode\);\s*return;/
  );
  assert.match(shortsPageOnlySource, /const handleQueueReset = useCallback\(\(\) => \{[\s\S]*?setActiveIndex\(0\);/);
  assert.match(
    useShortsFeedSource,
    /useEffect\(\(\) => \{\s*if \(empty \|\| queueMode !== mode\) return;\s*const active = items\[activeIndex\];/
  );
  assert.match(useShortsFeedSource, /catch \{[\s\S]*?setLoadError\(true\);/);
  assert.match(shortsPageOnlySource, /短视频加载失败，请检查网络后重试/);
  assert.match(shortsPageOnlySource, /onClick=\{\(\) => void loadMore\(\)\}/);
  assert.doesNotMatch(videosDataSource, /\.catch\(\(\) => \(\{ items: \[\], total: 0/);
});

test("shorts empty library reuses the homepage empty visual", () => {
  assert.match(shortsPageOnlySource, /import \{ AdminEmptyVisual \} from "@\/admin\/AdminEmptyVisual";/);
  assert.match(
    shortsPageOnlySource,
    /function shortsEmptyText\(mode: ShortsFeedMode\): string \{[\s\S]*?case "liked":\s*return "还没有喜欢的视频";[\s\S]*?case "hot":\s*return "暂无最热视频";[\s\S]*?default:\s*return "当前库中没有视频";/
  );
  assert.match(
    shortsPageOnlySource,
    /\{empty && items\.length === 0 && \([\s\S]*?<AdminEmptyVisual[\s\S]*?variant="empty"[\s\S]*?text=\{shortsEmptyText\(mode\)\}[\s\S]*?className="shorts-empty__visual"/
  );
  assert.match(
    shortsPageOnlySource,
    /aria-label=\{muted \? "取消静音" : "静音"\}[\s\S]*?disabled=\{items\.length === 0\}/
  );
  assert.doesNotMatch(shortsPageOnlySource, /当前没有可播放的视频/);
  assert.match(
    shortsCssSource,
    /\.shorts-empty__visual \.admin-empty-visual__text\s*\{[^}]*color:\s*rgba\(255,\s*255,\s*255,\s*0\.72\);/
  );
});

test("shorts hidden overlay keeps only the concise confirmation", () => {
  assert.match(shortsOverlaysSource, /shorts-slide__hidden-title">已隐藏该视频/);
  assert.match(shortsCssSource, /\.shorts-slide__hidden-overlay\s*\{[\s\S]*?gap:\s*8px;/);
  assert.match(
    shortsOverlaysSource,
    /\{paused &&\s*!sourceState\?\.processing &&\s*!playbackFailure &&\s*isActive &&\s*!scrubbing &&\s*!isMarkedHidden && \(/
  );
  assert.doesNotMatch(
    shortsPageSource,
    /系统将不会再次在任何地方向您展示此视频|shorts-slide__hidden-desc/
  );
  assert.doesNotMatch(shortsCssSource, /\.shorts-slide__hidden-desc/);
});

test("shorts hide action uses a concise label and advances by stable feed key", () => {
  assert.match(shortsActionRailSource, /aria-label="隐藏"[\s\S]*?<ShortsHideIcon\b/);
  assert.doesNotMatch(shortsActionRailSource, /<span className="shorts-slide__action-count">隐藏<\/span>/);
  assert.doesNotMatch(shortsPageSource, /已选择不再展示，正在滑至下一首/);
  assert.match(
    shortsPageOnlySource,
    /const handleHideSuccess = useCallback\(\s*\(itemKey: string\) => \{[\s\S]*?element\.dataset\.feedKey === itemKey[\s\S]*?adjacentShortsSlide\(current \?\? null, 1\);\s*if \(nextSlide\) goToSlide\(nextSlide\);[\s\S]*?\},\s*\[goToSlide\]\s*\);/
  );
  assert.doesNotMatch(shortsPageOnlySource, /scrollIntoView/);
});

test("shorts creates and copies the existing one-time video share", () => {
  assert.match(shortsSlideSource, /copyExistingVideoShareURL,[\s\S]*?createAndCopyVideoShare/);
  assert.match(
    shortsSlideSource,
    /async function handleShareClick[\s\S]*?createAndCopyVideoShare\(item\.id\)[\s\S]*?pendingShareURLRef\.current = result\.url[\s\S]*?showHud\("请再次点击分享按钮"\)[\s\S]*?onShareCopied\(\)/
  );
  assert.match(
    shortsActionRailSource,
    /aria-label="分享"[\s\S]*?disabled=\{isSharing\}[\s\S]*?onClick=\{onShareClick\}[\s\S]*?<ShortsShareIcon\b/
  );
  assert.match(shortsSlideSource, /copyExistingVideoShareURL\(pendingShareURLRef\.current\)/);
  assert.match(shareClipboardSource, /navigator\.clipboard\?\.writeText/);
  assert.match(shareClipboardSource, /document\.execCommand\("copy"\)/);
  assert.match(videosDataSource, /`\/api\/video\/\$\{encodeURIComponent\(id\)\}\/share`/);
  assert.doesNotMatch(shortsPageSource, /\/shorts\/share|ShortsSharePage/);
});

test("shorts like action does not display a count", () => {
  assert.doesNotMatch(shortsPageSource, /shorts-slide__action-count/);
  assert.doesNotMatch(shortsPageSource, /function formatCount\(/);
  assert.doesNotMatch(shortsCssSource, /\.shorts-slide__action-count/);
});

test("shorts keeps buffered sources inside a four video window via unified player pool", () => {
  assert.match(shortsPageOnlySource, /const \[cacheableSourceIds, setCacheableSourceIds\] = useState<Set<string>>/);
  assert.match(mediaBufferSource, /const VIDEO_WINDOW_SIZE = 4;/);
  assert.doesNotMatch(shortsPageSource + mediaBufferSource, /VIDEO_WINDOW_BACKWARD_BIAS/);
  assert.match(shortsPageOnlySource, /const \[cacheWindowHighIndex, setCacheWindowHighIndex\] = useState\(-1\);/);
  assert.match(shortsPageOnlySource, /setCacheWindowHighIndex\(\(prev\) => Math\.max\(prev, activeIndex\)\);/);
  assert.match(mediaBufferSource, /function getVideoWindowBounds\(highestViewedIndex: number, itemCount: number\)/);
  assert.match(shortsPageOnlySource, /const videoWindow = getVideoWindowBounds\(cacheWindowHighIndex, items\.length\);/);
  assert.match(shortsPageOnlySource, /inCacheWindow: index >= videoWindow\.start && index <= videoWindow\.end,/);
  assert.match(shortsPlaybackSource, /if \(videoHasBufferedData\(video\)\) \{\s*onSourceCached\(item\.id\);/);
  assert.match(playerPoolSource, /pauseNonActive\(\)/);
  assert.match(playerPoolSource, /this\.attachCacheProbe\(entry, spec\.item\.id\);/);
});

test("shorts caps how many slides keep real content in the DOM", () => {
  assert.match(shortsPageOnlySource, /const SLIDE_CONTENT_WINDOW_RADIUS = 3;/);
  assert.match(
    shortsPageOnlySource,
    /const shouldRenderContent =\s*Math\.abs\(preloadOffset\) <= SLIDE_CONTENT_WINDOW_RADIUS \|\|\s*shouldMount \|\|\s*shouldRetainCached;/
  );
  assert.match(shortsPageOnlySource, /shouldRenderContent=\{shouldRenderContent\}/);

  const shellReturn =
    /if \(!shouldRenderContent\) \{\s*return \(\s*<article([\s\S]*?)\/>\s*\);\s*\}/.exec(
      shortsSlideSource
    );
  assert.ok(shellReturn, "out-of-window slides should render a bare shell");
  assert.match(shellReturn[1], /className="shorts-slide"/);
  assert.match(shellReturn[1], /data-shorts-slide=""/);
  assert.match(shellReturn[1], /data-index=\{index\}/);
  assert.doesNotMatch(shellReturn[1], /shorts-slide__bg/);
  assert.doesNotMatch(shellReturn[1], /shorts-slide__poster/);
  assert.doesNotMatch(shellReturn[1], /<video/);

  const slideTail = shortsSlideSource.slice(shortsSlideSource.indexOf("if (!shouldRenderContent) {"));
  assert.ok(slideTail.length > 0, "slide tail slice should be non-empty");
  assert.doesNotMatch(slideTail, /\buse[A-Z]\w*\(/);
});

test("long shorts sessions trim old shells without changing logical identity", () => {
  assert.match(shortsFeedSource, /export const MAX_SHORTS_QUEUE_ITEMS = 60;/);
  assert.match(shortsFeedSource, /export const SHORTS_QUEUE_KEEP_BEHIND = 20;/);
  assert.match(
    shortsPageOnlySource,
    /const removeCount = getShortsQueueTrimCount\(activeIndex, items\.length\);[\s\S]*?pendingQueueTrimRef\.current = \{\s*anchorKey: shortsQueueItemKey\(activeItem\),\s*activeIndex: nextActiveIndex,/
  );
  assert.match(shortsPageOnlySource, /observer\.unobserve\(slides\[idx\]\);/);
  assert.match(shortsPageOnlySource, /playerPoolRef\.current\?\.rebaseIndices\(removeCount\);/);
  assert.match(shortsPageOnlySource, /trimQueueBefore\(removeCount\);\s*setActiveIndex\(nextActiveIndex\);/);
  assert.match(shortsSlideSource, /data-feed-key=\{itemKey\}/);
  assert.match(useShortsFeedSource, /queueStartOffsetRef\.current \+= removeCount;/);
});

test("shorts reuses persistent pooled media elements across slides on iOS and desktop", () => {
  assert.match(shortsPageOnlySource, /const useIOSSharedVideo = shouldUseIOSSharedVideo\(\);/);
  assert.match(shortsPlatformSource, /function shouldUseIOSSharedVideo\(\)/);
  assert.match(shortsPlatformSource, /\\biPhone\\b\|\\biPad\\b\|\\biPod\\b/);
  assert.match(shortsPlatformSource, /navigator\.platform === "MacIntel" && navigator\.maxTouchPoints > 1/);
  assert.match(shortsPageOnlySource, /new ShortsPlayerPool\(\{/);
  assert.match(shortsPageOnlySource, /iosShared: useIOSSharedVideo,/);
  assert.match(shortsSlideSource, /className="shorts-slide__video-slot"/);
  assert.match(playerPoolSource, /document\.createElement\("video"\)/);
  assert.match(playerPoolSource, /slot\.appendChild\(active\.video\);/);
  assert.match(playerPoolSource, /video\.dataset\.shortsVideoId = item\.id;/);
  assert.match(shortsCssSource, /\.shorts-slide__video\s*\{[\s\S]*?z-index:\s*2;/);
  assert.match(shortsCssSource, /\.shorts-slide__video--ios-shared\s*\{[\s\S]*?z-index:\s*2;/);
});

test("iOS pool preloads the next video on standby, promotes on swipe, and keeps standby silent", () => {
  assert.match(playerPoolSource, /if \(this\.standbyPreloadDisabled\) return;/);
  assert.match(playerPoolSource, /const nextIndex = input\.activeIndex \+ input\.browseDirection;/);
  assert.match(playerPoolSource, /const preload = input\.activeReadyForPreload \? "auto" : "metadata";/);
  assert.match(playerPoolSource, /if \(standby\.video\.parentElement !== nextSlot\) \{\s*nextSlot\.appendChild\(standby\.video\);/);
  assert.match(
    playerPoolSource,
    /preloaded &&\s*preloaded\.index === activeIndex &&\s*preloaded\.video\.dataset\.shortsVideoId === item\.id/
  );
  assert.match(
    playerPoolSource,
    /video\.preload = preload;\s*video\.autoplay = false;\s*video\.removeAttribute\("autoplay"\);\s*applyVideoMutedState\(video, true\);/
  );
  assert.match(
    shortsPlatformSource,
    /export function isIOSStandbyPreloadDisabled\(\)[\s\S]*?get\("iosPreload"\) === "0"/
  );
  assert.match(shortsPageOnlySource, /const \[iosStandbyPreloadDisabled\] = useState\(isIOSStandbyPreloadDisabled\);/);
  assert.match(shortsPageOnlySource, /playerPoolRef\.current\?\.unlockStandbyAudio\(\);/);
  assert.match(
    playerPoolSource,
    /export function unlockVideoAudioPlayback\([\s\S]*?request = video\.play\(\);[\s\S]*?video\.pause\(\);/
  );
});

test("stale iOS play work cannot control a later shared source", () => {
  assert.match(shortsPlaybackSource, /let disposed = false;/);
  assert.match(shortsPlaybackSource, /disposed = true;/);
  assert.match(shortsPlaybackSource, /if \(retryTimer !== null\) window\.clearTimeout\(retryTimer\);/);
  assert.match(
    shortsPlaybackSource,
    /getVideoElement\(\) === video[\s\S]*?video\.dataset\.shortsVideoId === item\.id/
  );
  assert.match(
    shortsPlaybackSource,
    /const belongsToSlide = \(\) =>[\s\S]*?video\.dataset\.shortsVideoId === item\.id/
  );
});

test("iOS loops restart under app control and progress follows presented frames", () => {
  assert.match(shortsLoopWatchdogSource, /video\.loop = false;/);
  assert.match(shortsLoopWatchdogSource, /const loopRestartPendingRef = useRef\(false\);/);
  assert.match(shortsLoopWatchdogSource, /const handleIOSLoopEnded = \(\) => \{/);
  assert.match(shortsLoopWatchdogSource, /video\.addEventListener\("ended", handleIOSLoopEnded\);/);
  assert.match(
    shortsLoopWatchdogSource,
    /loopRestartPendingRef\.current = true;[\s\S]*?updateCurrentTime\(0\);[\s\S]*?scheduleBufferingIndicator\([\s\S]*?video\.currentTime = 0;/
  );
  assert.match(
    shortsLoopWatchdogSource,
    /const handleIOSLoopEnded = \(\) => \{[\s\S]*?if \(loopRestartPendingRef\.current\) \{\s*failRestart\(loopRestartAttemptRef\.current\);\s*return;/
  );
  assert.match(shortsLoopWatchdogSource, /const IOS_LOOP_FRAME_WATCHDOG_MS = \d+;/);
  assert.match(shortsLoopWatchdogSource, /const IOS_LOOP_RELOAD_TIMEOUT_MS = \d+;/);
  assert.match(shortsLoopWatchdogSource, /video\.requestVideoFrameCallback\(handlePresentedFrame\)/);
  assert.match(shortsLoopWatchdogSource, /const mediaTime = metadata\.mediaTime;/);
  assert.match(
    shortsLoopWatchdogSource,
    /loopRestartPendingRef\.current[\s\S]*?metadata\.presentationTime >= frameBarrier/
  );
  assert.match(shortsLoopWatchdogSource, /loopFrameBarrierRef\.current = performance\.now\(\);/);
  assert.match(shortsLoopWatchdogSource, /confirmPresentedPlayback\(mediaTime\);/);
  assert.match(shortsLoopWatchdogSource, /video\.cancelVideoFrameCallback\(frameCallbackId\);/);

  const playingStart = shortsPlaybackSource.indexOf("const handlePlaying = () => {");
  const playingEnd = shortsPlaybackSource.indexOf("const handleProgress = () => {", playingStart);
  assert.ok(playingStart >= 0 && playingEnd > playingStart);
  const playingBlock = shortsPlaybackSource.slice(playingStart, playingEnd);
  assert.match(playingBlock, /if \(usesIOSLoopControl\) \{\s*setPaused\(false\);\s*\} else \{\s*confirmPresentedPlayback\(\);\s*\}/);

  assert.match(
    readFileSync(new URL("../src/shorts/useShortsPlaybackPreferences.ts", import.meta.url), "utf8"),
    /video\.loop = !autoAdvance \|\| !canGoNext;/
  );
});

test("shorts buffering state survives stalled and self-heals on real progress", () => {
  const stalledStart = shortsPlaybackSource.indexOf("const handleStalled = () => {");
  const stalledEnd = shortsPlaybackSource.indexOf("const handleError = () => {", stalledStart);
  assert.ok(stalledStart >= 0 && stalledEnd > stalledStart);
  const stalledBlock = shortsPlaybackSource.slice(stalledStart, stalledEnd);
  assert.doesNotMatch(stalledBlock, /setIsBuffering\(true\)/);
  assert.doesNotMatch(stalledBlock, /hasStartedPlayingRef\.current = false/);
  assert.match(stalledBlock, /needsPriority\(\);/);

  const timeStart = shortsPlaybackSource.indexOf("const handleTime = () => {");
  const timeEnd = shortsPlaybackSource.indexOf("const handleWaiting = () => {", timeStart);
  assert.ok(timeStart >= 0 && timeEnd > timeStart);
  const timeBlock = shortsPlaybackSource.slice(timeStart, timeEnd);
  assert.match(timeBlock, /const mediaTimeAdvanced =/);
  assert.match(timeBlock, /confirmPresentedPlayback\(mediaTime\);/);

  const waitingStart = shortsPlaybackSource.indexOf("const handleWaiting = () => {");
  const waitingEnd = shortsPlaybackSource.indexOf("const handleCanPlay = () => {", waitingStart);
  assert.ok(waitingStart >= 0 && waitingEnd > waitingStart);
  const waitingBlock = shortsPlaybackSource.slice(waitingStart, waitingEnd);
  assert.match(waitingBlock, /scheduleBufferingIndicator\(/);
  assert.doesNotMatch(waitingBlock, /setIsBuffering\(true\)/);
  assert.match(waitingBlock, /hasStartedPlayingRef\.current/);
  assert.match(
    shortsPlaybackSource,
    /const scheduleBufferingIndicator = useCallback\([\s\S]*?SHORTS_BUFFERING_INDICATOR_DELAY_MS\)/
  );
});

test("iOS loop restart defers the buffering spinner instead of blinking every lap", () => {
  const endedStart = shortsLoopWatchdogSource.indexOf("const handleIOSLoopEnded = () => {");
  const endedEnd = shortsLoopWatchdogSource.indexOf("const retryRestartWhenReady", endedStart);
  assert.ok(endedStart >= 0 && endedEnd > endedStart);
  const endedBlock = shortsLoopWatchdogSource.slice(endedStart, endedEnd);
  assert.doesNotMatch(endedBlock, /setIsBuffering\(true\)/);
  assert.match(
    endedBlock,
    /scheduleBufferingIndicator\(\s*\(\) => canContinueRestart\(attempt\) && loopRestartAwaitingFrameRef\.current\s*\)/
  );

  const playStart = shortsLoopWatchdogSource.indexOf("const handleIOSLoopPlay = () => {");
  const playEnd = shortsLoopWatchdogSource.indexOf('video.addEventListener("ended"', playStart);
  assert.ok(playStart >= 0 && playEnd > playStart);
  const playBlock = shortsLoopWatchdogSource.slice(playStart, playEnd);
  assert.doesNotMatch(playBlock, /setIsBuffering\(true\)/);
  assert.match(playBlock, /scheduleBufferingIndicator\(/);
  assert.match(playBlock, /startFrameWatchdog\(attempt\);/);
});

test("the active slide never puts a CSS filter on the playing video", () => {
  const videoRule = /\.shorts-slide__video\s*\{([\s\S]*?)\}/.exec(shortsCssSource);
  assert.ok(videoRule, "video compositing rule should exist");
  assert.match(videoRule[1], /opacity:\s*1;/);
  assert.doesNotMatch(videoRule[1], /filter:|transition:/);
  assert.match(
    shortsCssSource,
    /\.shorts-page\.has-video-transition[\s\S]*?\.shorts-slide\[data-active="true"\][\s\S]*?\.shorts-slide__video/
  );
  assert.match(
    shortsPlatformSource,
    /isLegacyShortsVideoTransitionEnabled\(\)[\s\S]*?get\("shortsVideoTransition"\) ===\s*"1"/
  );
  assert.match(
    shortsCssSource,
    /\.shorts-slide\[data-active="true"\] \.shorts-slide__poster \{\s*filter: drop-shadow/
  );
});

test("shorts uses a server-preblurred texture instead of a viewport blur layer", () => {
  assert.match(shortsItemSource, /backgroundPoster\?: string;/);
  assert.match(
    shortsSlideSource,
    /backgroundImage: `url\(\$\{item\.backgroundPoster \|\| item\.poster\}\)`/
  );
  const backgroundRule = /\.shorts-slide__bg\s*\{([\s\S]*?)\}/.exec(shortsCssSource);
  assert.ok(backgroundRule, "shorts background rule should exist");
  assert.doesNotMatch(backgroundRule[1], /filter:\s*blur/);
  assert.match(
    shortsCssSource,
    /\.shorts-slide__bg::after\s*\{[\s\S]*?background:\s*rgb\(0 0 0 \/ 55%\);/
  );
});

test("shorts grants preload only after the active video really started", () => {
  assert.match(shortsPlaybackSource, /const hasStartedPlayingRef = useRef\(false\);/);
  assert.match(
    shortsPlaybackSource,
    /const confirmPresentedPlayback = useCallback\([\s\S]*?hasStartedPlayingRef\.current = true;/
  );
  assert.match(shortsPlaybackSource, /const handlePlaying = \(\) => \{[\s\S]*?confirmPresentedPlayback\(\);/);
  assert.match(
    shortsPlaybackSource,
    /if \(currentVideo\.paused \|\| currentVideo\.ended \|\| !hasStartedPlayingRef\.current\) \{\s*needsPriority\(\);/
  );
});

test("shorts sound toggle limits playback recovery to the iOS media path", () => {
  assert.match(playerPoolSource, /export function applyVideoMutedState/);
  assert.doesNotMatch(shortsPageSource, /onFirstPointer/);
  assert.doesNotMatch(shortsPageSource, /stopHeaderControlPropagation/);
  assert.match(playerPoolSource, /export function normalizeVideoPlaybackRate/);
  assert.match(playerPoolSource, /export function stabilizeVideoAfterAudioToggle/);
  assert.match(
    shortsPageOnlySource,
    /if \(!useIOSSharedVideo\) \{\s*applyVideoMutedState\(activeVideo, next\);\s*\} else \{[\s\S]*?normalizeVideoPlaybackRate\(activeVideo\);\s*applyVideoMutedState\(activeVideo, next\);[\s\S]*?activeVideo\.play\(\)\.catch[\s\S]*?stabilizeVideoAfterAudioToggle/
  );
  assert.match(shortsPageOnlySource, /playerPoolRef\.current\?\.getActiveVideo\(\) === activeVideo/);
  assert.match(playerPoolSource, /if \(shouldResume\(\) && video\.paused && !video\.ended\) \{/);
  assert.match(playerPoolSource, /for \(const delay of \[80, 240, 600\]\)/);
  assert.match(shortsPageOnlySource, /playerPoolRef\.current\?\.applyMuted\(muted\);/);
});

test("mobile shorts keeps system loudness while desktop exposes volume", () => {
  assert.match(
    shortsPageOnlySource,
    /<button[\s\S]*?className="shorts-header__icon-btn"[\s\S]*?aria-label=\{muted \? "取消静音" : "静音"\}[\s\S]*?handleMuteButtonClick\(\);/
  );
  assert.doesNotMatch(shortsPageOnlySource, /type="range"/);
  assert.match(shortsPageOnlySource, /volume=\{isDesktop && isActiveSlide \? volume : undefined\}/);
  assert.match(
    shortsPageOnlySource,
    /playerPoolRef\.current\?\.applyVolume\(isDesktop \? volume : undefined\);/
  );
  assert.doesNotMatch(shortsCssSource, /shorts-header__volume-slider|shorts-header__volume-group/);
});

test("Windows viewport resize keeps the current short aligned", () => {
  assert.match(shortsPageOnlySource, /const isWindowsShortsPlatform = isWindowsPlatform\(\);/);
  assert.match(
    shortsPlatformSource,
    /function isWindowsPlatform\(\) \{[\s\S]*?\/\^Win\/i\.test\(platform\) \|\| \/\\bWindows\\b\/i\.test\(ua\);/
  );
  assert.match(shortsPageOnlySource, /const viewportResizeAnchorIndexRef = useRef<number \| null>\(null\);/);
  assert.match(
    shortsPageOnlySource,
    /const handleViewportResize = \(\) => \{[\s\S]*?viewportResizeAnchorIndexRef\.current = activeIndexRef\.current;[\s\S]*?viewportResizeAnchorIndexRef\.current = null;\s*\}, 240\);/
  );
  assert.doesNotMatch(shortsPageOnlySource, /alignAnchoredSlide|root\.scrollTop = activeSlide\.offsetTop/);
  assert.match(shortsPageOnlySource, /window\.addEventListener\("resize", handleViewportResize\);/);
  assert.match(shortsPageOnlySource, /document\.addEventListener\("fullscreenchange", handleViewportResize\);/);
});

test("shorts sizes the preload gate by bitrate, not by a fixed second count", () => {
  assert.match(mediaBufferSource, /const ACTIVE_PRELOAD_BUFFER_BYTES = 4 \* 1024 \* 1024;/);
  assert.match(mediaBufferSource, /const ACTIVE_PRELOAD_MIN_BUFFER_SECONDS = 4;/);
  assert.match(mediaBufferSource, /const ACTIVE_PRELOAD_BUFFER_SECONDS = 12;/);
  assert.match(
    mediaBufferSource,
    /return clamp\(\s*ACTIVE_PRELOAD_BUFFER_BYTES \/ bytesPerSecond,\s*ACTIVE_PRELOAD_MIN_BUFFER_SECONDS,\s*ACTIVE_PRELOAD_BUFFER_SECONDS\s*\);/
  );
  assert.match(
    shortsPlaybackSource,
    /const preloadBufferSeconds = preloadBufferSecondsFor\(averageBytesPerSecond\(item\)\);\s*const preloadKeepSeconds = preloadKeepSecondsFor\(preloadBufferSeconds\);/
  );
  assert.match(
    shortsPlaybackSource,
    /if \(videoHasComfortableBuffer\(currentVideo, preloadBufferSeconds\)\) \{\s*readyForPreload\(\);\s*\} else if \(videoBufferIsCritical\(currentVideo, preloadKeepSeconds\)\) \{/
  );
  assert.match(shortsPlaybackSource, /preloadBufferSeconds,\s*preloadKeepSeconds,/);
  assert.match(shortsItemSource, /sizeBytes\?: number;/);
  assert.match(shortsItemSource, /durationSeconds\?: number;/);
  assert.match(shortsHudSource, /gate=\$\{preloadBufferSeconds\.toFixed\(1\)\}s rate=/);
});

test("shorts keeps per-swipe work off the queue length", () => {
  // 启用翻页器时跳过 IO，仅在回退模式增量 observe
  assert.match(shortsPageOnlySource, /if \(usePagerGestures\) return;/);
  assert.match(shortsPageOnlySource, /const observedSlidesRef = useRef<WeakSet<Element>>\(new WeakSet\(\)\);/);
  assert.match(shortsSlideSource, /^import \{ memo,/m);
  assert.match(shortsSlideSource, /function ShortsSlideImpl\(\{/);
  assert.match(shortsSlideSource, /export const ShortsSlide = memo\(ShortsSlideImpl\);/);

  for (const callback of [
    "handleActiveReadyForPreload",
    "handleActiveNeedsPriority",
    "handleSourceCached",
    "isVideoPausedByUser",
    "handleReactionChange",
    "getReactionState",
    "subscribeReactionState",
    "cancelDislikeAdvance",
    "showHud",
    "commitActiveIndex",
  ]) {
    const declared = new RegExp(
      `const ${callback} = useCallback\\((?:(?!\\n  const )[\\s\\S])*?\\[\\]\\s*\\);`
    );
    assert.match(shortsPageOnlySource, declared, `${callback} should be [] stable`);
  }

  // 活跃同步用 layout effect（绘制前就位），备用预载用普通 effect（不阻挡切屏帧）。
  assert.match(shortsPageOnlySource, /useLayoutEffect\(\(\) => \{\s*playerPoolRef\.current\?\.syncActive\(/);
  assert.match(shortsPageOnlySource, /useEffect\(\(\) => \{\s*playerPoolRef\.current\?\.syncStandby\(/);
  assert.match(playerPoolSource, /warmStandbyFirstFrame\(/);
  assert.match(shortsPageOnlySource, /const browseDirectionRef = useRef<-1 \| 1>\(1\);/);
});

test("shorts navigation applies the fullscreen entry policy and exits before explicit route changes", () => {
  const mainNavSource = readFileSync(new URL("../src/components/MainNav.tsx", import.meta.url), "utf8");
  assert.match(mainNavSource, /requestShortsFullscreenOnEntry\(\)/);
  assert.doesNotMatch(mainNavSource, /\brequestShortsFullscreen\(\)/);
  assert.match(
    shortsPageOnlySource,
    /<Link\s*to="\/"[\s\S]*?className="shorts-header__back"[\s\S]*?onClick=\{handleBackToHomeClick\}/
  );
  assert.doesNotMatch(shortsPageSource, /shorts-slide__title-link/);
  assert.match(shortsActionRailSource, /<Link\s+to=\{detailPath\}\s+className="shorts-drive-badge"/);
});

test("shorts page offers native fullscreen only when the browser supports it", () => {
  assert.match(shortsPageOnlySource, /const activeIndexRef = useRef\(0\)/);
  assert.match(shortsCssSource, /\.shorts-page \{[\s\S]*height:\s*100svh/);
  assert.match(shortsPageOnlySource, /html\.style\.overflow = "hidden"/);
  assert.match(shortsPageOnlySource, /body\.style\.overflow = "hidden"/);
  assert.match(shortsPageOnlySource, /body\.style\.background = "#000"/);
  assert.doesNotMatch(shortsPageOnlySource, /Minimize/);
  assert.match(shortsPageOnlySource, /fullscreenSupported && !isFullscreen && \(/);
  assert.match(shortsPageOnlySource, /aria-label="进入全屏"/);
  assert.doesNotMatch(shortsPageOnlySource, /e\.key === "f"/);
});
