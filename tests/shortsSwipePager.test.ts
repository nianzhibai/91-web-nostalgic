import assert from "node:assert/strict";
import test from "node:test";
import {
  SHORTS_PAGER_FLICK_MS,
  SHORTS_PAGER_COMMIT_RATIO,
  SHORTS_PAGER_COMMIT_SETTLE_MS,
  SHORTS_PAGER_EDGE_LIMIT_RATIO,
  SHORTS_PAGER_FLICK_VELOCITY_PX_PER_MS,
  SHORTS_PAGER_MAX_BOUNCE_MS,
  SHORTS_PAGER_MIN_COMMIT_PX,
  SHORTS_PAGER_MIN_SETTLE_MS,
  SHORTS_PAGER_VELOCITY_WINDOW_MS,
  computeShortsPagerVelocity,
  findNearestShortsSlideIndex,
  applyShortsPagerEdgeResistance,
  parseTranslateY,
  resolveShortsPagerSettleDuration,
  resolveShortsPagerTargetIndex,
} from "../src/shorts/useShortsSwipePager";
import {
  INITIAL_SHORTS_WHEEL_STATE,
  SHORTS_WHEEL_GESTURE_GAP_MS,
  resolveShortsWheelStep,
} from "../src/shorts/wheelGesture";

const VIEWPORT = 900;

function release(overrides: {
  deltaY: number;
  elapsedMs: number;
  velocityPxPerMs?: number;
  anchorIndex?: number;
  slideCount?: number;
}) {
  return resolveShortsPagerTargetIndex({
    deltaY: overrides.deltaY,
    elapsedMs: overrides.elapsedMs,
    velocityPxPerMs: overrides.velocityPxPerMs ?? 0,
    viewportHeight: VIEWPORT,
    anchorIndex: overrides.anchorIndex ?? 5,
    slideCount: overrides.slideCount ?? 20,
  });
}

test("tiny swipes never switch videos, however fast they are", () => {
  assert.equal(release({ deltaY: 1 - SHORTS_PAGER_MIN_COMMIT_PX, elapsedMs: 10 }), 5);
  assert.equal(release({ deltaY: -SHORTS_PAGER_MIN_COMMIT_PX, elapsedMs: 10 }), 6);
});

test("slow swipes commit only past the distance threshold", () => {
  const past = -(VIEWPORT * SHORTS_PAGER_COMMIT_RATIO) - 1;
  assert.equal(release({ deltaY: past, elapsedMs: 5_000 }), 6);
  assert.equal(release({ deltaY: -past, elapsedMs: 5_000 }), 4);
  assert.equal(release({ deltaY: -VIEWPORT * SHORTS_PAGER_COMMIT_RATIO, elapsedMs: 5_000 }), 5);
  assert.equal(release({ deltaY: -VIEWPORT * SHORTS_PAGER_COMMIT_RATIO, elapsedMs: 100 }), 6);
});

test("mid-range swipes fall back to how fast the finger left the screen", () => {
  assert.equal(release({ deltaY: -60, elapsedMs: SHORTS_PAGER_FLICK_MS - 1 }), 6);
  assert.equal(release({ deltaY: 60, elapsedMs: SHORTS_PAGER_FLICK_MS - 1 }), 4);
  assert.equal(release({ deltaY: -60, elapsedMs: SHORTS_PAGER_FLICK_MS }), 5);
});

test("a gesture never skips a video, and never runs off either end", () => {
  assert.equal(release({ deltaY: -VIEWPORT * 3, elapsedMs: 20 }), 6);
  assert.equal(release({ deltaY: 400, elapsedMs: 20, anchorIndex: 0 }), 0);
  assert.equal(
    release({ deltaY: -400, elapsedMs: 20, anchorIndex: 19, slideCount: 20 }),
    19
  );
});

test("a late flick must match the direction of the drag to commit", () => {
  const fast = -SHORTS_PAGER_FLICK_VELOCITY_PX_PER_MS;
  assert.equal(release({ deltaY: -60, elapsedMs: 900, velocityPxPerMs: fast }), 6);
  assert.equal(release({ deltaY: 60, elapsedMs: 900, velocityPxPerMs: -fast }), 4);
  assert.equal(
    release({ deltaY: -60, elapsedMs: 900, velocityPxPerMs: fast * 0.99 }),
    5
  );
  assert.equal(release({ deltaY: -60, elapsedMs: 900, velocityPxPerMs: -fast }), 5);
  assert.equal(release({ deltaY: 1 - SHORTS_PAGER_MIN_COMMIT_PX, elapsedMs: 900, velocityPxPerMs: fast * 10 }), 5);
});

test("bouncing back scales with distance and is always quicker than a switch", () => {
  const near = resolveShortsPagerSettleDuration({
    remainingPx: 30,
    viewportHeight: VIEWPORT,
    committed: false,
  });
  const far = resolveShortsPagerSettleDuration({
    remainingPx: VIEWPORT / 2,
    viewportHeight: VIEWPORT,
    committed: false,
  });
  assert.ok(near >= SHORTS_PAGER_MIN_SETTLE_MS);
  assert.ok(near < far);
  assert.equal(far, SHORTS_PAGER_MAX_BOUNCE_MS);
  assert.ok(far < SHORTS_PAGER_COMMIT_SETTLE_MS);
});

