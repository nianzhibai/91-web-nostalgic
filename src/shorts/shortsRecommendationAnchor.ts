import type { VideoReaction } from "@/lib/videoReaction";
import type { ShortsWatchEventKind } from "./shortsFeed";

/** Clear the active positive anchor after this many consecutive skips. */
export const SHORTS_ANCHOR_MAX_CONSECUTIVE_SKIPS = 2;

export type ShortsRecommendationAnchorState = {
  anchorVideoId: string;
  anchorSeq: number;
  nextSeq: number;
  consecutiveSkips: number;
  lastSkipClearedVideoId: string;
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
 * - Tracks a monotonic sequence (`anchorSeq` / `nextSeq`) captured at tap time
 *   for reactions and at finalize time for watch events, so slow-network
 *   reaction confirmations cannot overwrite a newer clip the user watched after
 *   tapping.
 */
export function createShortsRecommendationAnchorState(): ShortsRecommendationAnchorState {
  return {
    anchorVideoId: "",
    anchorSeq: 0,
    nextSeq: 0,
    consecutiveSkips: 0,
    lastSkipClearedVideoId: "",
    likedIds: new Set(),
    dislikedIds: new Set(),
  };
}

export function nextShortsAnchorSequence(
  state: ShortsRecommendationAnchorState
): number {
  state.nextSeq += 1;
  return state.nextSeq;
}

export function resetShortsRecommendationAnchor(
  state: ShortsRecommendationAnchorState
) {
  state.anchorVideoId = "";
  state.anchorSeq = 0;
  state.nextSeq = 0;
  state.consecutiveSkips = 0;
  state.lastSkipClearedVideoId = "";
  state.likedIds.clear();
  state.dislikedIds.clear();
}

export function recordShortsAnchorReaction(
  state: ShortsRecommendationAnchorState,
  videoId: string,
  reaction: VideoReaction,
  previousReaction?: VideoReaction,
  seq?: number
) {
  const id = videoId.trim();
  if (!id) return;
  const eventSeq = seq ?? nextShortsAnchorSequence(state);

  if (reaction === "like") {
    state.likedIds.add(id);
    state.dislikedIds.delete(id);
    // Allow a rapid like -> swipe whose own skip just cleared an older anchor
    // before the PUT confirmed to still take effect, unless the user already
    // moved past enough subsequent clips or watched something newer.
    const clearedByOwnSwipe =
      state.anchorVideoId === "" &&
      state.lastSkipClearedVideoId === id &&
      state.nextSeq - state.anchorSeq < SHORTS_ANCHOR_MAX_CONSECUTIVE_SKIPS;
    if (eventSeq >= state.anchorSeq || clearedByOwnSwipe) {
      state.anchorVideoId = id;
      state.anchorSeq = Math.max(state.anchorSeq, eventSeq);
      state.consecutiveSkips = 0;
      state.lastSkipClearedVideoId = "";
    }
    return;
  }

  if (reaction === "dislike") {
    state.likedIds.delete(id);
    state.dislikedIds.add(id);
    if (state.anchorVideoId === id) {
      state.anchorVideoId = "";
      state.anchorSeq = Math.max(state.anchorSeq, eventSeq);
      state.consecutiveSkips = 0;
      state.lastSkipClearedVideoId = "";
    }
    return;
  }

  state.likedIds.delete(id);
  state.dislikedIds.delete(id);
  if (previousReaction === "like" && state.anchorVideoId === id) {
    state.anchorVideoId = "";
    state.anchorSeq = Math.max(state.anchorSeq, eventSeq);
    state.consecutiveSkips = 0;
    state.lastSkipClearedVideoId = "";
  }
}

export function recordShortsAnchorWatchEvent(
  state: ShortsRecommendationAnchorState,
  videoId: string,
  kind: ShortsWatchEventKind,
  seq?: number
) {
  const id = videoId.trim();
  if (!id) return;
  const eventSeq = seq ?? nextShortsAnchorSequence(state);

  if (kind === "complete" || kind === "partial") {
    if (state.dislikedIds.has(id) || eventSeq < state.anchorSeq) return;
    state.anchorVideoId = id;
    state.anchorSeq = eventSeq;
    state.consecutiveSkips = 0;
    state.lastSkipClearedVideoId = "";
    return;
  }

  // A rapid swipe immediately after liking a clip still finalizes as a watch
  // `skip`; never count an explicitly liked clip as negative skip fatigue, and
  // ignore stale skips finalized before the current anchor was established.
  if (
    state.likedIds.has(id) ||
    !state.anchorVideoId ||
    eventSeq < state.anchorSeq
  ) {
    return;
  }

  state.consecutiveSkips += 1;
  if (state.consecutiveSkips >= SHORTS_ANCHOR_MAX_CONSECUTIVE_SKIPS) {
    state.anchorVideoId = "";
    state.anchorSeq = eventSeq;
    state.consecutiveSkips = 0;
    state.lastSkipClearedVideoId = id;
  }
}

export function readShortsAnchorVideoId(
  state: ShortsRecommendationAnchorState
): string | undefined {
  return state.anchorVideoId || undefined;
}
