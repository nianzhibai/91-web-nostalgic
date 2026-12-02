import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
} from "react-router";
import { AppShell } from "@/components/AppShell";
import { Tooltip } from "@/components/Tooltip";
import { VideoDetailLoading } from "@/components/VideoDetailLoading";
import { VideoPlayer } from "@/components/VideoPlayer";
import { VideoActions } from "@/components/VideoActions";
import { VideoMetaHeader } from "@/components/VideoMetaHeader";
import { VideoInfoPanel } from "@/components/VideoInfoPanel";
import { MobileVideoCollection } from "@/components/MobileVideoCollection";
import { RecommendedRail } from "@/components/RecommendedRail";
import {
  consumePrefetchedVideoDetail,
  consumePrefetchedVideoRecommendations,
  fetchTags,
  fetchVideoCollectionSummary,
  fetchVideoDetail,
  fetchVideoRecommendations,
  fetchVideoSubtitles,
  readCachedTags,
  recordView,
  updateVideoTags,
  type VideoReactionResult,
} from "@/data/videos";
import * as adminApi from "@/admin/api";
import {
  deleteVideo,
  deleteVideoWithSources,
  deletionScopeSummary,
  type SourceDeletionOutcome,
  type VideoDeletionPreview,
} from "@/admin/videoDeletion";
import { buildVideoSourceNameMap } from "@/admin/videoSourceNames";
import { useAuth } from "@/admin/AuthContext";
import { AdminEmptyVisual } from "@/admin/AdminEmptyVisual";
import { useDocumentScrollLock } from "@/lib/useDocumentScrollLock";
import { useNativeBackHandler } from "@/lib/useNativeBack";
import { resolveVideoReturnPath } from "@/lib/videoReturnPath";
import { readVideoListingBackground } from "@/lib/videoListingBackground";
import { navigationHistory } from "@/lib/navigationHistory";
import {
  filterDeletedVideos,
  getDeletedVideoIDs,
  isVideoDeleted,
  subscribeVideoDeletions,
} from "@/lib/videoDeletions";
import { scrollPageTo, usePageScrollRoot } from "@/lib/pageScroll";
import { subscribeSessionCleanup } from "@/lib/sessionCleanup";
import { useShortsTelemetry } from "@/lib/useShortsTelemetry";
import type {
  TagItem,
  VideoCollectionSummary,
  VideoDetail,
  VideoItem,
} from "@/types";
import "@/styles/video-detail-dialogs.css";

const DETAIL_CACHE_LIMIT = 20;
const RECOMMENDATIONS_CACHE_LIMIT = 80;
const COLLECTION_SUMMARY_CACHE_LIMIT = 20;

type VideoDetailSnapshot = {
  detail: VideoDetail;
};

const cachedVideoDetailsByID = new Map<string, VideoDetailSnapshot>();
const cachedRecommendationsByID = new Map<string, VideoItem[]>();
const cachedCollectionSummariesByID = new Map<
  string,
  VideoCollectionSummary | null
>();

subscribeVideoDeletions((id) => {
  forgetVideoDetail(id);
  for (const [key, videos] of cachedRecommendationsByID) {
    cachedRecommendationsByID.set(key, filterDeletedVideos(videos));
  }
  // Summaries have no member IDs; invalidate them to refresh counts/indices.
  cachedCollectionSummariesByID.clear();
});

subscribeSessionCleanup(() => {
  cachedVideoDetailsByID.clear();
  cachedRecommendationsByID.clear();
  cachedCollectionSummariesByID.clear();
});

function readCachedVideoDetail(id: string): VideoDetailSnapshot | null {
  if (isVideoDeleted(id)) return null;
  return cachedVideoDetailsByID.get(id) ?? null;
}

