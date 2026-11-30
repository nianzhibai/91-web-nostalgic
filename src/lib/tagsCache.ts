import type { TagItem } from "@91/client/types";
import { client } from "../client";

let cachedTags: TagItem[] | null = null;
let pendingTags: Promise<TagItem[]> | null = null;
let pendingFreshTags: Promise<TagItem[]> | null = null;
let tagCacheVersion = 0;
const listeners = new Set<() => void>();

function notifyTagsCache() {
  for (const listener of listeners) listener();
}

export function readCachedTags(): TagItem[] | null {
  return cachedTags;
}

export function subscribeTagsCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function invalidateTagsCache() {
  tagCacheVersion += 1;
  cachedTags = null;
  pendingTags = null;
  pendingFreshTags = null;
  notifyTagsCache();
}

export function fetchTags(options?: { force?: boolean }): Promise<TagItem[]> {
  const force = options?.force === true;
  if (!force && cachedTags !== null) {
    return Promise.resolve(cachedTags);
  }
  if (force && pendingFreshTags) return pendingFreshTags;
  if (!force && pendingTags) return pendingTags;
  // A forced refresh supersedes older in-flight requests so a slower stale
  // response can never overwrite the fresher cache.
  if (force) tagCacheVersion += 1;
  const requestVersion = tagCacheVersion;
  let request!: Promise<TagItem[]>;
  request = client.videos.listTags()
    .then((tags) => {
      if (requestVersion === tagCacheVersion) {
        cachedTags = tags;
        notifyTagsCache();
      }
      return tags;
    })
    .finally(() => {
      if (pendingTags === request) pendingTags = null;
      if (pendingFreshTags === request) pendingFreshTags = null;
    });
  pendingTags = request;
  if (force) pendingFreshTags = request;
  return request;
}
