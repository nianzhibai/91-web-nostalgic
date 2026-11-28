import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateGestureSeekTarget,
  formatGestureSeekDelta,
  getPlayerGesturePoint,
  isEdgeBackTouch,
  shouldCommitGestureSeek,
  type PlayerGestureFrame,
} from "../src/lib/playerGestures";

const portrait: PlayerGestureFrame = {
  left: 20,
  top: 80,
  width: 390,
  height: 844,
  rotated: false,
};

test("gesture coordinates are relative to the player, including page offsets", () => {
  assert.deepEqual(getPlayerGesturePoint({ clientX: 120, clientY: 280 }, portrait), {
    x: 100, y: 200, width: 390, height: 844,
  });
});

test("CSS rotation swaps the axes and reverses the local vertical axis", () => {
  const frame = { ...portrait, rotated: true };
  assert.deepEqual(getPlayerGesturePoint({ clientX: 410, clientY: 80 }, frame), {
    x: 0, y: 0, width: 844, height: 390,
  });
  assert.deepEqual(getPlayerGesturePoint({ clientX: 20, clientY: 924 }, frame), {
    x: 844, y: 390, width: 844, height: 390,
  });
});

test("upward swipes on either side remain vertical after CSS rotation", () => {
  const frame = { ...portrait, rotated: true };
  for (const sideRatio of [0.2, 0.8]) {
    const clientY = frame.top + frame.height * sideRatio;
    const start = getPlayerGesturePoint({ clientX: 120, clientY }, frame);
    const end = getPlayerGesturePoint({ clientX: 220, clientY }, frame);
    assert.equal(start.x < start.width / 2, sideRatio < 0.5);
    assert.equal(end.x - start.x, 0);
    assert.equal(end.y - start.y, -100);
    assert.equal((start.y - end.y) / start.height, 100 / 390);
  }
});

test("horizontal seeks use the displayed player width after CSS rotation", () => {
  const frame = { ...portrait, rotated: true };
  const start = getPlayerGesturePoint({ clientX: 200, clientY: 200 }, frame);
  const end = getPlayerGesturePoint({ clientX: 200, clientY: 411 }, frame);
  assert.equal(end.y - start.y, 0);
  assert.equal((end.x - start.x) / start.width, 0.25);
});

test("native landscape keeps screen axes without applying another rotation", () => {
  const frame = { ...portrait, width: 844, height: 390 };
  const start = getPlayerGesturePoint({ clientX: 700, clientY: 300 }, frame);
  const end = getPlayerGesturePoint({ clientX: 700, clientY: 200 }, frame);
  assert.ok(start.x > start.width / 2);
  assert.equal(end.x - start.x, 0);
  assert.equal((start.y - end.y) / start.height, 100 / 390);
});

test("gesture coordinates continue beyond the player without clamping movement", () => {
  assert.equal(getPlayerGesturePoint({ clientX: 0, clientY: 60 }, portrait).y, -20);
  assert.equal(getPlayerGesturePoint({ clientX: 430, clientY: 100 }, {
    ...portrait, rotated: true,
  }).y, -20);
});

test("edge back guard ignores touches near screen edges", () => {
  assert.equal(isEdgeBackTouch(12, 390), true);
  assert.equal(isEdgeBackTouch(24, 390), true);
  assert.equal(isEdgeBackTouch(370, 390), true);
  assert.equal(isEdgeBackTouch(25, 390), false);
  assert.equal(isEdgeBackTouch(195, 390), false);
});

test("gesture seek caps full-width travel for long videos and preserves full span for short clips", () => {
  // 1-hour video in portrait: full-width drag advances by 120s instead of 3600s.
  assert.equal(
    calculateGestureSeekTarget({ startTime: 300, dx: 390, width: 390, duration: 3600 }),
    420
  );
  // 1-hour video in landscape: full-width drag advances by 180s.
  assert.equal(
    calculateGestureSeekTarget({ startTime: 300, dx: 844, width: 844, duration: 3600 }),
    480
  );
  // 40-second short video: full-width drag spans the full 40s duration and clamps cleanly.
  assert.equal(
    calculateGestureSeekTarget({ startTime: 10, dx: 195, width: 390, duration: 40 }),
    30
  );
  assert.equal(
    calculateGestureSeekTarget({ startTime: 10, dx: -390, width: 390, duration: 40 }),
    0
  );
});

test("gesture seek skips negligible drags back near start and formats signed deltas", () => {
  assert.equal(shouldCommitGestureSeek(100, 100.4), false);
  assert.equal(shouldCommitGestureSeek(100, 99.2), false);
  assert.equal(shouldCommitGestureSeek(100, 101), true);
  assert.equal(shouldCommitGestureSeek(100, 98.5), true);

  assert.equal(formatGestureSeekDelta(0.2), "0s");
  assert.equal(formatGestureSeekDelta(15.2), "+15s");
  assert.equal(formatGestureSeekDelta(-8.4), "-8s");
  assert.equal(formatGestureSeekDelta(95), "+01:35");
  assert.equal(formatGestureSeekDelta(-125), "-02:05");
});