function rememberVideoDetail(snapshot: VideoDetailSnapshot) {
  const id = snapshot.detail.id;
  if (isVideoDeleted(id)) return;
  cachedVideoDetailsByID.delete(id);
  cachedVideoDetailsByID.set(id, snapshot);

  if (cachedVideoDetailsByID.size > DETAIL_CACHE_LIMIT) {
    const oldestID = cachedVideoDetailsByID.keys().next().value;
    if (oldestID) cachedVideoDetailsByID.delete(oldestID);
  }
}

function forgetVideoDetail(id: string) {
  cachedVideoDetailsByID.delete(id);
  cachedRecommendationsByID.delete(id);
  cachedCollectionSummariesByID.delete(id);
}

function rememberCollectionSummary(
  id: string,
  summary: VideoCollectionSummary | null
) {
  cachedCollectionSummariesByID.delete(id);
  cachedCollectionSummariesByID.set(id, summary);
  if (cachedCollectionSummariesByID.size > COLLECTION_SUMMARY_CACHE_LIMIT) {
    const oldestID = cachedCollectionSummariesByID.keys().next().value;
    if (oldestID) cachedCollectionSummariesByID.delete(oldestID);
  }
}

function readCachedRecommendations(id: string): VideoItem[] | null {
  return cachedRecommendationsByID.get(id) ?? null;
}

function rememberRecommendations(id: string, videos: VideoItem[]) {
  if (cachedRecommendationsByID.has(id)) return;
  if (cachedRecommendationsByID.size >= RECOMMENDATIONS_CACHE_LIMIT) {
    const oldestID = cachedRecommendationsByID.keys().next().value;
    if (oldestID) cachedRecommendationsByID.delete(oldestID);
  }
  cachedRecommendationsByID.set(id, filterDeletedVideos(videos));
}

export default function VideoDetailPage() {
  const { id } = useParams<{ id: string }>();

  // 参数变化时明确卸载上一台播放器；JSON 快照由下面的轻量缓存恢复。
  return <VideoDetailContent key={id ?? "missing"} id={id} />;
}

