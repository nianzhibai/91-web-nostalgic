import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTIVE_PRELOAD_BUFFER_BYTES,
  ACTIVE_PRELOAD_BUFFER_SECONDS,
  ACTIVE_PRELOAD_KEEP_SECONDS,
  ACTIVE_PRELOAD_MIN_BUFFER_SECONDS,
  ACTIVE_PRELOAD_MIN_KEEP_SECONDS,
  bufferedAheadSeconds,
  planSlideMedia,
  preloadBufferSecondsFor,
  preloadKeepSecondsFor,
  videoBufferIsCritical,
  videoBufferedToEnd,
  videoHasComfortableBuffer,
  type BufferedMediaProbe,
} from "../src/shorts/mediaBuffer";

function probe(input: {
  currentTime?: number;
  duration?: number;
  readyState?: number;
  ranges?: Array<[number, number]>;
}): BufferedMediaProbe {
  const ranges = input.ranges ?? [];
  return {
    currentTime: input.currentTime ?? 0,
    duration: input.duration ?? 600,
    readyState: input.readyState ?? 4,
    buffered: {
      length: ranges.length,
      start: (index) => ranges[index][0],
      end: (index) => ranges[index][1],
    },
  };
}

test("bufferedAheadSeconds measures the range containing the playhead", () => {
  assert.equal(
    bufferedAheadSeconds(probe({ currentTime: 10, ranges: [[0, 25]] })),
    15
  );
  assert.equal(
    bufferedAheadSeconds(
      probe({ currentTime: 10, ranges: [[0, 5], [20, 30]] })
    ),
    0
  );
  // A small gap before the next range is tolerated.
  assert.equal(
    bufferedAheadSeconds(probe({ currentTime: 10, ranges: [[10.2, 22]] })),
    12
  );
  assert.equal(bufferedAheadSeconds(probe({ ranges: [] })), 0);
});

test("comfortable buffer needs the high watermark or buffered-to-end", () => {
  assert.equal(
    videoHasComfortableBuffer(
      probe({ currentTime: 0, readyState: 2, ranges: [[0, 60]] })
    ),
    false
  );
  assert.equal(
    videoHasComfortableBuffer(
      probe({ currentTime: 10, ranges: [[0, 10 + ACTIVE_PRELOAD_BUFFER_SECONDS]] })
    ),
    true
  );
  assert.equal(
    videoHasComfortableBuffer(probe({ currentTime: 10, ranges: [[0, 21]] })),
    false
  );
  // A fully buffered tail can be shorter than the high watermark.
  const nearEnd = probe({ currentTime: 25, duration: 30, ranges: [[0, 30]] });
  assert.equal(videoBufferedToEnd(nearEnd), true);
  assert.equal(videoHasComfortableBuffer(nearEnd), true);
});

test("watermarks form a hysteresis band that holds the current grant", () => {
  const between = probe({ currentTime: 10, ranges: [[0, 18]] });
  assert.equal(videoHasComfortableBuffer(between), false);
  assert.equal(videoBufferIsCritical(between), false);
  assert.equal(videoBufferIsCritical(probe({ currentTime: 10, ranges: [[0, 11]] })), true);
});

test("preload gate converts a byte budget into per-video seconds", () => {
  assert.equal(preloadBufferSecondsFor(0), ACTIVE_PRELOAD_BUFFER_SECONDS);
  const boundary = ACTIVE_PRELOAD_BUFFER_BYTES / ACTIVE_PRELOAD_BUFFER_SECONDS;
  assert.equal(preloadBufferSecondsFor(boundary), ACTIVE_PRELOAD_BUFFER_SECONDS);
  const highRate = boundary * 2;
  assert.equal(preloadBufferSecondsFor(highRate), ACTIVE_PRELOAD_BUFFER_SECONDS / 2);
  assert.equal(
    preloadBufferSecondsFor(boundary * 1000),
    ACTIVE_PRELOAD_MIN_BUFFER_SECONDS
  );
});

test("keep watermark scales with the gate and never closes the band", () => {
  assert.equal(
    preloadKeepSecondsFor(ACTIVE_PRELOAD_BUFFER_SECONDS),
    ACTIVE_PRELOAD_KEEP_SECONDS
  );
  for (const rate of [0, 1e5, 5e5, 1e6, 5e6, 1e9]) {
    const gate = preloadBufferSecondsFor(rate);
    const keep = preloadKeepSecondsFor(gate);
    assert.ok(keep >= ACTIVE_PRELOAD_MIN_KEEP_SECONDS, `keep floor at rate=${rate}`);
    assert.ok(keep < gate, `keep ${keep} must stay below gate ${gate} at rate=${rate}`);
  }
});

function plan(overrides: Partial<Parameters<typeof planSlideMedia>[0]> = {}) {
  return planSlideMedia({
    offset: 0,
    inCacheWindow: false,
    activeReadyForPreload: false,
    cached: false,
    hasPlaybackUrl: false,
    usesSharedVideo: false,
    ...overrides,
  });
}

test("the next video is always prepared and full preloading waits for the active buffer", () => {
  assert.deepEqual(plan({ offset: 0 }), {
    shouldMount: true, shouldLoad: true, shouldEagerLoad: true, shouldRetainCached: false,
  });
  assert.deepEqual(plan({ offset: 1 }), {
    shouldMount: true, shouldLoad: true, shouldEagerLoad: false, shouldRetainCached: false,
  });
  assert.equal(plan({ offset: 2 }).shouldMount, false);
  assert.equal(plan({ offset: 1, activeReadyForPreload: true }).shouldEagerLoad, true);
  assert.equal(plan({ offset: 2, activeReadyForPreload: true }).shouldEagerLoad, true);
  assert.equal(plan({ offset: 3, activeReadyForPreload: true }).shouldMount, false);
  assert.equal(
    plan({ offset: 2, activeReadyForPreload: true, hasPlaybackUrl: true }).shouldLoad,
    false
  );
});

test("revoking the preload grant downgrades buffered videos ahead instead of unmounting them", () => {
  const granted = plan({ offset: 2, activeReadyForPreload: true, cached: true });
  const revoked = plan({ offset: 2, activeReadyForPreload: false, cached: true });
  assert.equal(granted.shouldEagerLoad, true);
  assert.deepEqual(revoked, {
    shouldMount: true, shouldLoad: true, shouldEagerLoad: false, shouldRetainCached: true,
  });
  assert.equal(plan({ offset: 2, cached: false }).shouldMount, false);
  assert.equal(plan({ offset: 3, cached: true }).shouldMount, false);
});

test("buffered videos in the cache window keep their source for swiping back and forth", () => {
  assert.deepEqual(plan({ offset: -2, inCacheWindow: true, cached: true }), {
    shouldMount: true, shouldLoad: true, shouldEagerLoad: false, shouldRetainCached: true,
  });
  assert.deepEqual(plan({ offset: -2, inCacheWindow: true }), {
    shouldMount: true, shouldLoad: false, shouldEagerLoad: false, shouldRetainCached: false,
  });
});

test("the iOS shared-video branch only gives the active slide its own media", () => {
  for (const offset of [-1, 1, 2]) {
    assert.deepEqual(
      plan({ offset, usesSharedVideo: true, inCacheWindow: true, cached: true, activeReadyForPreload: true }),
      { shouldMount: false, shouldLoad: false, shouldEagerLoad: false, shouldRetainCached: false }
    );
  }
  assert.equal(plan({ usesSharedVideo: true }).shouldLoad, true);
});
