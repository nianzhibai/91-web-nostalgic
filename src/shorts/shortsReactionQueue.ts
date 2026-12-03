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

type VideoReactionQueueEntry<TMeta> = {
  inFlight: boolean;
  confirmed: ShortsReactionSnapshot;
  desired: VideoReaction;
  desiredMeta: TMeta | undefined;
  current: ShortsReactionSnapshot;
  waiters: ReactionWaiter[];
};

export type ShortsReactionListener = (snapshot: ShortsReactionSnapshot) => void;

export type ShortsReactionQueueOptions<TMeta = undefined> = {
  submit: (videoId: string, reaction: VideoReaction) => Promise<VideoReactionResult>;
  onConfirmed?: (
    videoId: string,
    result: VideoReactionResult,
    previousConfirmed: VideoReaction,
    meta: TMeta | undefined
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
 * - Captures per-tap metadata (such as feed mode, queue session, and sequence)
 *   at enqueue time so late confirmations cannot attribute an older tab's tap
 *   to a newly active mode or overwrite a newer watched anchor.
 * - Keeps an entry only while requests are in flight; once settled, `onConfirmed`
 *   writes the authoritative state back to the owning feed queue and the entry is
 *   evicted so fresh server batches always surface up-to-date counts.
 */
export function createShortsReactionQueue<TMeta = undefined>(
  options: ShortsReactionQueueOptions<TMeta>
) {
  const entries = new Map<string, VideoReactionQueueEntry<TMeta>>();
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
    entry: VideoReactionQueueEntry<TMeta>,
    outcome: ShortsReactionOutcome
  ) {
    while (entry.waiters.length > 1) {
      const older = entry.waiters.shift()!;
      older.resolve({ ...outcome, superseded: true });
    }
  }

  async function drain(videoId: string, entry: VideoReactionQueueEntry<TMeta>) {
    entry.inFlight = true;
    try {
      while (true) {
        const target = entry.desired;
        const targetMeta = entry.desiredMeta;
        let result: VideoReactionResult;
        try {
          result = await options.submit(videoId, target);
        } catch {
          entry.desired = entry.confirmed.reaction;
          entry.current = { ...entry.confirmed };
          const snapshot = { ...entry.confirmed };
          if (entries.get(videoId) === entry) {
            entries.delete(videoId);
          }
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
        options.onConfirmed?.(videoId, result, previousConfirmed, targetMeta);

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
        if (entries.get(videoId) === entry) {
          entries.delete(videoId);
        }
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
    baseline: ShortsReactionSnapshot,
    meta?: TMeta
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
        desiredMeta: meta,
        current: {
          reaction: nextReaction,
          likes: optimisticLikesFor(normalizedBaseline, nextReaction),
        },
        waiters: [],
      };
      entries.set(videoId, entry);
    } else {
      entry.desired = nextReaction;
      entry.desiredMeta = meta;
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
