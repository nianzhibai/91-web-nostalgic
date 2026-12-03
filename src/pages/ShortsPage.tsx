import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { ChevronLeft, Maximize, Volume2, VolumeX } from "lucide-react";
import {
  ShortsPlayerPool,
  applyVideoMutedState,
  normalizeVideoPlaybackRate,
  stabilizeVideoAfterAudioToggle,
} from "@91/client/shorts";
import {
  prewarmShorts,
  setVideoReaction,
  type ShortsItem,
} from "@/data/videos";
import type { VideoReaction } from "@/lib/videoReaction";
import {
  attachVideoSource,
  disposeVideoSource,
  setVideoSourceActive,
} from "@/lib/videoSource";
import { bindVideoMediaSession } from "@/lib/mediaSession";
import { bindPlaybackWakeLock } from "@/lib/wakeLock";
import {
  averageBytesPerSecond,
  clamp,
  getVideoWindowBounds,
  planSlideMedia,
  preloadBufferSecondsFor,
} from "@/shorts/mediaBuffer";
import {
  isIOSStandbyPreloadDisabled,
  isLegacyShortsVideoTransitionEnabled,
  isWindowsPlatform,
  shouldUseDocumentScrollForShorts,
  shouldUseIOSSharedVideo,
  shouldUseShortsSwipePager,
} from "@/shorts/platform";
import {
  isShortsDebugEnabled,
  ShortsDebugHud,
  type ShortsLoopDebugProbe,
} from "@/shorts/ShortsDebugHud";
import { useShortsFeed } from "@/shorts/useShortsFeed";
import {
  getShortsQueueTrimCount,
  isShortsSeenCycleMode,
  isVisibleShortsFeedTab,
  readShortsFeedMode,
  shortsQueueItemKey,
  withShortsFeedMode,
  type ShortsFeedMode,
} from "@/shorts/shortsFeed";
import {
  createShortsReactionQueue,
  type ShortsReactionListener,
  type ShortsReactionSnapshot,
} from "@/shorts/shortsReactionQueue";
import {
  createShortsRecommendationAnchorState,
  nextShortsAnchorSequence,
  readShortsAnchorVideoId,
  recordShortsAnchorReaction,
  recordShortsAnchorWatchEvent,
  resetShortsRecommendationAnchor,
} from "@/shorts/shortsRecommendationAnchor";
import { useShortsTelemetry } from "@/lib/useShortsTelemetry";
import { useShortsKeyboard } from "@/shorts/useShortsKeyboard";
import { useShortsDesktopLayout } from "@/shorts/useShortsDesktopLayout";
import { useShortsAudio } from "@/shorts/useShortsAudio";
import { exitShortsFullscreen } from "@/shorts/fullscreen";
import { useShortsNavigation } from "@/shorts/useShortsNavigation";
import {
  ShortsDesktopSidebar,
  ShortsFullscreenExit,
} from "@/shorts/ShortsDesktopChrome";
import { ShortsSlideVisibility } from "@/shorts/slideVisibility";
import {
  readShortsSlideTopWithinTrack,
  useShortsSwipePager,
  type ShortsPagerGestureEnd,
} from "@/shorts/useShortsSwipePager";
import { ShortsSlide } from "@/shorts/ShortsSlide";
import { ShortsTooltip } from "@/shorts/ShortsTooltip";
import { SHORTS_CONTROL_SHORTCUTS } from "@/shorts/controlShortcuts";
import { ShortsLoadingSpinner } from "@/shorts/ShortsSlideOverlays";
import {
  adjacentShortsSlide,
  formatClock,
  measureOffsetWithinActiveSlide,
} from "@/shorts/shortsFormat";
import { AdminEmptyVisual } from "@/admin/AdminEmptyVisual";
import { useAuth } from "@/admin/AuthContext";
import "@/styles/shorts.css";
import "@/styles/shorts-desktop.css";

// 距当前屏多少条以内的 slide 才渲染真正的内容（背景、海报、插槽、操作栏）。
// 半径留足 3 屏，确保媒体池中相邻及回看插槽不会因离开视口过早卸载。
const SLIDE_CONTENT_WINDOW_RADIUS = 3;
const ROLLING_PREWARM_LOOKAHEAD = 2;

type ShortsReactionMeta = {
  mode: ShortsFeedMode;
  session: number;
  seq: number;
};

function shortsEmptyText(mode: ShortsFeedMode): string {
  switch (mode) {
    case "liked":
      return "还没有喜欢的视频";
    case "hot":
      return "暂无最热视频";
    default:
      return "当前库中没有视频";
  }
}

export default function ShortsPage() {
  const { ready, ...navigation } = useShortsNavigation();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = readShortsFeedMode(searchParams);
  const restoreTabFocusRef = useRef(false);

  const handleModeChange = useCallback(
    (next: ShortsFeedMode, restoreFocus = false) => {
      if (next === mode) return;
      restoreTabFocusRef.current = restoreFocus;
      setSearchParams((current) => withShortsFeedMode(current, next), {
        replace: true,
        state: location.state,
      });
    },
    [location.state, mode, setSearchParams]
  );

  useLayoutEffect(() => {
    if (!restoreTabFocusRef.current) return;
    restoreTabFocusRef.current = false;
    document
      .querySelector<HTMLButtonElement>('.shorts-header__tab[aria-selected="true"]')
      ?.focus();
  }, [mode]);

  if (!ready) return <div className="shorts-page" aria-busy="true" />;
  return (
    <ShortsPlayback
      {...navigation}
      mode={mode}
      onModeChange={handleModeChange}
    />
  );
}

