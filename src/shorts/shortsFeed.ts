import type { ShortsFeedMode } from "@91/client/shorts";
import {
  ALL_SHORTS_FEED_MODES,
  SHORTS_SEEN_CYCLE_MODES,
  clearAllShortsFeedStates,
} from "@/lib/shortsFeedModes";

export {
  ALL_SHORTS_FEED_MODES,
  SHORTS_SEEN_CYCLE_MODES,
  clearAllShortsFeedStates,
};

export {
  BATCH_SIZE,
  EMPTY_SHORTS_FEED,
  INITIAL_BATCH_SIZE,
  MAX_SHORTS_QUEUE_ITEMS,
  PREFETCH_THRESHOLD,
  SHORTS_FEED_STORAGE_KEY,
  SHORTS_QUEUE_KEEP_BEHIND,
  SHORTS_TELEMETRY_BATCH_SIZE,
  SHORTS_TELEMETRY_FLUSH_INTERVAL_MS,
  SHORTS_TELEMETRY_MAX_BATCH,
  classifyShortsWatch,
  clearShortsFeedState,
  createShortsTelemetry,
  getShortsQueueTrimCount,
  loadShortsFeedState,
  mergeShortsQueue,
  planShortsPrefetch,
  readShortsFeedMode,
  requestShortsBatch,
  saveShortsFeedState,
  shortsQueueItemKey,
  withShortsFeedMode,
  type FetchShortsNextFn,
  type QueuedShortsItem,
  type ShortsBatchOutcome,
  type ShortsFeedCommitEvent,
  type ShortsFeedMode,
  type ShortsFeedState,
  type ShortsPrefetchPlan,
  type ShortsTelemetryOptions,
  type ShortsTelemetrySender,
  type ShortsWatchEventKind,
} from "@91/client/shorts";

/** Visible Shorts tab bar order (mobile left-to-right, default `recommend`). */
export const SHORTS_UI_FEED_TABS = [
  { key: "liked", label: "喜欢" },
  { key: "latest", label: "最新" },
  { key: "random", label: "随机" },
  { key: "recommend", label: "推荐" },
] as const satisfies ReadonlyArray<{ key: ShortsFeedMode; label: string }>;

export function isShortsSeenCycleMode(mode: ShortsFeedMode): boolean {
  return SHORTS_SEEN_CYCLE_MODES.includes(mode);
}

export function isVisibleShortsFeedTab(mode: ShortsFeedMode): boolean {
  return SHORTS_UI_FEED_TABS.some((tab) => tab.key === mode);
}
