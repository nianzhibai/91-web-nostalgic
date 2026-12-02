import type { VideoReaction, VideoReactionCounts } from "@/types";

export type { VideoReaction, VideoReactionCounts };
export type SelectableVideoReaction = Exclude<VideoReaction, "none">;

export function normalizeVideoReaction(value?: VideoReaction | null): VideoReaction {
  return value === "like" || value === "dislike" ? value : "none";
}

export function nextVideoReaction(
  current: VideoReaction,
  selected: SelectableVideoReaction
): VideoReaction {
  return current === selected ? "none" : selected;
}

export function applyVideoReactionTransition(
  counts: VideoReactionCounts,
  previous: VideoReaction,
  next: VideoReaction
): VideoReactionCounts {
  if (previous === next) return counts;

  return {
    likes: Math.max(
      0,
      counts.likes -
        (previous === "like" ? 1 : 0) +
        (next === "like" ? 1 : 0)
    ),
    dislikes: Math.max(
      0,
      counts.dislikes -
        (previous === "dislike" ? 1 : 0) +
        (next === "dislike" ? 1 : 0)
    ),
  };
}
