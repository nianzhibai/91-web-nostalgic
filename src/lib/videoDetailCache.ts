import type { VideoDetail } from "@/types";
import { subscribeSessionCleanup } from "./sessionCleanup";
import { isVideoDeleted, subscribeVideoDeletions } from "./videoDeletions";

export type VideoDetailSnapshot = {
  detail: VideoDetail;
};

const DETAIL_CACHE_LIMIT = 20;
const cachedVideoDetailsByID = new Map<string, VideoDetailSnapshot>();

export function readCachedVideoDetail(id: string): VideoDetailSnapshot | null {
  if (isVideoDeleted(id)) return null;
  return cachedVideoDetailsByID.get(id) ?? null;
}

export function rememberVideoDetail(snapshot: VideoDetailSnapshot) {
  const { id } = snapshot.detail;
  if (isVideoDeleted(id)) return;
  cachedVideoDetailsByID.delete(id);
  cachedVideoDetailsByID.set(id, snapshot);

  if (cachedVideoDetailsByID.size > DETAIL_CACHE_LIMIT) {
    const oldestID = cachedVideoDetailsByID.keys().next().value;
    if (oldestID) cachedVideoDetailsByID.delete(oldestID);
  }
}

export function forgetCachedVideoDetail(id: string) {
  cachedVideoDetailsByID.delete(id);
}

subscribeVideoDeletions(forgetCachedVideoDetail);
subscribeSessionCleanup(() => cachedVideoDetailsByID.clear());
