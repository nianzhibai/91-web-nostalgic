import type { VideoReaction } from "@/lib/videoReaction";
import type { ShortsWatchEventKind } from "./shortsFeed";

/** Clear the active positive anchor after this many consecutive skips. */
export const SHORTS_ANCHOR_MAX_CONSECUTIVE_SKIPS = 2;

export type ShortsRecommendationAnchorState = {
  anchorVideoId: string;
  consecutiveSkips: number;
  likedIds: Set<string>;
  dislikedIds: Set<string>;
};

/**
 * Positive-only anchor state for `GET /api/shorts/next?mode=recommend&after=<id>`.
 *
 * - Cold-start sessions keep an empty anchor until the user expresses positive
 *   interest (a like or a partial/complete watch).
 * - Disliking the anchor clears it immediately.
 * - Consecutive skips after an anchor eventually clear it so the feed returns
 *   to broad exploration instead of clinging to a topic the user moved past.
 */
export function createShortsRecommendationAnchorState(): ShortsRecommendationAnchorState {
  return {
    anchorVideoId: "",
    consecutiveSkips: 0,
    likedIds: new Set(),
    dislikedIds: new Set(),
  };
}

export function resetShortsRecommendationAnchor(
  state: ShortsRecommendationAnchorState
) {
  state.anchorVideoId = "";
  state.consecutiveSkips = 0;
  state.likedIds.clear();
  state.dislikedIds.clear();
}

export function recordShortsAnchorReaction(
  state: ShortsRecommendationAnchorState,
  videoId: string,
  reaction: VideoReaction,
  previousReaction?: VideoReaction
) {
  const id = videoId.trim();
  if (!id) return;

  if (reaction === "like") {
    state.likedIds.add(id);
    state.dislikedIds.delete(id);
    state.anchorVideoId = id;
    state.consecutiveSkips = 0;
    return;
  }

  if (reaction === "dislike") {
    state.likedIds.delete(id);
    state.dislikedIds.add(id);
    if (state.anchorVideoId === id) {
      state.anchorVideoId = "";
      state.consecutiveSkips = 0;
    }
    return;
  }

  state.likedIds.delete(id);
  state.dislikedIds.delete(id);
  if (previousReaction === "like" && state.anchorVideoId === id) {
    state.anchorVideoId = "";
    state.consecutiveSkips = 0;
  }
}

export function recordShortsAnchorWatchEvent(
  state: ShortsRecommendationAnchorState,
  videoId: string,
  kind: ShortsWatchEventKind
) {
  const id = videoId.trim();
  if (!id) return;

  if (kind === "complete" || kind === "partial") {
    if (state.dislikedIds.has(id)) return;
    state.anchorVideoId = id;
    state.consecutiveSkips = 0;
    return;
  }

  // A rapid swipe immediately after liking a clip still finalizes as a watch
  // `skip`; never count an explicitly liked clip as negative skip fatigue.
  if (state.likedIds.has(id) || !state.anchorVideoId) {
    return;
  }

  state.consecutiveSkips += 1;
  if (state.consecutiveSkips >= SHORTS_ANCHOR_MAX_CONSECUTIVE_SKIPS) {
    state.anchorVideoId = "";
    state.consecutiveSkips = 0;
  }
}

export function readShortsAnchorVideoId(
  state: ShortsRecommendationAnchorState
): string | undefined {
  return state.anchorVideoId || undefined;
}