test("the ends give a little instead of freezing solid", () => {
  const bounds = { min: -900, max: 0, viewportHeight: VIEWPORT };
  assert.equal(applyShortsPagerEdgeResistance({ value: -450, ...bounds }), -450);
  const pulled = applyShortsPagerEdgeResistance({ value: 100, ...bounds });
  assert.ok(pulled > 0 && pulled < 100);
  const pushed = applyShortsPagerEdgeResistance({ value: -1_000, ...bounds });
  assert.ok(pushed < -900 && pushed > -1_000);
  const limit = VIEWPORT * SHORTS_PAGER_EDGE_LIMIT_RATIO;
  assert.equal(applyShortsPagerEdgeResistance({ value: 99_999, ...bounds }), limit);
  assert.equal(
    applyShortsPagerEdgeResistance({ value: -99_999, ...bounds }),
    -900 - limit
  );
});

test("the live track offset is readable from both inline and computed values", () => {
  assert.equal(parseTranslateY("translate3d(0, -240px, 0)"), -240);
  assert.equal(parseTranslateY("matrix(1, 0, 0, 1, 0, -123.5)"), -123.5);
  assert.equal(
    parseTranslateY("matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -88, 0, 1)"),
    -88
  );
  assert.equal(parseTranslateY("matrix(1, 0, 0, 1, 0, abc)"), 0);
});

test("release speed comes from the recent sample window, not the whole gesture", () => {
  const start = 1_000;
  const velocity = computeShortsPagerVelocity([
    { y: 400, t: start },
    { y: 400, t: start + SHORTS_PAGER_VELOCITY_WINDOW_MS + 50 },
    { y: 200, t: start + SHORTS_PAGER_VELOCITY_WINDOW_MS + 150 },
  ]);
  assert.equal(velocity, -2);
  assert.equal(
    computeShortsPagerVelocity([
      { y: 10, t: 5 },
      { y: 90, t: 5 },
    ]),
    0
  );
});

test("the anchor slide is the one the viewport is closest to", () => {
  const tops = [0, 900, 1800, 2700];
  assert.equal(findNearestShortsSlideIndex(tops, 0), 0);
  assert.equal(findNearestShortsSlideIndex(tops, 449), 0);
  assert.equal(findNearestShortsSlideIndex(tops, 451), 1);
  assert.equal(findNearestShortsSlideIndex(tops, 2_700), 3);
  assert.equal(findNearestShortsSlideIndex(tops, 450), 0);
  assert.equal(findNearestShortsSlideIndex([], 100), -1);
});

function wheelRun(events: Array<{ delta: number; at: number; canStep?: boolean }>) {
  let state = INITIAL_SHORTS_WHEEL_STATE;
  const steps: number[] = [];
  for (const event of events) {
    const decision = resolveShortsWheelStep({
      state,
      deltaPx: event.delta,
      now: event.at,
      canStep: event.canStep ?? true,
    });
    state = decision.state;
    if (decision.step !== 0) steps.push(decision.step);
  }
  return steps;
}

test("a pause between wheel events starts a new gesture", () => {
  const gap = SHORTS_WHEEL_GESTURE_GAP_MS;
  assert.deepEqual(
    wheelRun([
      { delta: 100, at: 0 },
      { delta: 100, at: gap - 1 },
      { delta: 100, at: gap - 1 + gap },
    ]),
    [1, 1]
  );
});

test("reversing direction during the transition does not double back or queue a step", () => {
  assert.deepEqual(
    wheelRun([
      { delta: 100, at: 0 },
      { delta: -100, at: 10, canStep: false },
      { delta: -100, at: 20 },
    ]),
    [1]
  );
});

test("light trackpad swipes respond while tiny direction changes do not accumulate", () => {
  assert.deepEqual(wheelRun([{ delta: 12, at: 0 }, { delta: 14, at: 16 }]), [1]);
  assert.deepEqual(wheelRun([
    { delta: 15, at: 0 }, { delta: -12, at: 16 }, { delta: 15, at: 32 },
  ]), []);
});

test("decaying inertia and an isolated spike never renew a consumed gesture", () => {
  assert.deepEqual(wheelRun([
    { delta: 100, at: 0 }, { delta: 60, at: 40 }, { delta: 30, at: 80 },
    { delta: 10, at: 120 }, { delta: 3, at: 160 }, { delta: 20, at: 200 },
    { delta: 2, at: 216 }, { delta: 1, at: 232 },
  ]), [1]);
  assert.deepEqual(wheelRun([
    { delta: 100, at: 0 }, { delta: 40, at: 40 }, { delta: -1, at: 80 },
    { delta: 30, at: 96 }, { delta: 25, at: 112 },
  ]), [1], "a tiny reverse wobble must not unlock the original inertia tail");
});

test("renewal requires sustained acceleration within a short sampling window", () => {
  assert.deepEqual(wheelRun([
    { delta: 100, at: 0 }, { delta: 8, at: 16 },
    { delta: 3, at: 32 }, { delta: 2, at: 48 },
    { delta: 12, at: 64 }, { delta: 14, at: 80 },
  ]), [1, 1]);
  assert.deepEqual(wheelRun([
    { delta: 100, at: 0 }, { delta: 8, at: 16 },
    { delta: 3, at: 32 }, { delta: 2, at: 48 },
    { delta: 12, at: 64 }, { delta: 14, at: 184 },
  ]), [1]);
});