function ShortsPlayback({
  clearScreen,
  setClearScreen,
  handleBackToHomeClick,
  handleRouteClick,
  isFullscreen,
  fullscreenSupported,
  requestFullscreen,
  mode,
  onModeChange,
}: Omit<ReturnType<typeof useShortsNavigation>, "ready"> & {
  mode: ShortsFeedMode;
  onModeChange: (mode: ShortsFeedMode, restoreFocus?: boolean) => void;
}) {
  const { isAdmin } = useAuth();
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [activeIndex, setActiveIndex] = useState(0);
  const { muted, setMuted, playWithAudioFallback } = useShortsAudio();
  const isDesktop = useShortsDesktopLayout();
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const lastAudibleVolumeRef = useRef(1);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  const useIOSSharedVideo = shouldUseIOSSharedVideo();
  const [iosStandbyPreloadDisabled] = useState(isIOSStandbyPreloadDisabled);
  const [legacyVideoTransitionEnabled] = useState(isLegacyShortsVideoTransitionEnabled);
  const [useDocumentScroll] = useState(shouldUseDocumentScrollForShorts);
  const usePagerGestures = shouldUseShortsSwipePager();
  const isWindowsShortsPlatform = isWindowsPlatform();
  const [debugHudEnabled] = useState(isShortsDebugEnabled);

  const [hudText, setHudText] = useState<{
    id: number;
    text: string;
    icon?: React.ReactNode;
    variant: "hud" | "copy";
  } | null>(null);
  const hudTimeoutRef = useRef<number | null>(null);

  const showHud = useCallback(
    (text: string, icon?: React.ReactNode, variant: "hud" | "copy" = "hud") => {
      if (hudTimeoutRef.current) window.clearTimeout(hudTimeoutRef.current);
      setHudText({ id: Date.now(), text, icon, variant });
      hudTimeoutRef.current = window.setTimeout(
        () => setHudText(null),
        variant === "copy" ? 3150 : 1500
      );
    },
    []
  );

  const handleShareCopied = useCallback(() => {
    showHud("已复制分享链接", undefined, "copy");
  }, [showHud]);

  useEffect(
    () => () => {
      if (hudTimeoutRef.current) window.clearTimeout(hudTimeoutRef.current);
    },
    []
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mediaParkingRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const slideObserverRef = useRef<IntersectionObserver | null>(null);
  const observedSlidesRef = useRef<WeakSet<Element>>(new WeakSet());
  const slideVisibilityRef = useRef(new ShortsSlideVisibility());
  const loopDebugProbeRef = useRef<ShortsLoopDebugProbe | null>(null);

  const activeIndexRef = useRef(0);
  const activeVideoIdRef = useRef("");
  const browseDirectionRef = useRef<-1 | 1>(1);
  const userPausedIndexRef = useRef<number | null>(null);
  const queueTrimInProgressRef = useRef(false);
  const pendingQueueTrimRef = useRef<{
    anchorKey: string;
    activeIndex: number;
    offsetWithinAnchor: number;
  } | null>(null);
  const viewportResizeAnchorIndexRef = useRef<number | null>(null);
  const pagerGestureActiveRef = useRef(false);

  const [activeReadyForPreload, setActiveReadyForPreload] = useState(false);
  const [cacheableSourceIds, setCacheableSourceIds] = useState<Set<string>>(() => new Set());
  const [cacheWindowHighIndex, setCacheWindowHighIndex] = useState(-1);

  const handleSourceCached = useCallback((videoId: string) => {
    setCacheableSourceIds((prev) => {
      if (prev.has(videoId)) return prev;
      const next = new Set(prev);
      next.add(videoId);
      return next;
    });
  }, []);

  // 统一媒体池：iOS 用 2 元素乒乓复用，桌面/Android 用窗口池复用。
  const playerPoolRef = useRef<ShortsPlayerPool | null>(null);
  if (!playerPoolRef.current) {
    playerPoolRef.current = new ShortsPlayerPool({
      iosShared: useIOSSharedVideo,
      standbyPreloadDisabled: iosStandbyPreloadDisabled,
      getParkingContainer: () => mediaParkingRef.current,
      sourceAdapter: {
        attach: attachVideoSource,
        setActive: setVideoSourceActive,
        dispose: disposeVideoSource,
      },
      onSourceCached: handleSourceCached,
    });
  }
  const slotRefCallbacks = useRef<Map<number, (el: HTMLDivElement | null) => void>>(new Map());
  const setVideoSlotRef = useCallback((index: number) => {
    const existing = slotRefCallbacks.current.get(index);
    if (existing) return existing;
    const callback = (el: HTMLDivElement | null) => {
      playerPoolRef.current?.registerSlot(index, el);
    };
    slotRefCallbacks.current.set(index, callback);
    return callback;
  }, []);

  const getVideoAtIndex = useCallback(
    (index: number) => playerPoolRef.current?.getVideoAt(index),
    []
  );
  const getVideoForSlide = useCallback(
    (index: number) => playerPoolRef.current?.getVideoAt(index) ?? null,
    []
  );

  // 按视频串行合并的三态互动队列，并在确认后把权威状态写回当前队列 items，避免跨轮或切 Tab 时旧缓存遮蔽服务端新计数。
  const anchorStateRef = useRef(createShortsRecommendationAnchorState());
  const queueSessionRef = useRef(0);
  const updateItemReactionRef = useRef<
    ((videoId: string, patch: { reaction: VideoReaction; likes: number }) => void) | null
  >(null);
  const reactionQueueRef = useRef<
    ReturnType<typeof createShortsReactionQueue<ShortsReactionMeta>> | null
  >(null);
  if (!reactionQueueRef.current) {
    reactionQueueRef.current = createShortsReactionQueue<ShortsReactionMeta>({
      submit: setVideoReaction,
      onConfirmed: (videoId, result, previousConfirmed, meta) => {
        updateItemReactionRef.current?.(videoId, {
          reaction: result.reaction,
          likes: result.likes,
        });
        if (meta?.mode === "recommend" && meta.session === queueSessionRef.current) {
          recordShortsAnchorReaction(
            anchorStateRef.current,
            videoId,
            result.reaction,
            previousConfirmed,
            meta.seq
          );
        }
      },
    });
  }
  const viewedIdsRef = useRef<Set<string>>(new Set());
  const prewarmedIdsRef = useRef<Set<string>>(new Set());
  const dislikeAdvanceTimerRef = useRef<number | null>(null);

  const cancelDislikeAdvance = useCallback(() => {
    if (dislikeAdvanceTimerRef.current !== null) {
      window.clearTimeout(dislikeAdvanceTimerRef.current);
      dislikeAdvanceTimerRef.current = null;
    }
  }, []);

  useEffect(() => cancelDislikeAdvance, [cancelDislikeAdvance]);

  const telemetry = useShortsTelemetry({
    onFinalize: (ev) => {
      if (modeRef.current !== "recommend") return;
      recordShortsAnchorWatchEvent(anchorStateRef.current, ev.videoId, ev.kind);
    },
  });

  const handleQueueReset = useCallback(() => {
    queueSessionRef.current += 1;
    cancelDislikeAdvance();
    telemetry.flush({ keepalive: false, finalizeCurrent: true });
    resetShortsRecommendationAnchor(anchorStateRef.current);

    const root = containerRef.current;
    const observer = slideObserverRef.current;
    root?.querySelectorAll("[data-shorts-slide]").forEach((slide) => observer?.unobserve(slide));
    observer?.takeRecords();
    observedSlidesRef.current = new WeakSet();
    slideVisibilityRef.current.clear();

    playerPoolRef.current?.resetForQueueClear();
    slotRefCallbacks.current.clear();
    activeIndexRef.current = 0;
    activeVideoIdRef.current = "";
    browseDirectionRef.current = 1;
    userPausedIndexRef.current = null;
    viewportResizeAnchorIndexRef.current = null;
    pendingQueueTrimRef.current = null;
    queueTrimInProgressRef.current = false;
    pagerGestureActiveRef.current = false;
    if (useDocumentScroll) window.scrollTo({ top: 0, behavior: "auto" });
    else if (root) root.scrollTop = 0;
    setActiveIndex(0);
    setActiveReadyForPreload(false);
    setCacheableSourceIds(new Set());
    setCacheWindowHighIndex(-1);
    setHudText(null);
  }, [cancelDislikeAdvance, telemetry.flush, useDocumentScroll]);

  const {
    items,
    loading,
    empty,
    loadError,
    loadMore,
    trimQueueBefore,
    updateItemReaction,
  } = useShortsFeed(
    activeIndex,
    handleQueueReset,
    mode,
    {
      prepareAfterVideoId: async ({ mode: requestMode, isNewRound, signal }) => {
        // Flush finalized watch events and wait briefly for persistence so
        // the next snapshot/ranking reflects recently watched videos without racing.
        await telemetry.flush({ keepalive: false, maxWaitMs: 500, signal });
        if (isNewRound) {
          const currentId = activeVideoIdRef.current;
          if (currentId && !anchorStateRef.current.dislikedIds.has(currentId)) {
            return currentId;
          }
        }
        return requestMode === "recommend"
          ? readShortsAnchorVideoId(anchorStateRef.current)
          : undefined;
      },
      onCycleReset: () => {
        showHud("本轮已看完");
      },
    }
  );
  updateItemReactionRef.current = updateItemReaction;

  const activeItemKey = items[activeIndex] ? shortsQueueItemKey(items[activeIndex]) : "";
  const activeItemKeyRef = useRef(activeItemKey);
  activeItemKeyRef.current = activeItemKey;
  const activeVideoId = items[activeIndex]?.id ?? "";
  activeVideoIdRef.current = activeVideoId;
  const activeDurationSeconds = items[activeIndex]?.durationSeconds;

  useLayoutEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  useLayoutEffect(() => {
    telemetry.activate(activeVideoId, activeDurationSeconds);
  }, [activeDurationSeconds, activeVideoId, telemetry.activate]);

  const commitActiveIndex = useCallback((nextIndex: number) => {
    const previousIndex = activeIndexRef.current;
    if (nextIndex < 0 || nextIndex === previousIndex) return;
    browseDirectionRef.current = nextIndex > previousIndex ? 1 : -1;
    activeIndexRef.current = nextIndex;
    const activeVideo = playerPoolRef.current?.getActiveVideo();
    if (activeVideo && !activeVideo.paused) activeVideo.pause();
    setActiveReadyForPreload(false);
    setActiveIndex(nextIndex);
  }, []);

  const setUserPausedForIndex = useCallback((index: number, isPaused: boolean) => {
    if (isPaused) userPausedIndexRef.current = index;
    else if (userPausedIndexRef.current === index) userPausedIndexRef.current = null;
  }, []);

  const isVideoPausedByUser = useCallback(
    (index: number) => userPausedIndexRef.current === index,
    []
  );

  const handleMuteButtonClick = useCallback(() => {
    const activeVideo = playerPoolRef.current?.getActiveVideo();
    const next = !mutedRef.current;
    if (!next && isDesktop && volumeRef.current === 0) {
      const restoredVolume = lastAudibleVolumeRef.current;
      setVolume(restoredVolume);
      if (activeVideo) activeVideo.volume = restoredVolume;
    }
    if (activeVideo) {
      if (!useIOSSharedVideo) {
        applyVideoMutedState(activeVideo, next);
      } else {
        const canResumeActiveVideo = () =>
          playerPoolRef.current?.getActiveVideo() === activeVideo &&
          userPausedIndexRef.current !== activeIndexRef.current;
        normalizeVideoPlaybackRate(activeVideo);
        applyVideoMutedState(activeVideo, next);
        if (canResumeActiveVideo()) {
          activeVideo.play().catch(() => undefined);
        }
        stabilizeVideoAfterAudioToggle(activeVideo, canResumeActiveVideo);
      }
    }
    playerPoolRef.current?.unlockStandbyAudio();
    setMuted(next);
  }, [isDesktop, setMuted, useIOSSharedVideo]);

  const handleVolumeChange = useCallback(
    (nextVolume: number) => {
      const next = clamp(nextVolume, 0, 1);
      if (next > 0) lastAudibleVolumeRef.current = next;
      const activeVideo = playerPoolRef.current?.getActiveVideo();
      if (activeVideo) {
        activeVideo.volume = next;
        applyVideoMutedState(activeVideo, next === 0);
      }
      setVolume(next);
      if ((next === 0) !== mutedRef.current) setMuted(next === 0);
    },
    [setMuted]
  );

  const getActiveSlideElement = useCallback(() => {
    const root = containerRef.current;
    if (!root) return null;
    return root.querySelector<HTMLElement>(
      `[data-shorts-slide][data-index="${activeIndexRef.current}"]`
    );
  }, []);

  const handleSlideIntersections = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      if (
        usePagerGestures ||
        viewportResizeAnchorIndexRef.current !== null ||
        queueTrimInProgressRef.current
      ) {
        slideVisibilityRef.current.clear();
        return;
      }
      const bestIndex = slideVisibilityRef.current.update(
        entries,
        pagerGestureActiveRef.current
      );
      if (bestIndex >= 0 && bestIndex !== activeIndexRef.current) {
        commitActiveIndex(bestIndex);
      }
    },
    [commitActiveIndex, usePagerGestures]
  );

  const handlePagerGestureActiveChange = useCallback(
    (active: boolean, endReason?: ShortsPagerGestureEnd) => {
      pagerGestureActiveRef.current = active;
      if (!active && !usePagerGestures) {
        const observer = slideObserverRef.current;
        if (!observer) return;
        const entries = observer.takeRecords();
        if (endReason === "cancel") {
          slideVisibilityRef.current.clear();
          return;
        }
        handleSlideIntersections(entries);
      }
    },
    [handleSlideIntersections, usePagerGestures]
  );

  const { goToSlide } = useShortsSwipePager({
    resetKey: mode,
    enabled: usePagerGestures,
    containerRef,
    trackRef,
    usesDocumentScroll: useDocumentScroll,
    getAnchorSlide: getActiveSlideElement,
    onGestureActiveChange: handlePagerGestureActiveChange,
    onActiveIndexCommit: commitActiveIndex,
  });

  const {
    keyboardSeekPreview,
    keyboardFastPlaybackKey,
    registerKeyboardLikeHandler,
  } = useShortsKeyboard({
    resetKey: mode,
    containerRef,
    activeIndexRef,
    getActiveItemKey: () => activeItemKeyRef.current,
    onStep: (direction) => {
      const target = adjacentShortsSlide(getActiveSlideElement(), direction);
      if (target) goToSlide(target);
    },
    getVideoAtIndex,
    isVideoPausedByUser,
    setUserPausedForIndex,
    onToggleMute: handleMuteButtonClick,
    enableSidebarShortcuts: isDesktop,
    onToggleAutoAdvance: isDesktop ? () => setAutoAdvance((enabled) => !enabled) : undefined,
    onToggleClearScreen: isDesktop ? () => setClearScreen(!clearScreen) : undefined,
    onToggleFullscreen:
      isDesktop && fullscreenSupported
        ? () => {
            void (isFullscreen ? exitShortsFullscreen() : requestFullscreen());
          }
        : undefined,
    showHud,
    isWindowsShortsPlatform,
  });

  useEffect(() => {
    userPausedIndexRef.current = null;
  }, [activeItemKey]);

  const handleActiveReadyForPreload = useCallback((index: number) => {
    if (index === activeIndexRef.current) setActiveReadyForPreload(true);
  }, []);

  const handleActiveNeedsPriority = useCallback((index: number) => {
    if (index === activeIndexRef.current) setActiveReadyForPreload(false);
  }, []);

  // 统一通过按视频串行队列提交账号级三态 reaction，入队时记录当时的模式、会话世代与行为序号，避免跨 Tab 或慢网迟到确认污染推荐锚点。
  const handleReactionChange = useCallback(
    (
      videoId: string,
      nextReaction: VideoReaction,
      baseline: ShortsReactionSnapshot
    ) =>
      reactionQueueRef.current!.enqueue(videoId, nextReaction, baseline, {
        mode: modeRef.current,
        session: queueSessionRef.current,
        seq: nextShortsAnchorSequence(anchorStateRef.current),
      }),
    []
  );

  const getReactionState = useCallback(
    (
      videoId: string,
      serverReaction?: ShortsItem["reaction"],
      serverLikes?: number
    ): ShortsReactionSnapshot =>
      reactionQueueRef.current!.read(videoId, serverReaction, serverLikes),
    []
  );

  const subscribeReactionState = useCallback(
    (videoId: string, listener: ShortsReactionListener) =>
      reactionQueueRef.current!.subscribe(videoId, listener),
    []
  );

  useLayoutEffect(() => {
    if (!items[activeIndex]) return;
    setCacheWindowHighIndex((prev) => Math.max(prev, activeIndex));
  }, [activeIndex, items]);

  // 长会话队列裁剪：整批移除过旧空壳，平移媒体池索引并还原滚动视觉偏移。
  useLayoutEffect(() => {
    if (
      queueTrimInProgressRef.current ||
      viewportResizeAnchorIndexRef.current !== null ||
      getShortsQueueTrimCount(activeIndex, items.length) === 0
    ) {
      return;
    }

    const activeItem = items[activeIndex];
    if (!activeItem) return;
    const removeCount = getShortsQueueTrimCount(activeIndex, items.length);
    const nextActiveIndex = activeIndex - removeCount;
    queueTrimInProgressRef.current = true;
    const root = containerRef.current;

    pendingQueueTrimRef.current = {
      anchorKey: shortsQueueItemKey(activeItem),
      activeIndex: nextActiveIndex,
      offsetWithinAnchor: measureOffsetWithinActiveSlide(
        root,
        trackRef.current,
        activeIndex,
        useDocumentScroll
      ),
    };

    const observer = slideObserverRef.current;
    if (root && observer) {
      const slides = root.querySelectorAll<HTMLElement>("[data-shorts-slide]");
      for (let idx = 0; idx < removeCount && idx < slides.length; idx += 1) {
        observer.unobserve(slides[idx]);
      }
    }

    playerPoolRef.current?.clearSlots();
    slotRefCallbacks.current.clear();
    playerPoolRef.current?.rebaseIndices(removeCount);
    activeIndexRef.current = nextActiveIndex;
    setCacheWindowHighIndex((previous) =>
      previous < removeCount ? -1 : previous - removeCount
    );

    const pausedIndex = userPausedIndexRef.current;
    if (pausedIndex !== null) {
      userPausedIndexRef.current =
        pausedIndex < removeCount ? null : pausedIndex - removeCount;
    }

    const retainedVideoIDs = new Set(items.slice(removeCount).map((item) => item.id));
    setCacheableSourceIds((previous) => {
      const retained = new Set(
        [...previous].filter((videoID) => retainedVideoIDs.has(videoID))
      );
      return retained.size === previous.size ? previous : retained;
    });

    trimQueueBefore(removeCount);
    setActiveIndex(nextActiveIndex);
  }, [activeIndex, items, trimQueueBefore, useDocumentScroll]);

  useLayoutEffect(() => {
    const pending = pendingQueueTrimRef.current;
    if (!pending || activeIndex !== pending.activeIndex) return;
    const activeItem = items[activeIndex];
    if (!activeItem || shortsQueueItemKey(activeItem) !== pending.anchorKey) {
      pendingQueueTrimRef.current = null;
      queueTrimInProgressRef.current = false;
      return;
    }

    const root = containerRef.current;
    const slide = root
      ? [...root.querySelectorAll<HTMLElement>("[data-shorts-slide]")].find(
          (element) => element.dataset.feedKey === pending.anchorKey
        )
      : undefined;
    if (root && slide) {
      const track = trackRef.current;
      const top = track
        ? readShortsSlideTopWithinTrack(slide, track) + pending.offsetWithinAnchor
        : slide.offsetTop + pending.offsetWithinAnchor;
      if (useDocumentScroll) window.scrollTo({ top: Math.max(0, top), behavior: "auto" });
      else root.scrollTop = Math.max(0, top);
    }
    pendingQueueTrimRef.current = null;
    queueTrimInProgressRef.current = false;
  }, [activeIndex, items, useDocumentScroll]);

  // 视口尺寸变化期间锁住裁剪与（回退模式下的）IO 判定。
  useEffect(() => {
    let settleTimer: number | null = null;
    const handleViewportResize = () => {
      if (viewportResizeAnchorIndexRef.current === null) {
        viewportResizeAnchorIndexRef.current = activeIndexRef.current;
      }
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        viewportResizeAnchorIndexRef.current = null;
      }, 240);
    };
    window.addEventListener("resize", handleViewportResize);
    window.addEventListener("orientationchange", handleViewportResize);
    document.addEventListener("fullscreenchange", handleViewportResize);
    document.addEventListener("webkitfullscreenchange", handleViewportResize);
    return () => {
      window.removeEventListener("resize", handleViewportResize);
      window.removeEventListener("orientationchange", handleViewportResize);
      document.removeEventListener("fullscreenchange", handleViewportResize);
      document.removeEventListener("webkitfullscreenchange", handleViewportResize);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      viewportResizeAnchorIndexRef.current = null;
    };
  }, []);

  // 仅在 ?shortsPager=0 回退原生滚动时挂载 IntersectionObserver。
  useEffect(() => {
    if (usePagerGestures) return;
    const root = containerRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(handleSlideIntersections, {
      root: null,
      threshold: [0.6, 0.85],
    });
    slideObserverRef.current = observer;
    return () => {
      slideObserverRef.current = null;
      observedSlidesRef.current = new WeakSet();
      observer.disconnect();
      slideVisibilityRef.current.clear();
    };
  }, [handleSlideIntersections, usePagerGestures]);

  useEffect(() => {
    if (usePagerGestures) return;
    const observer = slideObserverRef.current;
    const root = containerRef.current;
    if (!observer || !root) return;
    root.querySelectorAll<HTMLElement>("[data-shorts-slide]").forEach((el) => {
      if (observedSlidesRef.current.has(el)) return;
      observedSlidesRef.current.add(el);
      observer.observe(el);
    });
  }, [items.length, usePagerGestures]);

  const videoWindow = getVideoWindowBounds(cacheWindowHighIndex, items.length);

  // 绘制前把活跃视频挂载到当前屏插槽并提升已预载元素。
  useLayoutEffect(() => {
    playerPoolRef.current?.syncActive({
      items,
      activeIndex,
      muted: mutedRef.current,
      volume: isDesktop ? volumeRef.current : undefined,
    });
  }, [activeIndex, isDesktop, items]);

  // 绘制后安排非活跃预载和窗口缓存，不抢占切屏主线程帧预算。
  useEffect(() => {
    playerPoolRef.current?.syncStandby({
      items,
      activeIndex,
      browseDirection: browseDirectionRef.current,
      activeReadyForPreload,
      cacheWindow: videoWindow,
      cachedIds: cacheableSourceIds,
      muted: mutedRef.current,
      volume: isDesktop ? volumeRef.current : undefined,
    });
  }, [
    activeIndex,
    activeReadyForPreload,
    cacheableSourceIds,
    isDesktop,
    items,
    videoWindow.end,
    videoWindow.start,
  ]);

  // 滚动窗口直链预热：当前视频缓冲健康后，向后端预解析紧邻的未预热云盘链接。
  useEffect(() => {
    if (!activeReadyForPreload || items.length === 0) return;
    const upcoming: string[] = [];
    const direction = browseDirectionRef.current;
    for (let step = 1; step <= ROLLING_PREWARM_LOOKAHEAD + 1; step += 1) {
      const candidate = items[activeIndex + direction * step];
      if (!candidate || prewarmedIdsRef.current.has(candidate.id)) continue;
      upcoming.push(candidate.id);
      if (upcoming.length >= ROLLING_PREWARM_LOOKAHEAD) break;
    }
    if (upcoming.length === 0) return;
    for (const id of upcoming) prewarmedIdsRef.current.add(id);
    const controller = new AbortController();
    void prewarmShorts(upcoming, { signal: controller.signal }).catch(() => {
      // 预热失败静默忽略，真实播放时仍会实时解析。
    });
    return () => controller.abort();
  }, [activeIndex, activeReadyForPreload, items]);

  useEffect(() => {
    playerPoolRef.current?.applyMuted(muted);
  }, [items.length, muted]);

  useEffect(() => {
    playerPoolRef.current?.applyVolume(isDesktop ? volume : undefined);
  }, [isDesktop, volume]);

  // 将当前活跃短视频接入系统媒体控制（锁屏/耳机线控切条）和播放期防息屏。
  useEffect(() => {
    const activeItem = items[activeIndex];
    const activeVideo = playerPoolRef.current?.getActiveVideo();
    if (!activeItem || !activeVideo) return;

    const mediaSession = bindVideoMediaSession(activeVideo, {
      title: activeItem.title || "短视频",
      artworkSrc: activeItem.poster,
      onPlay: () => {
        setUserPausedForIndex(activeIndex, false);
        void activeVideo.play().catch(() => undefined);
      },
      onPause: () => {
        setUserPausedForIndex(activeIndex, true);
        activeVideo.pause();
      },
      onPreviousTrack:
        activeIndex > 0
          ? () => {
              const target = adjacentShortsSlide(getActiveSlideElement(), -1);
              if (target) goToSlide(target);
            }
          : undefined,
      onNextTrack:
        activeIndex < items.length - 1
          ? () => {
              const target = adjacentShortsSlide(getActiveSlideElement(), 1);
              if (target) goToSlide(target);
            }
          : undefined,
    });
    const unbindWakeLock = bindPlaybackWakeLock(activeVideo);

    return () => {
      unbindWakeLock();
      mediaSession.dispose();
    };
  }, [activeIndex, activeItemKey, getActiveSlideElement, goToSlide, items, setUserPausedForIndex]);

  useLayoutEffect(() => {
    return () => {
      playerPoolRef.current?.destroy();
      playerPoolRef.current = null;
    };
  }, []);

  useEffect(() => {
    document.title = "短视频";
  }, []);

  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlScrollbarGutter = html.style.scrollbarGutter;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyBg = body.style.background;
    const prevScrollRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    html.style.scrollbarGutter = "auto";
    if (useDocumentScroll) {
      html.classList.add("shorts-document-scroll");
      body.classList.add("shorts-document-scroll");
      if (usePagerGestures) {
        html.classList.add("is-pager-driven");
        body.classList.add("is-pager-driven");
      }
    } else {
      html.style.overflow = "hidden";
      body.style.overflow = "hidden";
      body.style.background = "#000";
    }

    let prevThemeColor: string | null = null;
    let themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const createdMeta = !themeMeta;
    if (!themeMeta) {
      themeMeta = document.createElement("meta");
      themeMeta.name = "theme-color";
      document.head.appendChild(themeMeta);
    } else {
      prevThemeColor = themeMeta.content;
    }
    themeMeta.content = "#000000";

    return () => {
      html.classList.remove("shorts-document-scroll");
      body.classList.remove("shorts-document-scroll");
      html.classList.remove("is-pager-driven");
      body.classList.remove("is-pager-driven");
      html.style.overflow = prevHtmlOverflow;
      html.style.scrollbarGutter = prevHtmlScrollbarGutter;
      body.style.overflow = prevBodyOverflow;
      body.style.background = prevBodyBg;
      window.history.scrollRestoration = prevScrollRestoration;
      if (themeMeta) {
        if (createdMeta) themeMeta.remove();
        else if (prevThemeColor !== null) themeMeta.content = prevThemeColor;
      }
    };
  }, [useDocumentScroll, usePagerGestures]);

  const handleDislikeSuccess = useCallback(
    (itemKey: string) => {
      cancelDislikeAdvance();
      if (!isShortsSeenCycleMode(modeRef.current)) return;
      dislikeAdvanceTimerRef.current = window.setTimeout(() => {
        dislikeAdvanceTimerRef.current = null;
        if (activeItemKeyRef.current !== itemKey) return;
        const root = containerRef.current;
        if (!root) return;
        const current = [
          ...root.querySelectorAll<HTMLElement>("[data-shorts-slide]"),
        ].find((element) => element.dataset.feedKey === itemKey);
        const nextSlide = adjacentShortsSlide(current ?? null, 1);
        if (nextSlide) goToSlide(nextSlide);
      }, 500);
    },
    [cancelDislikeAdvance, goToSlide]
  );

  const handleHideSuccess = useCallback(
    (itemKey: string) => {
      setTimeout(() => {
        const root = containerRef.current;
        if (!root) return;
        const current = [
          ...root.querySelectorAll<HTMLElement>("[data-shorts-slide]"),
        ].find((element) => element.dataset.feedKey === itemKey);
        const nextSlide = adjacentShortsSlide(current ?? null, 1);
        if (nextSlide) goToSlide(nextSlide);
      }, 700);
    },
    [goToSlide]
  );

  const activeItemBytesPerSecond = averageBytesPerSecond(items[activeIndex] ?? {});

  return (
    <div
      className={`shorts-page${useDocumentScroll ? " is-document-scroll" : ""}${
        usePagerGestures ? " is-pager-driven" : ""
      }${legacyVideoTransitionEnabled ? " has-video-transition" : ""}`}
      data-clear-screen={clearScreen}
      data-fullscreen={isFullscreen}
    >
      <div className="shorts-media-parking" ref={mediaParkingRef} aria-hidden="true" />
      <ShortsDesktopSidebar
        isAdmin={isAdmin}
        mode={mode}
        isDesktop={isDesktop}
        onModeChange={onModeChange}
        onHomeClick={handleBackToHomeClick}
        onRouteClick={handleRouteClick}
      />
      <header className="shorts-header">
        {isDesktop && isFullscreen && (
          <ShortsFullscreenExit onExit={() => void exitShortsFullscreen()} />
        )}
        <ShortsTooltip label="返回首页" placement="bottom">
          <Link
            to="/"
            className="shorts-header__back"
            aria-label="返回首页"
            onClick={handleBackToHomeClick}
          >
            <ChevronLeft size={28} strokeWidth={2.5} />
            <span className="shorts-header__back-label">返回首页</span>
          </Link>
        </ShortsTooltip>
        <div className="shorts-header__actions">
          {fullscreenSupported && !isFullscreen && (
            <ShortsTooltip label="进入全屏" shortcut={SHORTS_CONTROL_SHORTCUTS.fullscreen} placement="bottom">
              <button
                type="button"
                className="shorts-header__icon-btn shorts-header__fullscreen"
                aria-label="进入全屏"
                aria-keyshortcuts={SHORTS_CONTROL_SHORTCUTS.fullscreen}
                onClick={(event) => {
                  event.stopPropagation();
                  void requestFullscreen();
                }}
              >
                <Maximize size={24} strokeWidth={2.25} />
              </button>
            </ShortsTooltip>
          )}
          <ShortsTooltip
            label={muted ? "取消静音" : "静音"}
            shortcut="M"
            placement="bottom"
            disabled={items.length === 0}
          >
            <button
              type="button"
              className="shorts-header__icon-btn"
              aria-label={muted ? "取消静音" : "静音"}
              aria-keyshortcuts="M"
              disabled={items.length === 0}
              onClick={(e) => {
                e.stopPropagation();
                handleMuteButtonClick();
              }}
            >
              {muted ? (
                <VolumeX size={26} strokeWidth={2.25} />
              ) : (
                <Volume2 size={26} strokeWidth={2.25} />
              )}
            </button>
          </ShortsTooltip>
        </div>
      </header>

      {hudText && (
        <div
          key={hudText.id}
          className={`shorts-hud-toast${hudText.variant === "copy" ? " is-copy" : ""}`}
          role="status"
          aria-live="polite"
        >
          {hudText.icon}
          <span>{hudText.text}</span>
        </div>
      )}

      {isWindowsShortsPlatform && keyboardSeekPreview?.itemKey === activeItemKey && (
        <div className="shorts-keyboard-seek-time" aria-live="polite">
          {formatClock(keyboardSeekPreview.currentTime)} /{" "}
          {formatClock(keyboardSeekPreview.duration)}
        </div>
      )}

      {debugHudEnabled && (
        <ShortsDebugHud
          activeIndex={activeIndex}
          itemCount={items.length}
          itemId={items[activeIndex]?.id ?? null}
          getActiveVideo={() => playerPoolRef.current?.getActiveVideo() ?? null}
          getStandbyVideo={() => playerPoolRef.current?.getStandbyVideo() ?? null}
          getLoopState={() => loopDebugProbeRef.current?.() ?? null}
          windowStart={videoWindow.start}
          windowEnd={videoWindow.end}
          activeReadyForPreload={activeReadyForPreload}
          preloadBufferSeconds={preloadBufferSecondsFor(activeItemBytesPerSecond)}
          activeBytesPerSecond={activeItemBytesPerSecond}
          cachedSourceCount={cacheableSourceIds.size}
          muted={muted}
          usesIOSSharedVideo={useIOSSharedVideo}
          usesDocumentScroll={useDocumentScroll}
        />
      )}

      <div
        className={`shorts-feed${usePagerGestures ? " is-pager-driven" : ""}`}
        id="shorts-feed"
        role="tabpanel"
        aria-labelledby={isVisibleShortsFeedTab(mode) ? `shorts-tab-${mode}` : undefined}
        aria-label={isVisibleShortsFeedTab(mode) ? undefined : "短视频列表"}
        ref={containerRef}
      >
        <div className="shorts-feed__track" ref={trackRef}>
          {loading && items.length === 0 && !empty && !loadError && (
            <div className="shorts-empty shorts-loading" aria-live="polite">
              <div className="shorts-empty__content">
                <ShortsLoadingSpinner size={30} />
                <p>正在加载短视频</p>
              </div>
            </div>
          )}

          {loadError && items.length === 0 && (
            <div className="shorts-empty" role="alert">
              <div className="shorts-empty__content">
                <p>短视频加载失败，请检查网络后重试</p>
                <button
                  type="button"
                  className="shorts-empty__link"
                  onClick={() => void loadMore()}
                >
                  重新加载
                </button>
              </div>
            </div>
          )}

          {empty && items.length === 0 && (
            <div className="shorts-empty">
              <AdminEmptyVisual
                variant="empty"
                text={shortsEmptyText(mode)}
                className="shorts-empty__visual"
              />
            </div>
          )}

          {items.map((item, index) => {
            const itemKey = shortsQueueItemKey(item);
            const isActiveSlide = index === activeIndex;
            const preloadOffset = index - activeIndex;
            const { shouldMount, shouldRetainCached } = planSlideMedia({
              offset: preloadOffset,
              inCacheWindow: index >= videoWindow.start && index <= videoWindow.end,
              activeReadyForPreload,
              cached: cacheableSourceIds.has(item.id),
              hasPlaybackUrl: Boolean(item.playbackUrl),
              usesSharedVideo: useIOSSharedVideo,
            });
            const shouldRenderContent =
              Math.abs(preloadOffset) <= SLIDE_CONTENT_WINDOW_RADIUS ||
              shouldMount ||
              shouldRetainCached;

            return (
              <ShortsSlide
                key={itemKey}
                item={item}
                itemKey={itemKey}
                index={index}
                isActive={isActiveSlide}
                isDesktop={isDesktop}
                usesIOSLoopControl={useIOSSharedVideo}
                canGoPrevious={index > 0}
                canGoNext={index < items.length - 1}
                shouldRenderContent={shouldRenderContent}
                keyboardSeekPreview={
                  keyboardSeekPreview?.itemKey === itemKey ? keyboardSeekPreview : undefined
                }
                keyboardFastPlayback={keyboardFastPlaybackKey === itemKey}
                videoSlotRef={setVideoSlotRef(index)}
                getVideoForIndex={getVideoForSlide}
                muted={muted}
                playWithAudioFallback={playWithAudioFallback}
                onToggleMute={handleMuteButtonClick}
                volume={isDesktop && isActiveSlide ? volume : undefined}
                onVolumeChange={handleVolumeChange}
                autoAdvance={isDesktop && autoAdvance}
                onAutoAdvanceChange={setAutoAdvance}
                playbackRate={isDesktop ? playbackRate : 1}
                onPlaybackRateChange={setPlaybackRate}
                clearScreen={clearScreen}
                fullscreenSupported={fullscreenSupported}
                isFullscreen={isFullscreen}
                onRequestFullscreen={requestFullscreen}
                onClearScreenChange={setClearScreen}
                onReactionChange={handleReactionChange}
                getReactionState={getReactionState}
                subscribeReactionState={subscribeReactionState}
                onDislikeSuccess={handleDislikeSuccess}
                onCancelDislikeAdvance={cancelDislikeAdvance}
                registerKeyboardLikeHandler={registerKeyboardLikeHandler}
                canHide={isAdmin}
                onHideSuccess={handleHideSuccess}
                onGoToSlide={goToSlide}
                onActiveReadyForPreload={handleActiveReadyForPreload}
                onActiveNeedsPriority={handleActiveNeedsPriority}
                onSourceCached={handleSourceCached}
                onUserPausedChange={setUserPausedForIndex}
                isVideoPausedByUser={isVideoPausedByUser}
                viewedIdsRef={viewedIdsRef}
                telemetry={telemetry.slideCallbacks}
                onRouteClick={handleRouteClick}
                showHud={showHud}
                onShareCopied={handleShareCopied}
                loopDebugProbeRef={debugHudEnabled ? loopDebugProbeRef : undefined}
              />
            );
          })}

          {loadError && items.length > 0 && (
            <div className="shorts-empty" role="alert">
              <div className="shorts-empty__content">
                <p>后续视频加载失败</p>
                <button
                  type="button"
                  className="shorts-empty__link"
                  onClick={() => void loadMore()}
                >
                  重试加载
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
