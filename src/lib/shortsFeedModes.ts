import {
  SHORTS_VISIT_ID_STORAGE_KEY,
  clearShortsFeedState,
  type ShortsFeedMode,
} from "@91/client/shorts";

const ALL_SHORTS_FEED_MODE_MAP = {
  liked: true,
  latest: true,
  random: true,
  recommend: true,
  hot: true,
} as const satisfies Record<ShortsFeedMode, true>;

/** Every backend ShortsFeedMode whose local bookmark must be cleared across sessions. */
export const ALL_SHORTS_FEED_MODES = Object.keys(
  ALL_SHORTS_FEED_MODE_MAP
) as readonly ShortsFeedMode[];

/** Modes backed by the per-account seen cycle (`user_video_seen`) whose snapshots reset together. */
export const SHORTS_SEEN_CYCLE_MODES: readonly ShortsFeedMode[] = [
  "recommend",
  "random",
];

/** Clears persisted local feed bookmarks for every backend Shorts mode and removes any legacy visitId key. */
export function clearAllShortsFeedStates() {
  for (const mode of ALL_SHORTS_FEED_MODES) {
    clearShortsFeedState(mode);
  }
  try {
    globalThis.localStorage?.removeItem(SHORTS_VISIT_ID_STORAGE_KEY);
  } catch {
    // Ignore storage errors in private browsing or restricted contexts.
  }
}
