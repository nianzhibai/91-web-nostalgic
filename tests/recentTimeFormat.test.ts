import assert from "node:assert/strict";
import test from "node:test";

import { formatRecentTime } from "../src/lib/format.ts";

const now = new Date(2026, 11, 10, 12, 0, 0);
const at = (...parts: [number, number, number, number, number]) => new Date(...parts).toISOString();

test("formats recent activity times relative to now", () => {
  assert.equal(formatRecentTime(at(2026, 11, 10, 11, 59), now), "1 分钟前");
  assert.equal(formatRecentTime(new Date(now.getTime() - 20_000).toISOString(), now), "刚刚");
  assert.equal(formatRecentTime(at(2026, 11, 10, 9, 0), now), "3 小时前");
  assert.equal(formatRecentTime(at(2026, 11, 10, 1, 58), now), "今天 01:58");
  assert.equal(formatRecentTime(at(2026, 11, 9, 23, 5), now), "昨天 23:05");
  assert.equal(formatRecentTime(at(2026, 10, 3, 8, 7), now), "11/03 08:07");
  assert.equal(formatRecentTime(at(2025, 11, 8, 8, 7), now), "2025/12/08");
});

test("returns an empty label for missing dates", () => {
  assert.equal(formatRecentTime(undefined, now), "");
  assert.equal(formatRecentTime("0001-01-01T00:00:00Z", now), "");
  assert.equal(formatRecentTime("not a date", now), "");
});
