import assert from "node:assert/strict";
import test from "node:test";
import type { AdminLogEntry } from "../src/admin/api.ts";
import {
  mergeRuntimeLogEntries,
  mergeRuntimeLogSnapshot,
} from "../src/admin/useRuntimeLogs.ts";

test("admin log buffering merges live entries and tracks pagination bounds", () => {
  const entry = (id: number): AdminLogEntry => ({
    id,
    timestamp: "2026-08-02T00:00:00Z",
    source: "app",
    level: "info",
    message: `entry-${id}`,
  });

  assert.deepEqual(
    mergeRuntimeLogEntries([entry(1), entry(2)], [entry(2), entry(3)], 3).map((item) => item.id),
    [1, 2, 3]
  );
  assert.deepEqual(
    mergeRuntimeLogEntries([entry(1), entry(2)], [entry(3), entry(4)], 3).map((item) => item.id),
    [2, 3, 4]
  );

  const merged = mergeRuntimeLogSnapshot(
    { entries: [entry(1), entry(2)], hasMore: false, nextBefore: 1, nextAfter: 2 },
    [entry(2), entry(3)]
  );
  assert.deepEqual(merged.entries.map((item) => item.id), [1, 2, 3]);
  assert.equal(merged.nextBefore, 1);
  assert.equal(merged.nextAfter, 3);
});
