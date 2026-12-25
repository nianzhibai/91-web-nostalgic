import assert from "node:assert/strict";
import test from "node:test";
import { resolveAdminScrollTarget } from "../src/admin/adminScrollRestoration";

function scrollTarget(from: string, to: string, storedScrollTop?: number) {
  const pathname = "/admin/drives";
  return resolveAdminScrollTarget({
    previousRoute: { key: "previous", pathname, search: from },
    nextPathname: pathname,
    nextSearch: to,
    storedScrollTop,
    currentScrollTop: 640,
  });
}

test("a new drive or a return to the list starts at the top", () => {
  assert.equal(scrollTarget("", "?drive=first"), 0);
  assert.equal(scrollTarget("?drive=first", "?drive=second"), 0);
  assert.equal(scrollTarget("?drive=first", ""), 0);
});

test("filters preserve the position within the same list or detail page", () => {
  assert.equal(scrollTarget("", "?filter=active"), 640);
  assert.equal(scrollTarget("?drive=first%20drive", "?drive=first+drive&filter=active"), 640);
});

test("a saved position takes precedence over both filter and drive changes", () => {
  assert.equal(scrollTarget("", "?filter=active", 0), 0);
  assert.equal(scrollTarget("", "?drive=first", 180), 180);
});
