import assert from "node:assert/strict";
import test from "node:test";

import {
  adminVideosSourceFilter,
  readAdminVideosSourceKey,
  withAdminVideosSourceKey,
} from "../src/admin/videosSearchParams.ts";

test("admin video sources use typed URL keys without colliding drive and crawler ids", () => {
  assert.equal(readAdminVideosSourceKey(new URLSearchParams()), "all");
  assert.equal(
    readAdminVideosSourceKey(new URLSearchParams("source=drive%3Ashared")),
    "drive:shared"
  );
  assert.equal(
    readAdminVideosSourceKey(new URLSearchParams("source=crawler%3Ashared")),
    "crawler:shared"
  );
  assert.equal(readAdminVideosSourceKey(new URLSearchParams("source=drive%3A")), "all");
  assert.equal(readAdminVideosSourceKey(new URLSearchParams("source=unknown%3Aid")), "all");

  assert.deepEqual(adminVideosSourceFilter("drive:shared"), {
    driveId: "shared",
    crawlerId: "",
    sourceKind: "",
  });
  assert.deepEqual(adminVideosSourceFilter("crawler:shared"), {
    driveId: "",
    crawlerId: "shared",
    sourceKind: "",
  });
});

test("Telegram source remains distinct from storage and survives URL round trips", () => {
  const params = withAdminVideosSourceKey(new URLSearchParams("page=2"), "telegram");
  assert.equal(readAdminVideosSourceKey(params), "telegram");
  assert.deepEqual(adminVideosSourceFilter("telegram"), {
    driveId: "", crawlerId: "", sourceKind: "telegram",
  });
  assert.deepEqual(adminVideosSourceFilter("drive:telegram"), {
    driveId: "telegram", crawlerId: "", sourceKind: "",
  });
  assert.equal(withAdminVideosSourceKey(params, "all").has("source"), false);
});
