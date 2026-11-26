import assert from "node:assert/strict";
import test from "node:test";
import {
  SHORTS_VIEW_MIN_SECONDS,
  SHORTS_VIEW_SHORT_CLIP_FLOOR_SECONDS,
  computeShortsViewThresholdSeconds,
} from "../src/shorts/useShortsViewTracker";

test("shorts view threshold requires 3 seconds for normal clips and scales down cleanly for short clips", () => {
  assert.equal(computeShortsViewThresholdSeconds(60), SHORTS_VIEW_MIN_SECONDS);
  assert.equal(computeShortsViewThresholdSeconds(10), SHORTS_VIEW_MIN_SECONDS);
  assert.equal(computeShortsViewThresholdSeconds(5), 1.5);
  assert.equal(computeShortsViewThresholdSeconds(2), SHORTS_VIEW_SHORT_CLIP_FLOOR_SECONDS);
  assert.equal(computeShortsViewThresholdSeconds(0), SHORTS_VIEW_MIN_SECONDS);
  assert.equal(computeShortsViewThresholdSeconds(Number.NaN), SHORTS_VIEW_MIN_SECONDS);
});