function VideoDetailContent({ id }: { id?: string }) {
  const deletedVideoIDs = useSyncExternalStore(
    subscribeVideoDeletions,
    getDeletedVideoIDs,
    getDeletedVideoIDs
  );
  const scrollRootRef = usePageScrollRoot();
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  // VideoDetailContent is keyed by video id. Freeze how this video was entered
  // so same-video history layers (such as the mobile collection sheet) do not
  // restart detail loading or reset the document scroll position.
  const [entryNavigationType] = useState(navigationType);
  const { isAdmin } = useAuth();
  const locationState = location.state as { from?: unknown } | null;
  const [initialSnapshot] = useState<VideoDetailSnapshot | null>(() =>
    id ? readCachedVideoDetail(id) : null
  );
  const [detail, setDetail] = useState<VideoDetail | null>(
    initialSnapshot?.detail ?? null
  );
  const [initialRecommendations] = useState<VideoItem[] | null>(() =>
    id ? readCachedRecommendations(id) : null
  );
  const [recommendations, setRecommendations] = useState<VideoItem[]>(
    initialRecommendations ?? []
  );
  const visibleRecommendations = useMemo(
    () => filterDeletedVideos(recommendations, deletedVideoIDs),
    [recommendations, deletedVideoIDs]
  );
  const [recommendationsLoading, setRecommendationsLoading] = useState(
    !!id && initialRecommendations === null
  );
  const [recommendationsError, setRecommendationsError] = useState("");
  const [recommendationsLoadVersion, setRecommendationsLoadVersion] =
    useState(0);
  const [availableTags, setAvailableTags] = useState<TagItem[]>(
    () => readCachedTags() ?? []
  );
  const availableTagsRef = useRef<TagItem[]>(availableTags);
  availableTagsRef.current = availableTags;
  const availableTagsRequestRef = useRef(0);
  const [availableTagsLoading, setAvailableTagsLoading] = useState(false);
  const [availableTagsError, setAvailableTagsError] = useState("");
  const [collectionSummary, setCollectionSummary] =
    useState<VideoCollectionSummary | null>(() =>
      id ? (cachedCollectionSummariesByID.get(id) ?? null) : null
    );
  const [loading, setLoading] = useState(initialSnapshot === null);
  const [detailError, setDetailError] = useState("");
  const [detailLoadVersion, setDetailLoadVersion] = useState(0);
  const [tagSaving, setTagSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteSource, setDeleteSource] = useState(false);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [deleteSavingAction, setDeleteSavingAction] = useState<"current" | "all" | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deletePreview, setDeletePreview] = useState<{
    preview: VideoDeletionPreview;
    scopeChanged: boolean;
  } | null>(null);
  const [deleteDriveNames, setDeleteDriveNames] = useState<Map<string, string>>(
    () => buildVideoSourceNameMap([])
  );
  const reactionSnapshotRef = useRef<
    (VideoReactionResult & { videoId: string }) | null
  >(null);
  const telemetry = useShortsTelemetry({ source: "detail" });

  useLayoutEffect(() => {
    if (!detail) return;
    telemetry.activate(
      detail.id,
      detail.durationSeconds > 0 ? detail.durationSeconds : undefined
    );
  }, [detail?.id, detail?.durationSeconds, telemetry.activate]);

  useDocumentScrollLock(deleteOpen && isAdmin);
  useNativeBackHandler(deleteOpen && isAdmin, handleCloseDelete);

  useEffect(() => {
    if (!id) {
      setLoading(false);
      setDetailError("");
      document.title = "视频不存在";
      return;
    }
    let active = true;
    if (entryNavigationType !== "POP") {
      scrollPageTo(scrollRootRef, { top: 0, behavior: "auto" });
    }
    if (initialSnapshot) {
      // effect 中更新最近使用顺序，保持 React 的 state initializer 无副作用。
      rememberVideoDetail(initialSnapshot);
      document.title = initialSnapshot.detail.title;
    }

    if (!initialSnapshot) setLoading(true);
    setDetailError("");

    // 命中快照时保留当前画面，在后台静默校验最新详情。
    // 字幕只在用户打开播放器的字幕菜单后请求。
    const prefetchedDetail =
      detailLoadVersion === 0 ? consumePrefetchedVideoDetail(id) : null;
    const detailRequest = prefetchedDetail ?? fetchVideoDetail(id);

    detailRequest
      .then((d) => {
        if (!active) return;
        let stableDetail = isVideoDeleted(id) ? null : d;
        const localReaction = reactionSnapshotRef.current;
        if (stableDetail && localReaction?.videoId === stableDetail.id) {
          stableDetail = {
            ...stableDetail,
            reaction: localReaction.reaction,
            likes: localReaction.likes,
            dislikes: localReaction.dislikes,
          };
        }

        if (stableDetail) {
          rememberVideoDetail({ detail: stableDetail });
        } else {
          forgetVideoDetail(id);
        }
        setDetail(stableDetail);
        setDetailError("");
        setLoading(false);
        document.title = stableDetail ? stableDetail.title : "视频不存在";
      })
      .catch(() => {
        if (!active) return;
        // Preserve a cached detail during a transient outage. Without a cache,
        // show a retryable failure state instead of claiming the video is gone.
        setDetailError("视频信息暂时无法加载，请稍后重试");
        setLoading(false);
        if (!initialSnapshot) document.title = "视频加载失败";
      });
    return () => {
      active = false;
    };
  }, [
    detailLoadVersion,
    entryNavigationType,
    id,
    initialSnapshot,
    scrollRootRef,
  ]);

  useEffect(() => {
    if (!id) {
      setRecommendations([]);
      setRecommendationsLoading(false);
      setRecommendationsError("");
      return;
    }
    if (initialRecommendations !== null && recommendationsLoadVersion === 0) {
      consumePrefetchedVideoRecommendations(id);
      setRecommendationsLoading(false);
      setRecommendationsError("");
      return;
    }

    const controller = new AbortController();
    let active = true;
    const prefetchedRecommendations =
      recommendationsLoadVersion === 0
        ? consumePrefetchedVideoRecommendations(id)
        : null;
    const recommendationsRequest =
      prefetchedRecommendations ??
      fetchVideoRecommendations(id, { signal: controller.signal });

    setRecommendationsLoading(true);
    setRecommendationsError("");
    recommendationsRequest
      .then((videos) => {
        if (!active) return;
        rememberRecommendations(id, videos);
        setRecommendations(cachedRecommendationsByID.get(id) ?? videos);
      })
      .catch((error: unknown) => {
        if (
          active &&
          !(error instanceof DOMException && error.name === "AbortError")
        ) {
          setRecommendationsError("推荐视频加载失败，请稍后重试");
        }
      })
      .finally(() => {
        if (active) setRecommendationsLoading(false);
      });

    return () => {
      active = false;
      if (!prefetchedRecommendations) controller.abort();
    };
  }, [id, initialRecommendations, recommendationsLoadVersion]);

  const loadAvailableTags = useCallback(
    (options?: { showLoading?: boolean }) => {
      if (!isAdmin) {
        setAvailableTagsLoading(false);
        setAvailableTagsError("");
        return;
      }

      const cached = readCachedTags();
      if (cached !== null) {
        setAvailableTags(cached);
      }
      const hasVisibleTags = cached !== null || availableTagsRef.current.length > 0;
      const showLoading = options?.showLoading ?? !hasVisibleTags;
      if (showLoading) {
        setAvailableTagsLoading(true);
      }
      setAvailableTagsError("");

      const requestId = ++availableTagsRequestRef.current;
      fetchTags({ force: true })
        .then((tagList) => {
          if (availableTagsRequestRef.current !== requestId) return;
          setAvailableTags(tagList);
          setAvailableTagsError("");
        })
        .catch(() => {
          if (availableTagsRequestRef.current !== requestId) return;
          if (!hasVisibleTags) {
            setAvailableTagsError("标签加载失败，请稍后重试");
          }
        })
        .finally(() => {
          if (availableTagsRequestRef.current === requestId) {
            setAvailableTagsLoading(false);
          }
        });
    },
    [isAdmin]
  );

  useEffect(() => {
    if (!isAdmin) {
      availableTagsRequestRef.current += 1;
      setAvailableTagsLoading(false);
      setAvailableTagsError("");
    }
    return () => {
      availableTagsRequestRef.current += 1;
    };
  }, [isAdmin]);

  useEffect(() => {
    if (!id || deletedVideoIDs.has(id) || !detail?.collectionCandidate) {
      if (id) cachedCollectionSummariesByID.delete(id);
      setCollectionSummary(null);
      return;
    }

    const controller = new AbortController();
    let active = true;
    fetchVideoCollectionSummary(id, { signal: controller.signal })
      .then((summary) => {
        if (!active) return;
        rememberCollectionSummary(id, summary);
        setCollectionSummary(summary);
      })
      .catch((error: unknown) => {
        if (
          active &&
          !(error instanceof DOMException && error.name === "AbortError")
        ) {
          setCollectionSummary(
            cachedCollectionSummariesByID.get(id) ?? null
          );
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [detail?.collectionCandidate, id, deletedVideoIDs]);

  async function handleCreateTag(label: string): Promise<string> {
    const created = await adminApi.createTag(label);
    let canonicalLabel = created.label?.trim() || label.trim();
    const normalizedCreated = canonicalLabel.toLowerCase();
    const requestId = ++availableTagsRequestRef.current;
    // Superseding any in-flight loadAvailableTags request must explicitly
    // release its loading flag rather than relying on UI disabled guards.
    setAvailableTagsLoading(false);
    try {
      const refreshed = await fetchTags({ force: true });
      const matched = refreshed.find(
        (tag) => tag.label.trim().toLowerCase() === normalizedCreated
      );
      if (matched) canonicalLabel = matched.label;
      if (availableTagsRequestRef.current === requestId) {
        setAvailableTags(refreshed);
      }
    } catch {
      if (availableTagsRequestRef.current === requestId) {
        setAvailableTags((current) =>
          current.some(
            (tag) => tag.label.trim().toLowerCase() === normalizedCreated
          )
            ? current
            : [...current, { id: `new:${canonicalLabel}`, label: canonicalLabel, count: 0 }]
        );
      }
    }
    setAvailableTagsError("");
    return canonicalLabel;
  }

  async function handleTagsChange(nextTags: string[]) {
    if (!detail) return;
    setTagSaving(true);
    try {
      const videoID = detail.id;
      const updated = await updateVideoTags(videoID, nextTags);
      // Tag changes affect multi-signal related recommendations on the server;
      // drop the cached rail for this video so future visits fetch fresh items.
      cachedRecommendationsByID.delete(videoID);
      // Merge into the latest detail: reactions or a background refresh may
      // have landed while the request was in flight.
      setDetail((current) => {
        if (!current || current.id !== videoID) return current;
        const nextDetail = { ...current, tags: updated.tags ?? [] };
        rememberVideoDetail({ detail: nextDetail });
        return nextDetail;
      });
    } finally {
      setTagSaving(false);
    }
  }

  function handleOpenDelete() {
    if (!isAdmin || !detail || deleteSaving) return;
    setDeleteSource(false);
    setDeleteError("");
    setDeletePreview(null);
    setDeleteOpen(true);
  }

  function handleCloseDelete() {
    if (deleteSaving) return;
    setDeleteOpen(false);
    setDeletePreview(null);
    setDeleteError("");
  }

  function finishAfterDelete() {
    // Deletion still propagates if the user left during the request, but it
    // must not redirect a different page when that request finishes.
    if (!navigationHistory.isCurrent(location.key)) return;
    const background = readVideoListingBackground(location.state);
    const delta = background
      ? navigationHistory.backDelta(location.key, background.key)
      : null;
    if (delta !== null) {
      navigate(delta);
      return;
    }
    const from = typeof locationState?.from === "string" ? locationState.from : null;
    navigate(resolveVideoReturnPath(from), { replace: true });
  }

  async function loadDeleteDriveNames() {
    const [drives, crawlers] = await Promise.all([
      adminApi.listDrives().catch(() => []),
      adminApi.listCrawlers().catch(() => []),
    ]);
    setDeleteDriveNames(buildVideoSourceNameMap(drives, crawlers));
  }

  async function applySourceDeletionOutcome(outcome: SourceDeletionOutcome) {
    if (outcome.status === "deleted") {
      finishAfterDelete();
      return;
    }
    if (outcome.status === "choose") {
      await loadDeleteDriveNames();
      setDeletePreview({ preview: outcome.preview, scopeChanged: outcome.scopeChanged });
    } else {
      // One file remains: back to the plain confirmation with sources still checked.
      setDeletePreview(null);
      setDeleteError("源文件范围已变化，请重新确认删除。");
    }
    setDeleteSaving(false);
  }

  async function handleConfirmDelete() {
    if (!detail || deleteSaving) return;
    setDeleteSaving(true);
    setDeleteError("");
    try {
      if (deleteSource) {
        await applySourceDeletionOutcome(await deleteVideoWithSources(detail.id));
      } else {
        await deleteVideo(detail.id, { deleteSource: false });
        finishAfterDelete();
      }
    } catch (error) {
      setDeleteError(
        error instanceof Error && error.message
          ? error.message
          : deleteSource
            ? "删除失败，源文件未能删除，请检查存储权限"
            : "删除失败，请稍后重试。"
      );
      setDeleteSaving(false);
    }
  }

  async function handleConfirmDeleteWithChoice(includeDuplicates: boolean) {
    if (!detail || !deletePreview || deleteSaving) return;
    setDeleteSaving(true);
    setDeleteSavingAction(includeDuplicates ? "all" : "current");
    setDeleteError("");
    try {
      await applySourceDeletionOutcome(
        await deleteVideoWithSources(detail.id, { preview: deletePreview.preview, includeDuplicates })
      );
    } catch (error) {
      setDeleteError(
        error instanceof Error && error.message
          ? error.message
          : "删除失败，源文件未能删除，请检查存储权限"
      );
      setDeleteSaving(false);
    } finally {
      setDeleteSavingAction(null);
    }
  }

  function handleFirstPlay() {
    if (!detail) return;
    // 失败静默忽略，不打扰用户播放体验
    recordView(detail.id).catch(() => undefined);
  }

  const handleReactionChange = useCallback(
    (result: VideoReactionResult) => {
      if (id) {
        reactionSnapshotRef.current = { videoId: id, ...result };
      }
      setDetail((current) => {
        if (!current) return current;
        const nextDetail = {
          ...current,
          reaction: result.reaction,
          likes: result.likes,
          dislikes: result.dislikes,
        };
        rememberVideoDetail({ detail: nextDetail });
        return nextDetail;
      });
    },
    [id]
  );

  const loadSubtitles = useCallback(() => {
    if (!id) return Promise.resolve([]);
    return fetchVideoSubtitles(id);
  }, [id]);

  if (loading) {
    return <VideoDetailLoading isAdmin={isAdmin} />;
  }

  if (!detail) {
    return (
      <AppShell mobileAutoHideNav>
        <div className={detailError ? "vd-page" : "vd-page vd-page--empty"}>
          <div className="container vd-page__inner">
            {detailError ? (
              <div className="vd-empty">
                <div>{detailError}</div>
                <button
                  className="vd-empty__retry"
                  type="button"
                  onClick={() => setDetailLoadVersion((version) => version + 1)}
                >
                  重试
                </button>
              </div>
            ) : (
              <AdminEmptyVisual
                variant="no-results"
                text="视频不存在或已被移除"
                className="admin-empty-state admin-empty-state--plain vd-empty-state"
              />
            )}
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell mobileAutoHideNav>
      <div className="vd-page">
        {/* Ambient 背景层：用海报作模糊底色，叠加渐变过渡到页面背景 */}
        <div
          className="vd-ambient"
          aria-hidden="true"
          style={{
            backgroundImage: detail.poster
              ? `url(${detail.poster})`
              : undefined,
          }}
        />

        <div className="container vd-page__inner">
          <div className="vd-layout">
            <div className="vd-main">
              <div className="vd-player-wrap">
                <div className="vd-player">
                  <VideoPlayer
                    src={detail.videoSrc}
                    playbackUrl={detail.playbackUrl}
                    preferTypedMp4SourceOnIOS={isPikPakMp4Detail(detail)}
                    poster={detail.poster}
                    previewSrc={detail.previewSrc}
                    loadSubtitles={loadSubtitles}
                    title={detail.title}
                    onFirstPlay={handleFirstPlay}
                    telemetry={telemetry.slideCallbacks}
                  />
                </div>
              </div>

              <div className="vd-detail-panels">
                <section className="vd-summary" aria-label="当前视频">
                  <VideoMetaHeader video={detail} />

                  <VideoActions
                    video={detail}
                    onDeleteVideo={handleOpenDelete}
                    deleteSaving={deleteSaving}
                    canDelete={isAdmin}
                    onReactionChange={handleReactionChange}
                  />
                </section>

                {collectionSummary && (
                  <MobileVideoCollection
                    videoId={detail.id}
                    collection={collectionSummary}
                  />
                )}

                <VideoInfoPanel
                  video={detail}
                  availableTags={availableTags}
                  availableTagsLoading={availableTagsLoading}
                  availableTagsError={availableTagsError}
                  onOpenTagEditor={() => loadAvailableTags()}
                  onRetryAvailableTags={() =>
                    loadAvailableTags({ showLoading: true })
                  }
                  onCreateTag={isAdmin ? handleCreateTag : undefined}
                  tagSaving={tagSaving}
                  onTagsChange={isAdmin ? handleTagsChange : undefined}
                />
              </div>
            </div>

            <RecommendedRail
              videos={visibleRecommendations}
              videoId={detail.id}
              collection={collectionSummary ?? undefined}
              recommendationsLoading={recommendationsLoading}
              recommendationsError={recommendationsError}
              onRetryRecommendations={() =>
                setRecommendationsLoadVersion((version) => version + 1)
              }
            />
          </div>
        </div>
      </div>

      {deleteOpen && isAdmin && (
        <div className="vd-delete-modal" role="presentation">
          <div
            className={`vd-delete-dialog${deletePreview ? " vd-delete-dialog--preview" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="vd-delete-title"
          >
            {deletePreview ? (
              <>
                <div className="vd-delete-head">
                  <h2 id="vd-delete-title" className="vd-delete-title">
                    确认删除源文件范围
                  </h2>
                  <p className="vd-delete-text">
                    {deletionScopeSummary(detail.title, deletePreview.preview)}
                  </p>
                </div>

                {deletePreview.scopeChanged && (
                  <p className="vd-delete-preview-notice" role="status">
                    文件列表刚刚发生变化，请核对后重新选择。
                  </p>
                )}

                <ul className="vd-delete-preview-list">
                  {deletePreview.preview.sources.map((source, index) => (
                    <li
                      key={`${source.driveId}:${source.fileId}`}
                      className="vd-delete-preview-item"
                    >
                      <Tooltip label={source.fileName} overflowOnly>
                        <span className="vd-delete-preview-name">
                          {source.fileName || source.fileId}
                        </span>
                      </Tooltip>
                      <span className="vd-delete-preview-meta">
                        <span>{deleteDriveNames.get(source.driveId) ?? source.driveId}</span>
                        {index === 0 && (
                          <span className="vd-delete-preview-badge">当前文件</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>

                {deleteError && <div className="vd-delete-error">{deleteError}</div>}

                <div className="vd-delete-actions vd-delete-actions--preview">
                  <button
                    type="button"
                    className="vd-delete-action vd-delete-cancel"
                    onClick={handleCloseDelete}
                    disabled={deleteSaving}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="vd-delete-action"
                    onClick={() => void handleConfirmDeleteWithChoice(false)}
                    disabled={deleteSaving}
                  >
                    {deleteSavingAction === "current" ? "删除中..." : "仅删除当前文件"}
                  </button>
                  <button
                    type="button"
                    className="vd-delete-action vd-delete-confirm"
                    onClick={() => void handleConfirmDeleteWithChoice(true)}
                    disabled={deleteSaving}
                  >
                    {deleteSavingAction === "all" ? "删除中..." : "删除全部重复文件"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="vd-delete-head">
                  <h2 id="vd-delete-title" className="vd-delete-title">
                    删除视频
                  </h2>
                  <p className="vd-delete-text">
                    确定删除「{detail.title}」吗？
                  </p>
                </div>

                <label className="vd-delete-option">
                  <input
                    type="checkbox"
                    checked={deleteSource}
                    disabled={deleteSaving}
                    onChange={(e) => setDeleteSource(e.target.checked)}
                  />
                  <span>
                    <strong>同时删除视频源文件</strong>
                  </span>
                </label>

                {deleteError && <div className="vd-delete-error">{deleteError}</div>}

                <div className="vd-delete-actions">
                  <button
                    type="button"
                    className="vd-delete-action vd-delete-cancel"
                    onClick={handleCloseDelete}
                    disabled={deleteSaving}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="vd-delete-action vd-delete-confirm"
                    onClick={handleConfirmDelete}
                    disabled={deleteSaving}
                  >
                    {deleteSaving ? "删除中..." : "删除"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}

function isPikPakMp4Detail(detail: VideoDetail) {
  return (
    detail.mediaType?.toLowerCase() === "video/mp4" &&
    detail.sourceLabel?.toLowerCase().includes("pikpak") === true
  );
}
