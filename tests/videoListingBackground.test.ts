import assert from "node:assert/strict";
import test from "node:test";
import type { Location } from "react-router";
import {
  continueVideoDetailNavigationState,
  createVideoDetailNavigationState,
  readVideoListingBackground,
} from "../src/lib/videoListingBackground.ts";

const listingLocation: Location = {
  pathname: "/list",
  search: "?tag=剧情&sort=latest",
  hash: "",
  state: { source: "test" },
  key: "listing-history-key",
};

test("video detail navigation retains one same-document listing location", () => {
  const state = createVideoDetailNavigationState(
    "/list?tag=剧情&sort=latest",
    listingLocation
  );

  assert.equal(state.from, "/list?tag=剧情&sort=latest");
  assert.deepEqual(readVideoListingBackground(state), listingLocation);

  const continued = continueVideoDetailNavigationState("/list", state);
  assert.deepEqual(
    readVideoListingBackground(continued),
    listingLocation,
    "recommendation and collection navigation keep the original listing"
  );
});

test("shorts and malformed history state cannot be retained as listing backgrounds", () => {
  const unrelated: Location = {
    ...listingLocation,
    pathname: "/shorts",
    key: "shorts-history-key",
  };
  const state = createVideoDetailNavigationState("/shorts", unrelated);

  assert.deepEqual(state, { from: "/shorts" });
  assert.equal(readVideoListingBackground(state), null);
  assert.equal(readVideoListingBackground(null), null);
  assert.equal(readVideoListingBackground({ videoListingBackground: {} }), null);
});

test("history state from another document cannot retain a stale React tree", () => {
  const state = createVideoDetailNavigationState("/list", listingLocation);
  const retained = state.videoListingBackground;
  assert.ok(retained);

  const stale = {
    ...state,
    videoListingBackground: {
      ...retained,
      documentID: "previous-document",
    },
  };
  assert.equal(readVideoListingBackground(stale), null);
});
