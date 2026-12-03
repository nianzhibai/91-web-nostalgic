import { useEffect, useRef, useState } from "react";
import { Check, Share2, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { useToast } from "./ToastContext";
import type { VideoDetail } from "@/types";
import { setVideoReaction, type VideoReactionResult } from "@/data/videos";
import { formatCount } from "@/lib/format";
import {
  applyVideoReactionTransition,
  nextVideoReaction,
  normalizeVideoReaction,
  type SelectableVideoReaction,
  type VideoReaction,
  type VideoReactionCounts,
} from "@/lib/videoReaction";
import {
  copyExistingVideoShareURL,
  createAndCopyVideoShare,
} from "@/lib/videoShareClipboard";

type Props = {
  video: VideoDetail;
  onDeleteVideo: () => void;
  deleteSaving?: boolean;
  canDelete?: boolean;
  onReactionChange?: (result: VideoReactionResult) => void;
};

/**
 * 视频操作工具条。
 * - 整体是一张浮起的圆角玻璃卡，比上一版的横线分隔更"成体"。
 * - 点赞 / 点踩按当前登录账号持久化，初始态直接回显后端返回的 `video.reaction`。
 * - 点赞 / 点踩互斥，可取消，也可直接切换。
 * - 删除是唯一的管理操作，hover 时露出 danger 色。
 */
export function VideoActions({
  video,
  onDeleteVideo,
  deleteSaving,
  canDelete = true,
  onReactionChange,
}: Props) {
  const { show } = useToast();
  const initialReaction = normalizeVideoReaction(video.reaction);
  const [likes, setLikes] = useState(video.likes ?? 0);
  const [dislikes, setDislikes] = useState(video.dislikes ?? 0);
  const [reaction, setReaction] = useState<VideoReaction>(initialReaction);
  const [reactionPending, setReactionPending] = useState(false);
  const [shareState, setShareState] = useState<
    "idle" | "creating" | "copy-ready" | "copied" | "error"
  >("idle");
  const videoIdRef = useRef(video.id);
  videoIdRef.current = video.id;
  const latestPropsRef = useRef<{
    counts: VideoReactionCounts;
    reaction: VideoReaction;
  }>({
    counts: { likes: video.likes ?? 0, dislikes: video.dislikes ?? 0 },
    reaction: initialReaction,
  });
  latestPropsRef.current = {
    counts: { likes: video.likes ?? 0, dislikes: video.dislikes ?? 0 },
    reaction: initialReaction,
  };
  const countsRef = useRef<VideoReactionCounts>({
    likes: video.likes ?? 0,
    dislikes: video.dislikes ?? 0,
  });
  const reactionRef = useRef<VideoReaction>(initialReaction);
  const reactionPendingRef = useRef(false);
  const reactionTouchedRef = useRef(false);
  const reactionConfirmedRef = useRef(false);
  const mountedRef = useRef(true);
  const shareResetTimer = useRef<number | null>(null);
  const pendingShareURL = useRef("");

  useEffect(() => {
    const initialCounts = {
      likes: video.likes ?? 0,
      dislikes: video.dislikes ?? 0,
    };
    const nextReaction = normalizeVideoReaction(video.reaction);
    countsRef.current = initialCounts;
    reactionRef.current = nextReaction;
    reactionPendingRef.current = false;
    reactionTouchedRef.current = false;
    reactionConfirmedRef.current = false;
    setLikes(initialCounts.likes);
    setDislikes(initialCounts.dislikes);
    setReaction(nextReaction);
    setReactionPending(false);
    setShareState("idle");
    pendingShareURL.current = "";
    if (shareResetTimer.current !== null) {
      window.clearTimeout(shareResetTimer.current);
      shareResetTimer.current = null;
    }
  }, [video.id]);

  // 命中详情缓存时，父级会在后台刷新总数与账号互动态。用户尚未操作前跟随服务端；
  // 一旦本次页面内发生操作，就由 reaction 接口的权威响应维护状态，避免旧快照
  // 覆盖刚完成的乐观更新。
  useEffect(() => {
    if (reactionTouchedRef.current) return;
    const nextCounts = {
      likes: video.likes ?? 0,
      dislikes: video.dislikes ?? 0,
    };
    const nextReaction = normalizeVideoReaction(video.reaction);
    countsRef.current = nextCounts;
    reactionRef.current = nextReaction;
    setLikes(nextCounts.likes);
    setDislikes(nextCounts.dislikes);
    setReaction(nextReaction);
  }, [video.likes, video.dislikes, video.reaction]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (shareResetTimer.current !== null) {
        window.clearTimeout(shareResetTimer.current);
      }
    };
  }, []);

  function applyCounts(next: VideoReactionCounts) {
    countsRef.current = next;
    setLikes(next.likes);
    setDislikes(next.dislikes);
  }

  async function handleReaction(selected: SelectableVideoReaction) {
    if (reactionPendingRef.current) return;

    const requestVideoId = video.id;
    const previousReaction = reactionRef.current;
    const nextReaction = nextVideoReaction(previousReaction, selected);
    const previousCounts = countsRef.current;
    const optimisticCounts = applyVideoReactionTransition(
      previousCounts,
      previousReaction,
      nextReaction
    );

    reactionPendingRef.current = true;
    reactionTouchedRef.current = true;
    reactionRef.current = nextReaction;
    setReactionPending(true);
    setReaction(nextReaction);
    applyCounts(optimisticCounts);

    try {
      const result = await setVideoReaction(video.id, nextReaction);
      if (!mountedRef.current || videoIdRef.current !== requestVideoId) return;
      reactionConfirmedRef.current = true;
      reactionRef.current = result.reaction;
      setReaction(result.reaction);
      applyCounts({
        likes: result.likes,
        dislikes: result.dislikes,
      });
      onReactionChange?.(result);
    } catch {
      if (!mountedRef.current || videoIdRef.current !== requestVideoId) return;
      reactionTouchedRef.current = reactionConfirmedRef.current;
      // When no local mutation has been confirmed yet, restore from the latest
      // server props so a background refresh that landed mid-request is kept.
      const fallbackReaction = reactionConfirmedRef.current
        ? previousReaction
        : latestPropsRef.current.reaction;
      const fallbackCounts = reactionConfirmedRef.current
        ? previousCounts
        : latestPropsRef.current.counts;
      reactionRef.current = fallbackReaction;
      setReaction(fallbackReaction);
      applyCounts(fallbackCounts);
      show("操作失败，请稍后重试", "error");
    } finally {
      if (videoIdRef.current === requestVideoId) {
        reactionPendingRef.current = false;
        if (mountedRef.current) {
          setReactionPending(false);
        }
      }
    }
  }

  async function handleShare() {
    if (shareState === "creating") return;
    if (shareResetTimer.current !== null) {
      window.clearTimeout(shareResetTimer.current);
      shareResetTimer.current = null;
    }
    setShareState("creating");
    try {
      if (pendingShareURL.current) {
        await copyExistingVideoShareURL(pendingShareURL.current);
      } else {
        const result = await createAndCopyVideoShare(video.id);
        if (!mountedRef.current) return;
        if (!result.copied) {
          pendingShareURL.current = result.url;
          setShareState("copy-ready");
          scheduleShareStateReset(2500);
          return;
        }
      }
      if (!mountedRef.current) return;
      pendingShareURL.current = "";
      setShareState("copied");
      scheduleShareStateReset(1500);
    } catch {
      if (!mountedRef.current) return;
      setShareState("error");
    }
  }

  function scheduleShareStateReset(delay: number) {
    if (shareResetTimer.current !== null) {
      window.clearTimeout(shareResetTimer.current);
    }
    shareResetTimer.current = window.setTimeout(() => {
      setShareState("idle");
      shareResetTimer.current = null;
    }, delay);
  }

  return (
    <div className="vd-actions" role="toolbar" aria-label="视频操作">
      <div
        className="vd-actions__group"
        role="group"
        aria-label="点赞和点踩"
        aria-busy={reactionPending}
      >
        <button
          type="button"
          className={`vd-actions__pill vd-actions__like${
            reaction === "like" ? " is-active" : ""
          }`}
          onClick={() => handleReaction("like")}
          disabled={reactionPending}
          aria-pressed={reaction === "like"}
          aria-label={reaction === "like" ? "取消点赞" : "点赞"}
        >
          <ThumbsUp size={18} fill="currentColor" />
          <span className="vd-actions__count">{formatCount(likes)}</span>
        </button>
        <button
          type="button"
          className={`vd-actions__pill vd-actions__dislike${
            reaction === "dislike" ? " is-active" : ""
          }`}
          onClick={() => handleReaction("dislike")}
          disabled={reactionPending}
          aria-pressed={reaction === "dislike"}
          aria-label={reaction === "dislike" ? "取消点踩" : "点踩"}
        >
          <ThumbsDown size={18} fill="currentColor" />
          <span className="vd-actions__count">{formatCount(dislikes)}</span>
        </button>
      </div>

      <button
        type="button"
        className={`vd-actions__btn vd-actions__share${
          shareState === "copied" ? " is-success" : ""
        }`}
        onClick={handleShare}
        disabled={shareState === "creating"}
        aria-label={
          pendingShareURL.current
            ? "复制已生成的一次性分享链接"
            : "生成并复制一次性分享链接"
        }
      >
        {shareState === "copied" ? <Check size={16} /> : <Share2 size={16} />}
        <span>
          {shareState === "creating"
            ? "生成中"
            : shareState === "copied"
              ? "链接已复制"
              : shareState === "copy-ready"
                ? "再次点击复制"
                : shareState === "error"
                  ? pendingShareURL.current
                    ? "复制失败，重试"
                    : "分享失败，重试"
                  : "分享"}
        </span>
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {shareState === "copied"
          ? "已复制一次性分享链接"
          : shareState === "copy-ready"
            ? "分享链接已生成，请再次点击分享按钮复制"
            : shareState === "error"
              ? pendingShareURL.current ? "复制失败，请重试" : "分享失败，请重试"
              : ""}
      </span>

      {canDelete && (
        <button
          type="button"
          className="vd-actions__btn vd-actions__delete"
          onClick={onDeleteVideo}
          disabled={deleteSaving}
          aria-label="删除这个视频"
        >
          <Trash2 size={16} />
          <span>{deleteSaving ? "删除中" : "删除"}</span>
        </button>
      )}
    </div>
  );
}
