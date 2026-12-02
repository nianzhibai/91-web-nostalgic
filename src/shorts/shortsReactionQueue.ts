import {
  applyVideoReactionTransition,
  normalizeVideoReaction,
  type VideoReaction,
} from "@/lib/videoReaction";
import type { VideoReactionResult } from "@/data/videos";

export type ShortsReactionSnapshot = {
  reaction: VideoReaction;
  likes: number;
};

export type ShortsReactionOutcome =
  | {
      status: "confirmed";
      result: VideoReactionResult;
      previousConfirmed: VideoReaction;
      superseded: boolean;
    }
  | {
      status: "failed";
      snapshot: ShortsReactionSnapshot;
      superseded: boolean;
    };

type ReactionWaiter = {
  resolve: (outcome: ShortsReactionOutcome) => void;
};

type VideoReactionQueueEntry = {
  inFlight: boolean;
  confirmed: ShortsReactionSnapshot;
  desired: VideoReaction;
  current: ShortsReactionSnapshot;
  waiters: ReactionWaiter[];
};

export type ShortsReactionListener = (snapshot: ShortsReactionSnapshot) => void;

export type ShortsReactionQueueOptions = {
  submit: (videoId: string, reaction: VideoReaction) => Promise<VideoReactionResult>;
  onConfirmed?: (
    videoId: string,
    result: VideoReactionResult,
    previousConfirmed: VideoReaction
  ) => void;
};

function optimisticLikesFor(
  confirmed: ShortsReactionSnapshot,
  nextReaction: VideoReaction
): number {
  return applyVideoReactionTransition(
    { likes: confirmed.likes, dislikes: 0 },
    confirmed.reaction,
    nextReaction
  ).likes;
}

/**
 * Per-video single-flight reaction queue for the Shorts feed.
 *
 * - Rapid taps update the local snapshot optimistically and coalesce onto the
 *   latest desired reaction instead of issuing concurrent PUT requests that the
 *   server could process out of order.
 * - Stores both `reaction` and confirmed `likes` so slides remounting after
 *   leaving the content window restore consistent counts as well as active state.
 * - Notifies per-video subscribers on settlement/rollback so a slide remounted
 *   while a request was in flight still receives the final authoritative state.
 */
export function createShortsReactionQueue(options: ShortsReactionQueueOptions) {
  const entries = new Map<string, VideoReactionQueueEntry>();
  const listenersByVideo = new Map<string, Set<ShortsReactionListener>>();

  function notify(videoId: string, snapshot: ShortsReactionSnapshot) {
    const listeners = listenersByVideo.get(videoId);
    if (!listeners || listeners.size === 0) return;
    const copy = { ...snapshot };
    for (const listener of listeners) {
      listener(copy);
    }
  }

  function subscribe(videoId: string, listener: ShortsReactionListener) {
    let set = listenersByVideo.get(videoId);
    if (!set) {
      set = new Set();
      listenersByVideo.set(videoId, set);
    }
    set.add(listener);
    return () => {
      const current = listenersByVideo.get(videoId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        listenersByVideo.delete(videoId);
      }
    };
  }

  function read(
    videoId: string,
    serverReaction?: VideoReaction,
    serverLikes?: number
  ): ShortsReactionSnapshot {
    const existing = entries.get(videoId);
    if (existing) {
      return existing.current;
    }
    return {
      reaction: normalizeVideoReaction(serverReaction),
      likes: serverLikes ?? 0,
    };
  }

  function resolveSupersededWaiters(
    entry: VideoReactionQueueEntry,
    outcome: ShortsReactionOutcome
  ) {
    while (entry.waiters.length > 1) {
      const older = entry.waiters.shift()!;
      older.resolve({ ...outcome, superseded: true });
    }
  }

  async function drain(videoId: string, entry: VideoReactionQueueEntry) {
    entry.inFlight = true;
    try {
      while (true) {
        const target = entry.desired;
        let result: VideoReactionResult;
        try {
          result = await options.submit(videoId, target);
        } catch {
          entry.desired = entry.confirmed.reaction;
          entry.current = { ...entry.confirmed };
          const snapshot = { ...entry.confirmed };
          notify(videoId, snapshot);
          const allWaiters = entry.waiters.splice(0);
          for (let i = 0; i < allWaiters.length; i += 1) {
            allWaiters[i].resolve({
              status: "failed",
              snapshot,
              superseded: i < allWaiters.length - 1,
            });
          }
          return;
        }

        const previousConfirmed = entry.confirmed.reaction;
        entry.confirmed = {
          reaction: result.reaction,
          likes: result.likes,
        };
        options.onConfirmed?.(videoId, result, previousConfirmed);

        // Only issue another PUT if a newer tap changed `desired` away from the
        // `target` we just submitted (and the server doesn't already hold it).
        // Comparing against `target` avoids an infinite loop if the server
        // overrides or clamps a submitted reaction to a different value.
        if (entry.desired !== target && entry.desired !== entry.confirmed.reaction) {
          entry.current = {
            reaction: entry.desired,
            likes: optimisticLikesFor(entry.confirmed, entry.desired),
          };
          notify(videoId, entry.current);
          resolveSupersededWaiters(entry, {
            status: "confirmed",
            result,
            previousConfirmed,
            superseded: true,
          });
          continue;
        }

        entry.desired = entry.confirmed.reaction;
        entry.current = { ...entry.confirmed };
        notify(videoId, entry.current);
        const allWaiters = entry.waiters.splice(0);
        for (let i = 0; i < allWaiters.length; i += 1) {
          allWaiters[i].resolve({
            status: "confirmed",
            result,
            previousConfirmed,
            superseded: i < allWaiters.length - 1,
          });
        }
        return;
      }
    } finally {
      entry.inFlight = false;
    }
  }

  function enqueue(
    videoId: string,
    nextReaction: VideoReaction,
    baseline: ShortsReactionSnapshot
  ): { optimistic: ShortsReactionSnapshot; promise: Promise<ShortsReactionOutcome> } {
    let entry = entries.get(videoId);
    if (!entry) {
      const normalizedBaseline: ShortsReactionSnapshot = {
        reaction: normalizeVideoReaction(baseline.reaction),
        likes: Math.max(0, baseline.likes),
      };
      entry = {
        inFlight: false,
        confirmed: normalizedBaseline,
        desired: nextReaction,
        current: {
          reaction: nextReaction,
          likes: optimisticLikesFor(normalizedBaseline, nextReaction),
        },
        waiters: [],
      };
      entries.set(videoId, entry);
    } else {
      entry.desired = nextReaction;
      entry.current = {
        reaction: nextReaction,
        likes: optimisticLikesFor(entry.confirmed, nextReaction),
      };
    }

    const optimistic = { ...entry.current };
    notify(videoId, optimistic);
    const promise = new Promise<ShortsReactionOutcome>((resolve) => {
      entry.waiters.push({ resolve });
    });

    if (!entry.inFlight) {
      void drain(videoId, entry);
    }

    return { optimistic, promise };
  }

  return {
    read,
    subscribe,
    enqueue,
  };
}
