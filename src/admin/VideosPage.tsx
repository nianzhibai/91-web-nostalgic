import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { Link, useSearchParams } from "react-router";
import {
  Ban,
  Check,
  Edit,
  GitCompareArrows,
  GitMerge,
  RefreshCw,
  Image,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import * as api from "./api";
import { MergedVideosTab } from "./MergedVideosTab";
import { DuplicateReviewsTab } from "./DuplicateReviewsTab";
import {
  deleteVideo,
  deleteVideos,
  deleteVideoWithSources,
  deletionScopeSummary,
  duplicateSourceEntries,
  planSourceDeletions,
  type BatchDeletionFailure,
  type BatchDeletionProgress,
  type BatchDeletionResult,
  type SourceDeletionOutcome,
  type SourceDeletionPlan,
  type VideoDeletionPreview,
} from "./videoDeletion";
import { useToast } from "@/components/ToastContext";
import { Modal } from "./Modal";
import { ConfirmModal } from "./ConfirmModal";
import { formatBytes } from "./storageFormat";
import { AdminEmptyVisual } from "./AdminEmptyVisual";
import { AdminPagination } from "./AdminPagination";
import { driveKindAbbr, driveKindIconPath } from "./drive/constants";
import { SpiderIcon } from "./icons/SpiderIcon";
import {
  adminVideosSourceFilter,
  readAdminVideosPage,
  readAdminVideosSourceKey,
  withAdminVideosPage,
  withAdminVideosSourceKey,
  type AdminVideosSourceKey,
} from "./videosSearchParams";
import { useAdminFloatingActionSpace } from "./useAdminFloatingActionSpace";
import { useAdminRouteActive } from "./AdminRouteCache";
import { useAdminPaginationSync } from "./useAdminPaginationSync";
import { useAdminResource } from "./useAdminResource";
import { useTelegramAvailability } from "./telegram/useTelegramAvailability";
import { SearchPanel } from "@/components/SearchPanel";
import { FilterAllIcon } from "@/components/icons/FilterAllIcon";
import { LocalStorageIcon } from "@/components/icons/LocalStorageIcon";
import { TelegramIcon } from "@/components/icons/TelegramIcon";
import { ResourceErrorBanners } from "./ResourceErrorBanners";
import { buildVideoSourceNameMap, LOCAL_UPLOAD_SOURCE_ID } from "./videoSourceNames";
import { Tooltip } from "@/components/Tooltip";

const DESKTOP_CURRENT_VIDEOS_PAGE_SIZE = 16;
const MOBILE_CURRENT_VIDEOS_PAGE_SIZE = 10;
const DESKTOP_BLACKLIST_PAGE_SIZE = 20;
const MOBILE_BLACKLIST_PAGE_SIZE = 20;
const CURRENT_VIDEO_SKELETON_CARD_COUNT = 6;
const VIDEOS_MOBILE_QUERY = "(max-width: 640px)";
const REGEN_PREVIEW_STATUS = "generating";
const REGEN_PREVIEW_POLL_INTERVAL_MS = 2000;
const REGEN_PREVIEW_TRACK_TIMEOUT_MS = 30 * 60 * 1000;

type VideoViewKey = "current" | "blacklist" | "merged" | "reviews";
type PageSetter = Dispatch<SetStateAction<number>>;
type DeletePreviewState = {
  target: api.AdminVideo;
  preview: VideoDeletionPreview;
  scopeChanged: boolean;
};

type BatchDeleteChoiceState = {
  ids: string[];
  plan: SourceDeletionPlan;
};

type DeleteScopeAction = "current" | "all";

type BatchDeleteProgressState = BatchDeletionProgress & {
  phase: "planning" | "deleting";
};

function batchDeletingButtonLabel(progress: BatchDeleteProgressState | null): string {
  return progress && progress.total > 0
    ? `删除中 (${progress.completed}/${progress.total})...`
    : "删除中...";
}

type BatchDeleteReport = {
  total: number;
  deleted: number;
  failures: Array<BatchDeletionFailure & { label: string }>;
};

const MAX_VIDEO_AUTHOR_BYTES = 1024;

function sameTagSet(left: readonly string[], right: readonly string[]): boolean {
  const a = Array.from(new Set(left)).sort();
  const b = Array.from(new Set(right)).sort();
  return a.length === b.length && a.every((tag, index) => tag === b[index]);
}

type RegenPreviewState = {
  expiresAt: number;
  originalUpdatedAt: number;
};

type VideoAdvancedFilterValues = {
  createdFrom: string;
  createdTo: string;
  durationMinMinutes: string;
  durationMaxMinutes: string;
};

const EMPTY_VIDEO_FILTERS: VideoAdvancedFilterValues = {
  createdFrom: "",
  createdTo: "",
  durationMinMinutes: "",
  durationMaxMinutes: "",
};

/**
 * 视频管理容器：顶部按来源筛选正常视频，黑名单作为独立管理视图；
 * 当前来源、管理视图和页码同步到 URL。
 */
export function VideosPage() {
  const floatingActionPageRef = useAdminFloatingActionSpace<HTMLElement>();
  const [searchParams, setSearchParams] = useSearchParams();
  const routeActive = useAdminRouteActive();
  const { enabled: telegramEnabled } = useTelegramAvailability();
  const driveResource = useAdminResource(api.listDrives, {
    queryKey: "video-drives", active: routeActive, intervalMs: null, initialData: [],
  });
  const crawlerResource = useAdminResource(api.listCrawlers, {
    queryKey: "video-crawlers", active: routeActive, intervalMs: null, initialData: [],
  });
  const localResource = useAdminResource<api.AdminVideoList | null>(
    (signal) => api.listVideos({ driveId: LOCAL_UPLOAD_SOURCE_ID, page: 1, size: 1 }, signal),
    { queryKey: "local-video-source", active: routeActive, intervalMs: null, initialData: null });
  const telegramResource = useAdminResource<api.AdminVideoList | null>(
    (signal) => api.listVideos({ sourceKind: "telegram", page: 1, size: 1 }, signal),
    { queryKey: "telegram-video-source", active: routeActive, intervalMs: null, initialData: null });
  const drives = driveResource.data;
  const crawlers = crawlerResource.data;
  const hasLocalUploads = (localResource.data?.total ?? 0) > 0;
  const hasTelegramVideos = telegramEnabled === true && (telegramResource.data?.total ?? 0) > 0;
  const sources = [driveResource, crawlerResource, localResource, telegramResource];
  const sourceCatalogLoaded = sources.some((resource) => resource.ready) || sources.every((resource) => !resource.loading);
  const rawTab = searchParams.get("tab");
  const activeView: VideoViewKey =
    rawTab === "blacklist" || rawTab === "merged" || rawTab === "reviews"
      ? rawTab
      : "current";
  const activeSourceKey = readAdminVideosSourceKey(searchParams);
  const activeSourceFilter = adminVideosSourceFilter(activeSourceKey);
  const page = readAdminVideosPage(searchParams);
  const setPage = useCallback<PageSetter>((nextPage) => {
    setSearchParams(
      (prev) => {
        const currentPage = readAdminVideosPage(prev);
        const resolvedPage = typeof nextPage === "function" ? nextPage(currentPage) : nextPage;
        return withAdminVideosPage(prev, resolvedPage);
      },
      { replace: true }
    );
  }, [setSearchParams]);

  function selectSource(sourceKey: AdminVideosSourceKey) {
    setSearchParams(
      (prev) => {
        const next = withAdminVideosSourceKey(prev, sourceKey);
        next.delete("tab");
        next.delete("page");
        return next;
      },
      { replace: true }
    );
  }

  function openView(view: "merged" | "reviews") {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", view);
        if (activeView !== view) next.delete("page");
        return next;
      },
      { replace: true }
    );
  }

  function openBlacklist() {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", "blacklist");
        if (activeView !== "blacklist") next.delete("page");
        return next;
      },
      { replace: true }
    );
  }

  return (
    <section
      ref={floatingActionPageRef}
      className="admin-page admin-page--with-floating-actions admin-videos-page"
    >
      <ResourceErrorBanners failures={[driveResource, crawlerResource, localResource, telegramResource].map((resource) => (
        { label: "来源信息更新失败", error: resource.error, retry: resource.refresh }
      ))} />
      <VideoSourceNavigation
        drives={drives}
        crawlers={crawlers}
        hasLocalUploads={hasLocalUploads}
        hasTelegramVideos={hasTelegramVideos}
        sourceCatalogLoaded={sourceCatalogLoaded}
        activeSourceKey={activeSourceKey}
        activeView={activeView}
        blacklistActive={activeView === "blacklist"}
        onSelectSource={selectSource}
        onOpenBlacklist={openBlacklist}
        onOpenView={openView}
      />
      {activeView === "current" && (
        <CurrentVideosTab
          drives={drives}
          crawlers={crawlers}
          sourceDriveId={activeSourceFilter.driveId}
          sourceCrawlerId={activeSourceFilter.crawlerId}
          sourceKind={activeSourceFilter.sourceKind}
          page={page}
          setPage={setPage}
        />
      )}
      {activeView === "blacklist" && (
        <BlacklistTab
          drives={drives}
          crawlers={crawlers}
          page={page}
          setPage={setPage}
        />
      )}
      {activeView === "merged" && (
        <MergedVideosTab
          drives={drives}
          crawlers={crawlers}
          includeTelegram={telegramEnabled === true || hasTelegramVideos}
          page={page}
          setPage={setPage}
        />
      )}
      {activeView === "reviews" && (
        <DuplicateReviewsTab
          drives={drives}
          crawlers={crawlers}
          page={page}
          setPage={setPage}
        />
      )}
    </section>
  );
}

function VideoSourceNavigation({
  drives,
  crawlers,
  hasLocalUploads,
  hasTelegramVideos,
  sourceCatalogLoaded,
  activeSourceKey,
  activeView,
  blacklistActive,
  onSelectSource,
  onOpenBlacklist,
  onOpenView,
}: {
  drives: api.AdminDrive[];
  crawlers: api.AdminCrawler[];
  hasLocalUploads: boolean;
  hasTelegramVideos: boolean;
  sourceCatalogLoaded: boolean;
  activeSourceKey: AdminVideosSourceKey;
  activeView: VideoViewKey;
  blacklistActive: boolean;
  onSelectSource: (sourceKey: AdminVideosSourceKey) => void;
  onOpenBlacklist: () => void;
  onOpenView: (view: "merged" | "reviews") => void;
}) {
  const tabsRef = useRef<HTMLDivElement>(null);

  function selectSourceTab(tab: HTMLButtonElement, key: AdminVideosSourceKey) {
    const tabs = tabsRef.current;
    if (tabs && tabs.scrollWidth > tabs.clientWidth) {
      const tabsRect = tabs.getBoundingClientRect();
      const tabRect = tab.getBoundingClientRect();
      const tabsCenter = tabsRect.left + tabsRect.width / 2;
      const tabCenter = tabRect.left + tabRect.width / 2;
      tabs.scrollBy({
        left: tabCenter - tabsCenter,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    }
    onSelectSource(key);
  }

  const sourceItems: Array<{
    key: AdminVideosSourceKey;
    label: string;
    drive?: api.AdminDrive;
    crawler?: api.AdminCrawler;
    upload?: boolean;
    telegram?: boolean;
    all?: boolean;
  }> = [{ key: "all", label: "全部", all: true }];

  if (sourceCatalogLoaded) {
    sourceItems.push(
      ...drives
      .filter((drive) => drive.id !== LOCAL_UPLOAD_SOURCE_ID)
      .map((drive) => ({
        key: `drive:${drive.id}` as AdminVideosSourceKey,
        label: drive.name || drive.id,
        drive,
      })),
      ...(hasLocalUploads
        ? [
            {
              key: `drive:${LOCAL_UPLOAD_SOURCE_ID}` as AdminVideosSourceKey,
              label: "本地存储",
              upload: true,
            },
          ]
        : []),
      ...(hasTelegramVideos
        ? [{ key: "telegram" as const, label: "Telegram", telegram: true }]
        : []),
      ...crawlers.map((crawler) => ({
        key: `crawler:${crawler.id}` as AdminVideosSourceKey,
        label: crawler.name || crawler.id,
        crawler,
      }))
    );
  }

  return (
    <div className="admin-video-source-nav">
      <div ref={tabsRef} className="admin-video-source-tabs" role="group" aria-label="视频来源筛选">
        {sourceItems.map((source) => {
          const selected = activeView === "current" && activeSourceKey === source.key;
          return (
            <Tooltip key={source.key} label={source.label} overflowOnly>
              <button
                type="button"
                aria-pressed={selected}
                className={`admin-video-source-tab${selected ? " is-active" : ""}`}
                onClick={(event) => selectSourceTab(event.currentTarget, source.key)}
              >
                <VideoSourceNavigationIcon
                  drive={source.drive}
                  crawler={source.crawler}
                  upload={source.upload}
                  telegram={source.telegram}
                  all={source.all}
                />
                <span className="admin-video-source-tab__label">{source.label}</span>
              </button>
            </Tooltip>
          );
        })}
      </div>
      <div className="admin-video-source-nav__views" role="group" aria-label="视频管理视图">
        <button
          type="button"
          className={`admin-video-source-nav__view${activeView === "reviews" ? " is-active" : ""}`}
          aria-pressed={activeView === "reviews"}
          onClick={() => onOpenView("reviews")}
        >
          <GitCompareArrows size={14} aria-hidden="true" />
          <span>待复核</span>
        </button>
        <button
          type="button"
          className={`admin-video-source-nav__view${activeView === "merged" ? " is-active" : ""}`}
          aria-pressed={activeView === "merged"}
          onClick={() => onOpenView("merged")}
        >
          <GitMerge size={14} aria-hidden="true" />
          <span>已合并</span>
        </button>
        <button
          type="button"
          className={`admin-video-source-nav__blacklist${blacklistActive ? " is-active" : ""}`}
          aria-pressed={blacklistActive}
          onClick={onOpenBlacklist}
        >
          <Ban size={14} aria-hidden="true" />
          <span>黑名单</span>
        </button>
      </div>
    </div>
  );
}

function VideoSourceNavigationIcon({
  drive,
  crawler,
  upload,
  telegram,
  all,
}: {
  drive?: api.AdminDrive;
  crawler?: api.AdminCrawler;
  upload?: boolean;
  telegram?: boolean;
  all?: boolean;
}) {
  if (all) {
    return <FilterAllIcon size={15} className="admin-video-source-tab__glyph is-all" />;
  }
  if (upload) {
    return <LocalStorageIcon size={15} className="admin-video-source-tab__glyph is-upload" />;
  }
  if (telegram) {
    return <TelegramIcon size={16} className="admin-video-source-tab__glyph is-telegram" />;
  }
  if (drive) {
    const iconSrc = driveKindIconPath(drive.kind);
    return (
      <span
        className={`admin-video-source-tab__icon is-drive${iconSrc ? " has-image" : ""}`}
        data-kind={drive.kind}
        aria-hidden="true"
      >
        {iconSrc ? <img src={iconSrc} alt="" /> : driveKindAbbr(drive.kind)}
      </span>
    );
  }
  if (crawler) {
    return <SpiderIcon size={16} className="admin-video-source-tab__glyph is-crawler" />;
  }
  return null;
}

// ---------- 当前视频 ----------

function CurrentVideosTab({
  drives,
  crawlers,
  sourceDriveId,
  sourceCrawlerId,
  sourceKind,
  page,
  setPage,
}: {
  drives: api.AdminDrive[];
  crawlers: api.AdminCrawler[];
  sourceDriveId: string;
  sourceCrawlerId: string;
  sourceKind: "" | "telegram";
  page: number;
  setPage: PageSetter;
}) {
  const routeActive = useAdminRouteActive();
  const [searchKeyword, setSearchKeyword] = useState("");
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<VideoAdvancedFilterValues>(() => ({ ...EMPTY_VIDEO_FILTERS }));
  const [appliedFilters, setAppliedFilters] = useState<VideoAdvancedFilterValues>(() => ({ ...EMPTY_VIDEO_FILTERS }));
  const [editing, setEditing] = useState<api.AdminVideo | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchDeleteSource, setBatchDeleteSource] = useState(false);
  const [batchDeleteChoice, setBatchDeleteChoice] = useState<BatchDeleteChoiceState | null>(null);
  const [batchDeletePendingAction, setBatchDeletePendingAction] = useState<DeleteScopeAction | null>(null);
  const [batchDeleteProgress, setBatchDeleteProgress] = useState<BatchDeleteProgressState | null>(null);
  const [batchDeleteReport, setBatchDeleteReport] = useState<BatchDeleteReport | null>(null);
  // Selections outlive their page, so remember every title seen to name failures.
  const seenVideoTitles = useRef(new Map<string, string>());
  const [deleteTarget, setDeleteTarget] = useState<api.AdminVideo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deletingAction, setDeletingAction] = useState<DeleteScopeAction | null>(null);
  const [deleteSource, setDeleteSource] = useState(false);
  const [deletePreview, setDeletePreview] = useState<DeletePreviewState | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [regenPreviewById, setRegenPreviewById] = useState<Record<string, RegenPreviewState>>({});
  const pageSize = useVideosPageSize(
    DESKTOP_CURRENT_VIDEOS_PAGE_SIZE,
    MOBILE_CURRENT_VIDEOS_PAGE_SIZE
  );
  const { show } = useToast();
  const activeListQueryKey = JSON.stringify([
    page,
    pageSize,
    searchKeyword,
    sourceDriveId,
    sourceCrawlerId,
    sourceKind,
    appliedFilters,
  ]);
  const trackedRegenCount = Object.keys(regenPreviewById).length;
  const videos = useAdminResource<api.AdminVideoList | null>((signal) => api.listVideos({
    page, size: pageSize, keyword: searchKeyword, driveId: sourceDriveId,
    crawlerId: sourceCrawlerId, sourceKind, ...appliedFilters,
  }, signal), {
    queryKey: activeListQueryKey, active: routeActive, initialData: null,
    intervalMs: (data) => trackedRegenCount > 0 || data?.items?.some((video) => video.previewStatus === REGEN_PREVIEW_STATUS)
      ? REGEN_PREVIEW_POLL_INTERVAL_MS : null,
  });
  const tagResource = useAdminResource(api.listTags, {
    queryKey: "video-tags", active: routeActive, intervalMs: null, initialData: [],
  });
  const list = videos.data?.items ?? [];
  const previousResult = useRef<{ data: api.AdminVideoList; page: number } | null>(null);
  if (videos.data) previousResult.current = { data: videos.data, page };
  const visibleResult = previousResult.current;
  const total = visibleResult?.data.total ?? 0;
  const loading = videos.loading;
  const loadError = videos.ready ? "" : videos.error;
  const refresh = videos.invalidate;
  const availableTags = tagResource.data;
  const displayedPage = visibleResult?.page ?? null;

  useEffect(() => {
    setSelectedIds(new Set());
  }, [searchKeyword, sourceDriveId, sourceCrawlerId, sourceKind, appliedFilters]);

  useEffect(() => {
    if (trackedRegenCount === 0 || !videos.ready) return;
    const now = Date.now();
    setRegenPreviewById((current) => {
      const next = { ...current };
      let changed = false;
      const byId = new Map(list.map((v) => [v.id, v]));
      for (const [id, state] of Object.entries(current)) {
        const video = byId.get(id);
        const updatedAt = videoUpdatedAtMs(video);
        if (!video || now >= state.expiresAt || updatedAt > state.originalUpdatedAt) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [list, trackedRegenCount, videos.ready]);

  const driveNameMap = buildVideoSourceNameMap(drives, crawlers);

  const listItems = visibleResult?.data.items ?? [];
  for (const video of listItems) seenVideoTitles.current.set(video.id, video.title);
  const editingVideo = editing ? (listItems.find((v) => v.id === editing.id) ?? editing) : null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const listQueryPending = loading;
  const listQuerySettled = videos.ready && !videos.refreshing && !videos.failure;
  const showInitialLoading = (displayedPage === null || listItems.length === 0) && !loadError && listQueryPending;
  useAdminPaginationSync({
    active: routeActive, page, pageSize, totalPages, settled: listQuerySettled, setPage,
  });
  const showPagination = totalPages > 1;
  const activeAdvancedFilterCount = countVideoAdvancedFilters(appliedFilters);
  const hasActiveSearch =
    searchKeyword.trim().length > 0 ||
    !!sourceDriveId ||
    !!sourceCrawlerId ||
    !!sourceKind ||
    activeAdvancedFilterCount > 0;
  const allPageSelected =
    listItems.length > 0 && listItems.every((video) => selectedIds.has(video.id));

  // Failures propagate to the edit dialog that triggered the regeneration.
  async function handleRegen(v: api.AdminVideo) {
    await api.regenPreview(v.id);
    trackRegeneratingPreview([v]);
    void videos.invalidate();
  }

  async function handleBatchDelete() {
    if (selectedIds.size === 0) return;
    setBatchDeleteSource(false);
    setBatchDeleteOpen(true);
  }

  function trackRegeneratingPreview(videos: api.AdminVideo[]) {
    if (videos.length === 0) return;
    const startedAt = Date.now();
    setRegenPreviewById((current) => {
      const next = { ...current };
      for (const v of videos) {
        next[v.id] = {
          expiresAt: startedAt + REGEN_PREVIEW_TRACK_TIMEOUT_MS,
          originalUpdatedAt: videoUpdatedAtMs(v),
        };
      }
      return next;
    });
  }

  function isPreviewGenerating(v: api.AdminVideo) {
    return !!regenPreviewById[v.id] || v.previewStatus === REGEN_PREVIEW_STATUS;
  }

  function finishSingleVideoDelete(target: api.AdminVideo) {
    setDeleteTarget(null);
    setDeleteSource(false);
    setDeletePreview(null);
    setSelectedIds((ids) => {
      const next = new Set(ids);
      next.delete(target.id);
      return next;
    });
    void videos.invalidate();
    if (videos.ready && listItems.length === 1 && page > 1) {
      setPage((p) => Math.max(1, p - 1));
    }
  }

  function applySourceDeletionOutcome(target: api.AdminVideo, outcome: SourceDeletionOutcome) {
    switch (outcome.status) {
      case "deleted":
        finishSingleVideoDelete(target);
        return;
      case "choose":
        setDeleteTarget(null);
        setDeletePreview({ target, preview: outcome.preview, scopeChanged: outcome.scopeChanged });
        return;
      case "scope-changed":
        // One file remains: fall back to the plain confirmation with sources still checked.
        setDeletePreview(null);
        setDeleteSource(true);
        setDeleteTarget(target);
        show("源文件范围已变化，请重新确认删除", "info");
    }
  }

  async function confirmDeleteVideo() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    setDeleteError("");
    try {
      if (deleteSource) {
        applySourceDeletionOutcome(target, await deleteVideoWithSources(target.id));
      } else {
        await deleteVideo(target.id, { deleteSource: false });
        finishSingleVideoDelete(target);
      }
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  }

  async function confirmDeleteVideoWithChoice(includeDuplicates: boolean) {
    if (!deletePreview) return;
    const { target, preview } = deletePreview;
    setDeleting(true);
    setDeletingAction(includeDuplicates ? "all" : "current");
    setDeleteError("");
    try {
      applySourceDeletionOutcome(
        target,
        await deleteVideoWithSources(target.id, { preview, includeDuplicates })
      );
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setDeleting(false);
      setDeletingAction(null);
    }
  }

  function closeDeletePreview() {
    if (deleting) return;
    setDeletePreview(null);
    setDeleteError("");
  }

  function videoLabel(id: string, plan?: SourceDeletionPlan) {
    return (
      seenVideoTitles.current.get(id) ||
      plan?.previews.get(id)?.sources[0]?.fileName ||
      id
    );
  }

  function finishBatchDelete(ids: string[], result: BatchDeletionResult, plan?: SourceDeletionPlan) {
    const { deleted, deletedSources, failures } = result;
    if (failures.length === 0) {
      const extra = deletedSources > 0 ? `，其中 ${deletedSources} 个清理了源文件` : "";
      show(`批量删除完成，成功 ${deleted.size} 个${extra}`, "success");
    } else {
      setBatchDeleteReport({
        total: ids.length,
        deleted: deleted.size,
        failures: failures.map((failure) => ({ ...failure, label: videoLabel(failure.id, plan) })),
      });
    }
    // Failed videos stay selected so they can be retried after the cause is fixed.
    setSelectedIds(new Set(failures.map((failure) => failure.id)));
    setBatchDeleteOpen(false);
    setBatchDeleteSource(false);
    setBatchDeleteChoice(null);
    const currentPageEmptied =
      videos.ready && listItems.length > 0 && listItems.every((video) => deleted.has(video.id));
    void videos.invalidate();
    if (currentPageEmptied && page > 1) {
      setPage((p) => Math.max(1, p - 1));
    }
  }

  async function confirmBatchDelete() {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    setBatchDeleting(true);
    try {
      if (!batchDeleteSource) {
        finishBatchDelete(
          ids,
          await deleteVideos(ids, { deleteSource: false }, (progress) =>
            setBatchDeleteProgress({ phase: "deleting", ...progress })
          )
        );
        return;
      }
      const plan = await planSourceDeletions(ids, (progress) =>
        setBatchDeleteProgress({ phase: "planning", ...progress })
      );
      if (duplicateSourceEntries(plan).length > 0) {
        setBatchDeleteOpen(false);
        setBatchDeleteChoice({ ids, plan });
        return;
      }
      finishBatchDelete(
        ids,
        await deleteVideos(ids, { deleteSource: true, plan }, (progress) =>
          setBatchDeleteProgress({ phase: "deleting", ...progress })
        ),
        plan
      );
    } finally {
      setBatchDeleting(false);
      setBatchDeleteProgress(null);
    }
  }

  async function confirmBatchDeleteWithChoice(includeDuplicates: boolean) {
    if (!batchDeleteChoice) return;
    const { ids, plan } = batchDeleteChoice;
    setBatchDeleting(true);
    setBatchDeletePendingAction(includeDuplicates ? "all" : "current");
    try {
      finishBatchDelete(
        ids,
        await deleteVideos(ids, { deleteSource: true, plan, includeDuplicates }, (progress) =>
          setBatchDeleteProgress({ phase: "deleting", ...progress })
        ),
        plan
      );
    } finally {
      setBatchDeleting(false);
      setBatchDeletePendingAction(null);
      setBatchDeleteProgress(null);
    }
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectPageVideos = () => {
    if (listQueryPending) return;
    setSelectedIds((current) => {
      const next = new Set(current);
      listItems.forEach((video) => next.add(video.id));
      return next;
    });
  };

  const handleSearch = useCallback((keyword: string) => {
    setSearchKeyword(keyword);
    setPage(1);
  }, [setPage]);

  const draftFilterErrors = videoFilterErrors(draftFilters, localDateInputValue(new Date()));
  const draftFiltersValid = Object.keys(draftFilterErrors).length === 0;

  function openAdvancedFilters() {
    setDraftFilters({ ...appliedFilters });
    setAdvancedFiltersOpen(true);
  }

  function applyAdvancedFilters(e: React.FormEvent) {
    e.preventDefault();
    if (!draftFiltersValid) return;
    setAppliedFilters({ ...draftFilters });
    setPage(1);
    setAdvancedFiltersOpen(false);
  }

  function clearAdvancedFilters() {
    setDraftFilters({ ...EMPTY_VIDEO_FILTERS });
  }

  return (
    <div className={`admin-videos-current${selectedIds.size > 0 ? " has-bulk-actions" : ""}`}>
      <ResourceErrorBanners failures={[
        { label: "视频列表加载失败", error: videos.ready && videos.error, retry: videos.refresh },
        { label: "标签加载失败", error: tagResource.error, retry: tagResource.refresh },
      ]} />
      <div className="admin-page__actions admin-videos-filter admin-videos-filter--current">
        <SearchBox keyword={searchKeyword} onSearch={handleSearch} loading={listQueryPending} />
        <div className="admin-videos-filter__current-actions">
          <button
            type="button"
            className="admin-btn admin-videos-filter__search-action admin-video-advanced-toggle"
            onClick={openAdvancedFilters}
            aria-haspopup="dialog"
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>筛选</span>
            {activeAdvancedFilterCount > 0 && (
              <span className="admin-video-advanced-toggle__count" aria-label={`已启用 ${activeAdvancedFilterCount} 项筛选`}>
                {activeAdvancedFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>
      <Modal
        open={advancedFiltersOpen}
        title="筛选"
        onClose={() => setAdvancedFiltersOpen(false)}
        className="admin-modal--video-filters"
        footer={
          <>
            <button type="button" className="admin-btn admin-video-advanced-clear" onClick={clearAdvancedFilters}>
              清空筛选
            </button>
            <div className="admin-video-advanced-modal-actions">
              <button type="button" className="admin-btn" onClick={() => setAdvancedFiltersOpen(false)}>
                取消
              </button>
              <button
                type="submit"
                form="admin-video-advanced-filters"
                className="admin-btn is-primary"
                disabled={!draftFiltersValid}
              >
                应用
              </button>
            </div>
          </>
        }
      >
        <AdvancedVideoFilters
          value={draftFilters}
          errors={draftFilterErrors}
          onChange={setDraftFilters}
          onSubmit={applyAdvancedFilters}
        />
      </Modal>

      {selectedIds.size > 0 && (
        <div className="admin-videos-list-toolbar" data-admin-floating-actions>
          <div className="admin-videos-bulk-actions">
            <span className="admin-videos-bulk-actions__count">已选择 {selectedIds.size} 项</span>
            <button
              type="button"
              className="admin-btn admin-videos-bulk-actions__btn"
              onClick={selectPageVideos}
              disabled={listQueryPending || listItems.length === 0 || allPageSelected}
            >
              全选本页
            </button>
            <button
              type="button"
              className="admin-btn admin-videos-bulk-actions__btn"
              onClick={() => setSelectedIds(new Set())}
              disabled={selectedIds.size === 0}
            >
              取消选中
            </button>
            <button
              type="button"
              className="admin-btn admin-videos-bulk-actions__btn"
              onClick={handleBatchDelete}
              disabled={selectedIds.size === 0}
            >
              批量删除
            </button>
          </div>
        </div>
      )}

      {showInitialLoading ? (
        <VideoCardGridLoadingState />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={videos.refresh} />
      ) : listItems.length === 0 ? (
        <AdminEmptyVisual
          variant={hasActiveSearch ? "no-results" : "empty"}
          text={hasActiveSearch ? "未查询到" : "当前库中没有视频"}
          className="admin-empty-state admin-empty-state--plain"
        />
      ) : (
        <section
          className={`admin-videos-results${listQueryPending ? " is-page-loading" : ""}`}
          aria-label="视频列表结果"
          aria-busy={listQueryPending || undefined}
          inert={listQueryPending}
        >
          <div
            className="admin-video-card-grid admin-videos-results__content"
            role="list"
            aria-label="视频列表"
          >
            {listItems.map((v) => (
              <CurrentVideoCard
                key={v.id}
                video={v}
                driveName={driveNameMap.get(v.driveId) ?? v.driveId}
                selected={selectedIds.has(v.id)}
                onToggleSelect={() => toggleSelect(v.id)}
                onEdit={() => setEditing(v)}
                onDelete={() => {
                  setDeleteSource(false);
                  setDeleteTarget(v);
                }}
              />
            ))}
          </div>
          {showPagination && (
            <AdminPagination
              page={displayedPage ?? page}
              totalPages={totalPages}
              total={total}
              itemLabel="视频"
              pending={listQueryPending}
              onPage={setPage}
            />
          )}
        </section>
      )}

      {editingVideo && (
        <EditVideoModal
          video={editingVideo}
          availableTags={availableTags}
          previewGenerating={isPreviewGenerating(editingVideo)}
          onRegenPreview={() => handleRegen(editingVideo)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      <ConfirmModal
        open={deleteTarget !== null}
        title="删除视频"
        message={deleteTarget ? `确定要删除「${deleteTarget.title}」吗？` : ""}
        confirmText="确认"
        danger
        hideIcon
        centerMessage
        modalClassName="admin-modal--delete-confirm admin-modal--video-delete-flat"
        loading={deleting}
        error={deleteError}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteSource(false);
          setDeleteError("");
        }}
        onConfirm={confirmDeleteVideo}
      >
        <DeleteSourceOption checked={deleteSource} disabled={deleting} onChange={setDeleteSource} />
      </ConfirmModal>
      <ConfirmModal
        open={batchDeleteOpen}
        title="批量删除视频"
        message={`确定要删除已选中的 ${selectedIds.size} 个视频吗？`}
        confirmText="确认"
        danger
        hideIcon
        centerMessage
        modalClassName="admin-modal--delete-confirm admin-modal--video-delete-flat"
        loading={batchDeleting}
        onCancel={() => {
          setBatchDeleteOpen(false);
          setBatchDeleteSource(false);
        }}
        onConfirm={confirmBatchDelete}
      >
        <DeleteSourceOption checked={batchDeleteSource} disabled={batchDeleting} onChange={setBatchDeleteSource} />
        {batchDeleteProgress && (
          <p className="admin-delete-preview__progress" role="status" aria-live="polite">
            {batchDeleteProgress.phase === "planning"
              ? `正在检查源文件范围 (${batchDeleteProgress.completed}/${batchDeleteProgress.total})...`
              : `正在删除 (${batchDeleteProgress.completed}/${batchDeleteProgress.total})...`}
          </p>
        )}
      </ConfirmModal>
      <Modal
        open={deletePreview !== null}
        title="确认删除源文件范围"
        className="admin-modal--delete-confirm admin-modal--video-delete-preview"
        error={deleteError}
        onClose={closeDeletePreview}
        footer={
          <>
            <button
              type="button"
              className="admin-btn"
              disabled={deleting}
              onClick={closeDeletePreview}
            >
              取消
            </button>
            <button
              type="button"
              className="admin-btn"
              disabled={deleting}
              onClick={() => void confirmDeleteVideoWithChoice(false)}
            >
              {deletingAction === "current" ? "删除中..." : "仅删除当前文件"}
            </button>
            <button
              type="button"
              className="admin-btn is-danger"
              disabled={deleting}
              onClick={() => void confirmDeleteVideoWithChoice(true)}
            >
              {deletingAction === "all" ? "删除中..." : "删除全部重复文件"}
            </button>
          </>
        }
      >
        {deletePreview && (
          <div className="admin-delete-preview">
            <p className="admin-delete-preview__summary">
              {deletionScopeSummary(deletePreview.target.title, deletePreview.preview)}
            </p>
            {deletePreview.scopeChanged && (
              <p className="admin-delete-preview__notice" role="status">
                文件列表刚刚发生变化，请核对后重新选择。
              </p>
            )}
            <DeletionSourceList preview={deletePreview.preview} driveNames={driveNameMap} />
          </div>
        )}
      </Modal>
      <Modal
        open={batchDeleteChoice !== null}
        title="批量删除包含重复源文件"
        className="admin-modal--delete-confirm admin-modal--video-delete-preview"
        onClose={() => {
          if (!batchDeleting) setBatchDeleteChoice(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="admin-btn"
              disabled={batchDeleting}
              onClick={() => setBatchDeleteChoice(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="admin-btn"
              disabled={batchDeleting}
              onClick={() => void confirmBatchDeleteWithChoice(false)}
            >
              {batchDeletePendingAction === "current"
                ? batchDeletingButtonLabel(batchDeleteProgress)
                : "仅删除选中文件"}
            </button>
            <button
              type="button"
              className="admin-btn is-danger"
              disabled={batchDeleting}
              onClick={() => void confirmBatchDeleteWithChoice(true)}
            >
              {batchDeletePendingAction === "all"
                ? batchDeletingButtonLabel(batchDeleteProgress)
                : "删除全部重复文件"}
            </button>
          </>
        }
      >
        {batchDeleteChoice && (
          <BatchDeletionScope
            choice={batchDeleteChoice}
            driveNames={driveNameMap}
            videoLabel={(id) => videoLabel(id, batchDeleteChoice.plan)}
          />
        )}
      </Modal>
      <Modal
        open={batchDeleteReport !== null}
        title="部分视频未删除"
        className="admin-modal--delete-confirm admin-modal--video-delete-preview"
        onClose={() => setBatchDeleteReport(null)}
        footer={
          <button type="button" className="admin-btn" onClick={() => setBatchDeleteReport(null)}>
            知道了
          </button>
        }
      >
        {batchDeleteReport && (
          <div className="admin-delete-preview">
            <p className="admin-delete-preview__summary">
              已删除 {batchDeleteReport.deleted} / {batchDeleteReport.total} 个视频。以下 {batchDeleteReport.failures.length} 个未删除，已保持选中，处理后可直接重试。
            </p>
            <ul className="admin-delete-preview__list">
              {batchDeleteReport.failures.map((failure) => (
                <li key={failure.id} className="admin-delete-preview__item">
                  <Tooltip label={failure.label} overflowOnly>
                    <span className="admin-delete-preview__name">
                      {failure.label}
                    </span>
                  </Tooltip>
                  <span className="admin-delete-preview__reason">{failure.reason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>
    </div>
  );
}

function DeletionSourceList({
  preview,
  driveNames,
}: {
  preview: VideoDeletionPreview;
  driveNames: ReadonlyMap<string, string>;
}) {
  return (
    <ul className="admin-delete-preview__list">
      {preview.sources.map((source, index) => (
        <li key={`${source.driveId}:${source.fileId}`} className="admin-delete-preview__item">
          <Tooltip label={source.fileName} overflowOnly>
            <span className="admin-delete-preview__name">
              {source.fileName || source.fileId}
            </span>
          </Tooltip>
          <span className="admin-delete-preview__meta">
            <span>{driveNames.get(source.driveId) ?? source.driveId}</span>
            {index === 0 && <span className="admin-delete-preview__badge">当前文件</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function BatchDeletionScope({
  choice,
  driveNames,
  videoLabel,
}: {
  choice: BatchDeleteChoiceState;
  driveNames: ReadonlyMap<string, string>;
  videoLabel: (id: string) => string;
}) {
  const { ids, plan } = choice;
  const duplicates = duplicateSourceEntries(plan);
  const fileCount = duplicates.reduce((sum, [, preview]) => sum + preview.sources.length, 0);
  const singleCount = ids.length - duplicates.length - plan.unreadable.size;
  return (
    <div className="admin-delete-preview">
      <p className="admin-delete-preview__summary">
        已选中 {ids.length} 个视频，其中 {duplicates.length} 个有多个源文件（共 {fileCount} 个文件，见下方）。「仅删除选中文件」只删每个视频的当前文件；「删除全部重复文件」会删除下列全部文件并继续拦截同内容入库。
        {singleCount > 0 && `其余 ${singleCount} 个视频只有一个源文件，照常删除。`}
      </p>
      {plan.unreadable.size > 0 && (
        <p className="admin-delete-preview__notice" role="status">
          {plan.unreadable.size} 个视频无法读取源文件范围，本次会跳过，不会删除。
        </p>
      )}
      <div className="admin-delete-preview__groups">
        {duplicates.map(([id, preview]) => (
          <section key={id} className="admin-delete-preview__group">
            <Tooltip label={videoLabel(id)} overflowOnly>
              <h3 className="admin-delete-preview__group-title">
                {videoLabel(id)}
              </h3>
            </Tooltip>
            <DeletionSourceList preview={preview} driveNames={driveNames} />
          </section>
        ))}
      </div>
    </div>
  );
}

// ---------- 拉黑视频 ----------

function BlacklistTab({
  drives,
  crawlers,
  page,
  setPage,
}: {
  drives: api.AdminDrive[];
  crawlers: api.AdminCrawler[];
  page: number;
  setPage: PageSetter;
}) {
  const routeActive = useAdminRouteActive();
  const [searchKeyword, setSearchKeyword] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [removeTarget, setRemoveTarget] = useState<api.AdminDeletedVideo | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [sourceDeleteOpen, setSourceDeleteOpen] = useState(false);
  const [sourceDeleteTarget, setSourceDeleteTarget] = useState<api.AdminDeletedVideo | null>(null);
  const [batchSourceDeleteOpen, setBatchSourceDeleteOpen] = useState(false);
  const [sourceDeleteStarting, setSourceDeleteStarting] = useState(false);
  const [sourceDeleteError, setSourceDeleteError] = useState("");
  const pageSize = useVideosPageSize(
    DESKTOP_BLACKLIST_PAGE_SIZE,
    MOBILE_BLACKLIST_PAGE_SIZE
  );
  const { show } = useToast();
  const activeListQueryKey = JSON.stringify([page, pageSize, searchKeyword]);
  const blacklist = useAdminResource<api.AdminBlacklistList | null>(
    (signal) => api.listBlacklist({ page, size: pageSize, keyword: searchKeyword }, signal),
    { queryKey: activeListQueryKey, active: routeActive, intervalMs: null, initialData: null });
  const sourceDelete = useAdminResource<api.BlacklistSourceDeleteStatus | null>(api.getBlacklistSourceDeleteStatus, {
    queryKey: "blacklist-source-delete", active: routeActive, initialData: null,
    intervalMs: (status) => status?.running ? 2000 : null,
  });
  const { data: sourceDeleteStatus, setData: setSourceDeleteStatus } = sourceDelete;
  const trackedSourceDelete = useRef<string | null>(null);
  const previousResult = useRef<{ data: api.AdminBlacklistList; page: number } | null>(null);
  if (blacklist.data) previousResult.current = { data: blacklist.data, page };
  const visibleResult = previousResult.current;
  const list = visibleResult?.data.items ?? [];
  const total = visibleResult?.data.total ?? 0;
  const loading = blacklist.loading;
  const loadError = blacklist.ready ? "" : blacklist.error;
  const refresh = blacklist.invalidate;
  const displayedPage = visibleResult?.page ?? null;

  useEffect(() => {
    const status = sourceDeleteStatus;
    if (!status || !routeActive || document.hidden || sourceDelete.refreshing) return;
    const run = status.startedAt ?? "active";
    if (status.running) { trackedSourceDelete.current = run; return; }
    if (trackedSourceDelete.current !== run) return;
    trackedSourceDelete.current = null;
    const summary = [`成功 ${status.deleted}`];
    if (status.skipped > 0) summary.push(`跳过 ${status.skipped}`);
    if (status.failed > 0) summary.push(`失败 ${status.failed}`);
    show(`源文件删除完成：${summary.join("，")}`, status.failed > 0 ? "info" : "success");
    setSelectedIds(new Set());
    void refresh();
  }, [sourceDeleteStatus, sourceDelete.refreshing, routeActive, refresh, show]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [searchKeyword]);

  const driveNameMap = buildVideoSourceNameMap(drives, crawlers);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const listQueryPending = loading;
  const listQuerySettled = blacklist.ready && !blacklist.refreshing && !blacklist.failure;
  const showInitialLoading = (displayedPage === null || list.length === 0) && !loadError && listQueryPending;
  useAdminPaginationSync({
    active: routeActive, page, pageSize, totalPages, settled: listQuerySettled, setPage,
  });
  const showPagination = totalPages > 1;
  const sourceDeleteRunning = !!sourceDeleteStatus?.running;
  const hasActiveSearch = searchKeyword.trim().length > 0;
  const hasBlacklistActions = list.length > 0;
  const selectableItems = list.filter(canDeleteBlacklistSource);
  const pendingSourceDeletes = sourceDeleteStatus?.pending ?? selectableItems.length;
  const allPageSelected =
    selectableItems.length > 0 && selectableItems.every((video) => selectedIds.has(video.id));

  async function confirmRemove() {
    if (!removeTarget) return;
    const target = removeTarget;
    setRemoving(true);
    setRemoveError("");
    try {
      await api.removeBlacklist(target.id);
      setRemoveTarget(null);
      setSelectedIds((ids) => {
        const next = new Set(ids);
        next.delete(target.id);
        return next;
      });
      show(
        target.sourceDeleted
          ? "已移出黑名单，解除同内容拦截"
          : target.restorePolicy === "direct"
            ? "已取消拉黑，视频已恢复到媒体库"
            : target.restorePolicy === "crawler"
              ? "已取消拉黑，将在下次爬虫任务时生效"
              : "已取消拉黑，将在下次手动或定时扫盘时生效",
        "success"
      );
      void blacklist.invalidate();
      if (blacklist.ready && list.length === 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      }
    } catch (e) {
      setRemoveError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setRemoving(false);
    }
  }

  async function startSourceDelete(
    options: { deleteAllSources?: boolean; ids?: string[] },
    onAccepted: () => void,
    startedMessage: string
  ) {
    setSourceDeleteStarting(true);
    setSourceDeleteError("");
    try {
      const result = await api.startBlacklistSourceDelete(options);
      setSourceDeleteStatus(result.status);
      if (!result.accepted) {
        show(result.message || "源文件删除任务已在运行", "info");
        return;
      }
      onAccepted();
      show(startedMessage, "info");
    } catch (e) {
      setSourceDeleteError(e instanceof Error ? e.message : "启动删除任务失败");
    } finally {
      setSourceDeleteStarting(false);
    }
  }

  async function confirmSourceDeleteAll() {
    await startSourceDelete(
      { deleteAllSources: true },
      () => {
        setSourceDeleteOpen(false);
        setSelectedIds(new Set());
      },
      "已开始后台顺序删除全部黑名单源文件"
    );
  }

  async function confirmSourceDeleteTarget() {
    if (!sourceDeleteTarget) return;
    const target = sourceDeleteTarget;
    await startSourceDelete(
      { ids: [target.id] },
      () => {
        setSourceDeleteTarget(null);
        setSelectedIds((ids) => {
          const next = new Set(ids);
          next.delete(target.id);
          return next;
        });
      },
      "已开始后台删除该拉黑视频源文件"
    );
  }

  async function confirmBatchSourceDelete() {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    await startSourceDelete(
      { ids },
      () => {
        setBatchSourceDeleteOpen(false);
        setSelectedIds(new Set());
      },
      `已开始后台顺序删除 ${ids.length} 个拉黑视频源文件`
    );
  }

  const toggleSelect = (v: api.AdminDeletedVideo) => {
    if (!canDeleteBlacklistSource(v)) return;
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(v.id)) next.delete(v.id);
      else next.add(v.id);
      return next;
    });
  };

  const selectPageBlacklist = () => {
    if (listQueryPending) return;
    setSelectedIds((current) => {
      const next = new Set(current);
      selectableItems.forEach((video) => next.add(video.id));
      return next;
    });
  };

  const handleSearch = useCallback((keyword: string) => {
    setSearchKeyword(keyword);
    setPage(1);
  }, [setPage]);

  return (
    <div className={`admin-videos-blacklist${selectedIds.size > 0 ? " has-bulk-actions" : ""}`}>
      <ResourceErrorBanners failures={[
        { label: "数据更新失败", error: blacklist.ready && blacklist.error, retry: blacklist.refresh },
        { label: "数据更新失败", error: sourceDelete.error, retry: sourceDelete.refresh },
      ]} />
      <div className="admin-page__actions admin-videos-filter admin-videos-filter--blacklist">
        <SearchBox keyword={searchKeyword} onSearch={handleSearch} loading={listQueryPending} />
        {hasBlacklistActions && (
          <div
            className="admin-videos-filter__actions admin-blacklist-source-delete"
          >
            <button
              type="button"
              className="admin-btn admin-videos-filter__batch admin-videos-filter__search-action admin-blacklist-source-delete__button"
              disabled={sourceDeleteStatus?.running || pendingSourceDeletes <= 0}
              onClick={() => setSourceDeleteOpen(true)}
            >
              <Trash2 size={15} aria-hidden="true" />
              {sourceDeleteStatus?.running ? "删除中" : "删除全部"}
            </button>
          </div>
        )}
        {hasBlacklistActions && sourceDeleteStatus?.running && (
          <span className="admin-blacklist-source-delete__status" role="status">
            正在删除 {sourceDeleteStatus.processed}/{sourceDeleteStatus.total}
          </span>
        )}
      </div>

      {selectedIds.size > 0 && (
        <div
          className="admin-videos-list-toolbar"
          data-admin-floating-actions
        >
          <div className="admin-videos-bulk-actions">
            <span className="admin-videos-bulk-actions__count">已选择 {selectedIds.size} 项</span>
            <button
              type="button"
              className="admin-btn admin-videos-bulk-actions__btn"
              onClick={selectPageBlacklist}
              disabled={listQueryPending || sourceDeleteRunning || selectableItems.length === 0 || allPageSelected}
            >
              全选本页
            </button>
            <button
              type="button"
              className="admin-btn admin-videos-bulk-actions__btn"
              onClick={() => setSelectedIds(new Set())}
              disabled={selectedIds.size === 0}
            >
              取消选中
            </button>
            <button
              type="button"
              className="admin-btn admin-videos-bulk-actions__btn"
              onClick={() => setBatchSourceDeleteOpen(true)}
              disabled={sourceDeleteRunning || selectedIds.size === 0}
            >
              批量删除
            </button>
          </div>
        </div>
      )}

      {showInitialLoading ? null : loadError ? (
        <ErrorState message={loadError} onRetry={blacklist.refresh} />
      ) : list.length === 0 ? (
        <AdminEmptyVisual
          variant={hasActiveSearch ? "no-results" : "empty"}
          text={hasActiveSearch ? "未查询到" : "暂无拉黑视频"}
          className="admin-empty-state admin-empty-state--plain"
        />
      ) : (
        <section
          className={`admin-videos-results${listQueryPending ? " is-page-loading" : ""}`}
          aria-label="拉黑视频列表结果"
          aria-busy={listQueryPending || undefined}
          inert={listQueryPending}
        >
          <table className="admin-table admin-table--static-rows admin-blacklist-table admin-videos-results__content">
            <tbody>
              {list.map((v) => {
                const sourceDeletable = canDeleteBlacklistSource(v);
                const isSelected = selectedIds.has(v.id);
                const selectionDisabled = !sourceDeletable || sourceDeleteRunning;
                const selectionLabel = v.fileName || v.id;
                const sourceName = driveNameMap.get(v.driveId) ?? v.driveId;

                return (
                <tr key={v.id}>
                  <td className="admin-blacklist-select-cell">
                    <Tooltip label={selectionDisabled ? "当前不可选择" : isSelected ? "取消选择" : "选择视频"}>
                      <label
                        className={`admin-video-card__select admin-blacklist-row-select${selectionDisabled ? " is-disabled" : ""}`}
                      >
                        <input
                          className="admin-video-card__select-input"
                          type="checkbox"
                          checked={isSelected}
                          disabled={selectionDisabled}
                          onChange={() => toggleSelect(v)}
                          aria-label={isSelected ? `取消选择「${selectionLabel}」` : `选择「${selectionLabel}」`}
                        />
                        <span
                          className={`admin-video-card__select-box${isSelected ? " is-checked" : ""}`}
                          aria-hidden="true"
                        >
                          {isSelected && <Check size={12} />}
                        </span>
                      </label>
                    </Tooltip>
                  </td>
                  <td data-label="文件名">
                    <div className="admin-blacklist-filecell">
                      <Tooltip label={v.fileName || undefined} overflowOnly>
                        <span className="admin-blacklist-filename">{v.fileName || <span className="admin-text-faint">（无文件名）</span>}</span>
                      </Tooltip>
                      {v.sourceDeleted ? (
                        <span className="admin-blacklist-reason-pill">源文件已删</span>
                      ) : v.reason === "blacklisted_content" ? (
                        <span className="admin-blacklist-reason-pill">同内容拦截</span>
                      ) : null}
                    </div>
                  </td>
                  <td data-label="来源" className="admin-mono-cell admin-blacklist-source-cell">
                    <Tooltip label={sourceName} overflowOnly>
                      <span className="admin-blacklist-source-name">{sourceName}</span>
                    </Tooltip>
                  </td>
                  <td className="is-actions" data-label="操作">
                    <div className="admin-blacklist-actions">
                      {v.restorePolicy !== "none" ? (
                        <Tooltip label={sourceDeleteRunning ? "源文件删除任务运行中" : undefined}>
                          <button
                            type="button"
                            className="admin-btn"
                            onClick={() => setRemoveTarget(v)}
                            disabled={sourceDeleteRunning}
                          >
                            取消拉黑
                          </button>
                        </Tooltip>
                      ) : (
                        <span className="admin-blacklist-unavailable">
                          不可恢复
                        </span>
                      )}
                      {sourceDeletable && (
                        <VideoDeleteIconButton
                          onClick={() => setSourceDeleteTarget(v)}
                          disabled={sourceDeleteRunning}
                          title="删除"
                          ariaLabel={`删除 ${v.fileName || v.id}`}
                        />
                      )}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          {showPagination && (
            <AdminPagination
              page={displayedPage ?? page}
              totalPages={totalPages}
              total={total}
              itemLabel="视频"
              pending={listQueryPending}
              onPage={setPage}
            />
          )}
        </section>
      )}

      <ConfirmModal
        open={sourceDeleteOpen}
        title="删除全部黑名单源文件"
        message={`确定删除全部待处理的黑名单源文件吗？当前共 ${pendingSourceDeletes} 个。`}
        confirmText="确认"
        danger
        hideIcon
        centerMessage
        modalClassName="admin-modal--delete-confirm admin-modal--source-delete-flat"
        loading={sourceDeleteStarting}
        error={sourceDeleteError}
        onCancel={() => {
          setSourceDeleteOpen(false);
          setSourceDeleteError("");
        }}
        onConfirm={confirmSourceDeleteAll}
      />

      <ConfirmModal
        open={sourceDeleteTarget !== null}
        title="删除源文件"
        message={sourceDeleteTarget ? `确定删除「${sourceDeleteTarget.fileName || sourceDeleteTarget.id}」的源文件吗？` : ""}
        confirmText="确认"
        danger
        hideIcon
        centerMessage
        modalClassName="admin-modal--delete-confirm admin-modal--source-delete-flat"
        loading={sourceDeleteStarting}
        error={sourceDeleteError}
        onCancel={() => {
          setSourceDeleteTarget(null);
          setSourceDeleteError("");
        }}
        onConfirm={confirmSourceDeleteTarget}
      />

      <ConfirmModal
        open={batchSourceDeleteOpen}
        title="批量删除拉黑视频源文件"
        message={`确定删除已选中的 ${selectedIds.size} 个拉黑视频源文件吗？`}
        confirmText="确认"
        danger
        hideIcon
        centerMessage
        modalClassName="admin-modal--delete-confirm admin-modal--source-delete-flat"
        loading={sourceDeleteStarting}
        error={sourceDeleteError}
        onCancel={() => {
          setBatchSourceDeleteOpen(false);
          setSourceDeleteError("");
        }}
        onConfirm={confirmBatchSourceDelete}
      />

      <ConfirmModal
        open={removeTarget !== null}
        title="取消拉黑"
        message={
          removeTarget
            ? removeTarget.sourceDeleted
              ? `确定将「${removeTarget.fileName || removeTarget.id}」移出黑名单吗？源文件已删除，移出后仅解除同内容拦截。`
              : `确定取消拉黑「${removeTarget.fileName || removeTarget.id}」吗？`
            : ""
        }
        confirmText="确认"
        centerMessage
        loading={removing}
        error={removeError}
        onCancel={() => {
          setRemoveTarget(null);
          setRemoveError("");
        }}
        onConfirm={confirmRemove}
      />
    </div>
  );
}

// ---------- 共享小组件 ----------

function AdvancedVideoFilters({
  value,
  errors,
  onChange,
  onSubmit,
}: {
  value: VideoAdvancedFilterValues;
  errors: VideoFilterErrors;
  onChange: (value: VideoAdvancedFilterValues) => void;
  onSubmit: (event: React.FormEvent) => void;
}) {
  function updateField(key: keyof VideoAdvancedFilterValues, nextValue: string) {
    onChange({ ...value, [key]: nextValue });
  }

  const today = localDateInputValue(new Date());

  return (
    <form
      id="admin-video-advanced-filters"
      className="admin-video-advanced-filters"
      aria-label="视频高级筛选"
      onSubmit={onSubmit}
    >
      <div className="admin-video-advanced-filters__grid">
        <fieldset className="admin-video-advanced-range">
          <legend>入库时间</legend>
          <div className="admin-video-advanced-range__inputs is-date-range">
            <label>
              {!value.createdFrom && (
                <span className="admin-video-advanced-range__placeholder" aria-hidden="true">
                  年/月/日
                </span>
              )}
              <input
                type="date"
                className={[!value.createdFrom ? "is-empty" : "", errors.createdFrom ? "is-invalid" : ""].filter(Boolean).join(" ") || undefined}
                aria-label="入库开始日期"
                aria-invalid={Boolean(errors.createdFrom) || undefined}
                aria-describedby={errors.createdFrom ? "admin-video-filter-created-from-error" : undefined}
                value={value.createdFrom}
                max={earlierDateInputValue(value.createdTo, today)}
                onClick={(event) => openNativeDatePicker(event.currentTarget)}
                onChange={(event) => updateField("createdFrom", event.target.value)}
              />
              {errors.createdFrom && (
                <span id="admin-video-filter-created-from-error" className="admin-field-error" role="alert">
                  {errors.createdFrom}
                </span>
              )}
            </label>
            <span className="admin-video-advanced-range__separator">至</span>
            <label>
              {!value.createdTo && (
                <span className="admin-video-advanced-range__placeholder" aria-hidden="true">
                  年/月/日
                </span>
              )}
              <input
                type="date"
                className={[!value.createdTo ? "is-empty" : "", errors.createdTo ? "is-invalid" : ""].filter(Boolean).join(" ") || undefined}
                aria-label="入库截止日期"
                aria-invalid={Boolean(errors.createdTo) || undefined}
                aria-describedby={errors.createdTo ? "admin-video-filter-created-to-error" : undefined}
                value={value.createdTo}
                min={value.createdFrom || undefined}
                max={today}
                onClick={(event) => openNativeDatePicker(event.currentTarget)}
                onChange={(event) => updateField("createdTo", event.target.value)}
              />
              {errors.createdTo && (
                <span id="admin-video-filter-created-to-error" className="admin-field-error" role="alert">
                  {errors.createdTo}
                </span>
              )}
            </label>
          </div>
        </fieldset>

        <fieldset className="admin-video-advanced-range">
          <legend>视频时长(分钟)</legend>
          <div className="admin-video-advanced-range__inputs is-duration-range">
            <label>
              <input
                type="number"
                className={errors.durationMinMinutes ? "is-invalid" : undefined}
                aria-label="视频最短时长（分钟）"
                aria-invalid={Boolean(errors.durationMinMinutes) || undefined}
                aria-describedby={errors.durationMinMinutes ? "admin-video-filter-duration-min-error" : undefined}
                min={1}
                max={525600}
                step={1}
                inputMode="numeric"
                placeholder="不限"
                value={value.durationMinMinutes}
                onChange={(event) => updateField("durationMinMinutes", event.target.value)}
              />
              {errors.durationMinMinutes && (
                <span id="admin-video-filter-duration-min-error" className="admin-field-error" role="alert">
                  {errors.durationMinMinutes}
                </span>
              )}
            </label>
            <span className="admin-video-advanced-range__separator">至</span>
            <label>
              <input
                type="number"
                className={errors.durationMaxMinutes ? "is-invalid" : undefined}
                aria-label="视频最长时长（分钟）"
                aria-invalid={Boolean(errors.durationMaxMinutes) || undefined}
                aria-describedby={errors.durationMaxMinutes ? "admin-video-filter-duration-max-error" : undefined}
                min={value.durationMinMinutes || 1}
                max={525600}
                step={1}
                inputMode="numeric"
                placeholder="不限"
                value={value.durationMaxMinutes}
                onChange={(event) => updateField("durationMaxMinutes", event.target.value)}
              />
              {errors.durationMaxMinutes && (
                <span id="admin-video-filter-duration-max-error" className="admin-field-error" role="alert">
                  {errors.durationMaxMinutes}
                </span>
              )}
            </label>
          </div>
        </fieldset>
      </div>
    </form>
  );
}

function SearchBox({
  keyword,
  onSearch,
  loading,
}: {
  keyword: string;
  onSearch: (keyword: string) => void;
  loading: boolean;
}) {
  return (
    <SearchPanel
      className="admin-videos-filter__search search-panel--transparent"
      value={keyword}
      onSearch={onSearch}
      loading={loading}
      variant="uiverse"
      placeholder=""
    />
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="admin-error-state">
      <strong>加载失败</strong>
      <span>{message}</span>
      <button type="button" className="admin-btn" onClick={onRetry}>
        <RefreshCw size={13} /> 重试
      </button>
    </div>
  );
}

function VideoCardGridLoadingState() {
  return (
    <div
      className="admin-video-card-grid admin-video-card-grid--skeleton admin-skeleton-deferred"
      role="status"
      aria-label="视频加载中"
      aria-busy="true"
    >
      {Array.from({ length: CURRENT_VIDEO_SKELETON_CARD_COUNT }, (_, index) => (
        <div
          key={index}
          className="admin-video-card-skeleton admin-card-skeleton-surface"
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

function canDeleteBlacklistSource(v: api.AdminDeletedVideo) {
  return !v.sourceDeleted;
}

function DeleteSourceOption({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="admin-delete-source-option">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <strong>同时删除视频源文件</strong>
      </span>
    </label>
  );
}

function VideoDeleteIconButton({
  onClick,
  title,
  ariaLabel,
  disabled = false,
}: {
  onClick: () => void;
  title: string;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <Tooltip label={title}>
      <button
        type="button"
        className="admin-btn admin-video-action-icon-button is-danger"
        onClick={onClick}
        disabled={disabled}
        aria-label={ariaLabel}
      >
        <Trash2 size={15} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

function CurrentVideoCard({
  video,
  driveName,
  selected,
  onToggleSelect,
  onEdit,
  onDelete,
}: {
  video: api.AdminVideo;
  driveName: string;
  selected: boolean;
  onToggleSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <article className="admin-video-card" role="listitem">
      <div className="admin-video-card__content">
        <VideoTitleCell video={video} />
      </div>

      <dl className="admin-video-card__meta">
        <div className="admin-video-card__meta-item">
          <dt>来源</dt>
          <Tooltip label={driveName} overflowOnly>
            <dd className="admin-video-card__source">
              {driveName}
            </dd>
          </Tooltip>
        </div>
        <div className="admin-video-card__meta-item is-duration">
          <dt>时长</dt>
          <dd>{formatDur(video.durationSeconds)}</dd>
        </div>
      </dl>

      <footer className="admin-video-card__actions">
        <div className="admin-video-card__utility-actions">
          <Tooltip label="编辑视频">
            <button
              type="button"
              className="admin-btn admin-video-action-icon-button"
              onClick={onEdit}
              aria-label="编辑视频"
            >
              <Edit size={15} />
            </button>
          </Tooltip>
          <VideoDeleteIconButton
            onClick={onDelete}
            title="删除视频"
            ariaLabel="删除视频"
          />
        </div>
        <Tooltip label={selected ? "取消选择" : "选择视频"}>
          <label className="admin-video-card__select">
            <input
              className="admin-video-card__select-input"
              type="checkbox"
              checked={selected}
              onChange={onToggleSelect}
              aria-label={selected ? `取消选择「${video.title}」` : `选择「${video.title}」`}
            />
            <span
              className={`admin-video-card__select-box${selected ? " is-checked" : ""}`}
              aria-hidden="true"
            >
              {selected && <Check size={12} />}
            </span>
          </label>
        </Tooltip>
      </footer>
    </article>
  );
}

function VideoTitleCell({ video: v }: { video: api.AdminVideo }) {
  return (
    <div className="admin-video-title-cell">
      <div className="admin-video-thumb-wrap" aria-hidden="true">
        {v.thumbnailUrl ? (
          <img className="admin-video-thumb" src={v.thumbnailUrl} alt="" loading="lazy" decoding="async" />
        ) : (
          <div className="admin-video-thumb-placeholder">
            <Image size={14} />
          </div>
        )}
      </div>
      <div className="admin-video-title-body">
        <Tooltip label={v.title} overflowOnly>
          <div className="admin-video-title">{v.title}</div>
        </Tooltip>
        {fileMeta(v) && <div className="admin-video-filemeta">{fileMeta(v)}</div>}
        {(v.tags ?? []).length > 0 && (
          <div className="admin-pills admin-video-title-tags">
            {(v.tags ?? []).map((t) => (
              <Tooltip key={t} label={tagAssignmentTitle(v, t)}>
                <span
                  className="admin-pill admin-video-tag-source"
                  data-source={v.tagSources?.[t] ?? "unknown"}
                >
                  <span>{t}</span>
                  {v.tagSources?.[t] && (
                    <small>{tagAssignmentSourceLabel(v.tagSources[t])}</small>
                  )}
                </span>
              </Tooltip>
            ))}
          </div>
        )}
        <VideoFileMetaPills video={v} />
      </div>
    </div>
  );
}

function PreviewStatus({ s }: { s: string }) {
  if (s === REGEN_PREVIEW_STATUS) return <span className="admin-status is-generating">生成中</span>;
  if (s === "ready") return <span className="admin-status is-ok">就绪</span>;
  if (s === "failed") return <span className="admin-status is-error">失败</span>;
  if (s === "disabled") return <span className="admin-status">已关闭</span>;
  if (s === "skipped") return <span className="admin-status">跳过</span>;
  return <span className="admin-status is-pending">待生成</span>;
}

function VideoFileMetaPills({ video }: { video: api.AdminVideo }) {
  const parts = fileMetaParts(video);
  if (parts.length === 0) return null;

  return (
    <div className="admin-video-filemeta-pills" aria-label="视频文件信息">
      {parts.map((part, index) => (
        <span key={`${part}-${index}`} className="admin-video-filemeta-pill">
          {part}
        </span>
      ))}
    </div>
  );
}

function formatDur(sec: number): string {
  if (!sec) return "—";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function videoUpdatedAtMs(video?: api.AdminVideo): number {
  if (!video?.updatedAt) return 0;
  const value = Date.parse(video.updatedAt);
  return Number.isFinite(value) ? value : 0;
}

function useVideosPageSize(desktopPageSize: number, mobilePageSize: number) {
  const [pageSize, setPageSize] = useState(() =>
    window.matchMedia(VIDEOS_MOBILE_QUERY).matches ? mobilePageSize : desktopPageSize
  );

  useEffect(() => {
    const media = window.matchMedia(VIDEOS_MOBILE_QUERY);
    const update = () => {
      setPageSize(media.matches ? mobilePageSize : desktopPageSize);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [desktopPageSize, mobilePageSize]);

  return pageSize;
}

function EditVideoModal({
  video,
  availableTags,
  previewGenerating,
  onRegenPreview,
  onClose,
  onSaved,
}: {
  video: api.AdminVideo;
  availableTags: api.AdminTag[];
  previewGenerating: boolean;
  onRegenPreview: () => Promise<void>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const idPrefix = useId();
  const [author, setAuthor] = useState(video.author ?? "");
  const [selectedTags, setSelectedTags] = useState(video.tags ?? []);
  const [saving, setSaving] = useState(false);
  const [regeningPreview, setRegeningPreview] = useState(false);
  const [error, setError] = useState("");
  const trimmedAuthor = author.trim();
  const authorTooLong = new TextEncoder().encode(trimmedAuthor).length > MAX_VIDEO_AUTHOR_BYTES;

  function requestClose() {
    if (!saving) onClose();
  }

  function handleAuthorChange(next: string) {
    setAuthor(next);
    setError("");
  }

  async function handleSave() {
    if (authorTooLong) return;
    const authorChanged = trimmedAuthor !== (video.author ?? "").trim();
    const tagsChanged = !sameTagSet(selectedTags, video.tags ?? []);
    const payload: api.UpdateVideoInput = {};
    if (authorChanged) payload.author = trimmedAuthor;
    if (tagsChanged) payload.tags = selectedTags;
    setSaving(true);
    setError("");
    try {
      await api.updateVideo(video.id, payload);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenPreview() {
    setRegeningPreview(true);
    setError("");
    try {
      await onRegenPreview();
    } catch (e) {
      setError(e instanceof Error ? e.message : "触发失败");
    } finally {
      setRegeningPreview(false);
    }
  }

  const previewBusy = previewGenerating || regeningPreview;

  return (
    <Modal
      open
      title="编辑视频"
      ariaLabel="编辑视频"
      className="admin-modal--video-edit"
      error={error}
      onClose={requestClose}
      footer={
        <>
          <Link
            className="admin-btn admin-video-edit-view-link"
            to={`/video/${encodeURIComponent(video.id)}`}
            target="_blank"
            rel="noreferrer"
          >
            查看视频播放页
          </Link>
          <div className="admin-video-edit-footer-actions">
            <button type="button" className="admin-btn" disabled={saving} onClick={requestClose}>
              取消
            </button>
            <button
              type="button"
              className="admin-btn is-primary"
              onClick={handleSave}
              disabled={saving || authorTooLong}
            >
              {saving ? "保存中..." : "保存"}
            </button>
          </div>
        </>
      }
    >
      <div className="admin-form admin-video-edit-form">
        <section className="admin-video-edit-section">
          <h3>基本信息</h3>
          <div className="admin-video-edit-basics">
            <div className="admin-form__row">
              <label htmlFor={`${idPrefix}-video-title`}>标题</label>
              <input id={`${idPrefix}-video-title`} value={video.title} readOnly aria-readonly="true" />
            </div>
            <div className="admin-form__row">
              <label htmlFor={`${idPrefix}-video-author`}>作者</label>
              <input
                id={`${idPrefix}-video-author`}
                className={authorTooLong ? "is-invalid" : undefined}
                value={author}
                placeholder="可留空"
                disabled={saving}
                aria-invalid={authorTooLong || undefined}
                aria-describedby={authorTooLong ? `${idPrefix}-video-author-error` : undefined}
                onChange={(e) => handleAuthorChange(e.target.value)}
              />
              {authorTooLong && (
                <p id={`${idPrefix}-video-author-error`} className="admin-field-error" role="alert">
                  作者名称过长
                </p>
              )}
            </div>
          </div>
        </section>

        <section className="admin-video-edit-section">
          <h3>标签</h3>
          <div className="admin-tag-picker admin-video-tag-picker">
            {availableTags.map((tag) => (
              <label key={tag.id} className="admin-check admin-video-tag-option">
                <input
                  type="checkbox"
                  checked={selectedTags.includes(tag.label)}
                  onChange={() => {
                    setSelectedTags(toggleTag(selectedTags, tag.label));
                    setError("");
                  }}
                />
                <Tooltip label={tag.label} overflowOnly>
                  <span className="admin-video-tag-option__label">{tag.label}</span>
                </Tooltip>
              </label>
            ))}
          </div>
        </section>

        <section className="admin-video-edit-section">
          <h3>视频信息</h3>
          <dl className="admin-video-edit-meta">
            <div className="admin-video-edit-meta__item">
              <dt>来源盘</dt>
              <dd>{video.driveId}</dd>
            </div>
            <div className="admin-video-edit-meta__item">
              <dt>文件信息</dt>
              <dd>{fileMeta(video) || "—"}</dd>
            </div>
            <div className="admin-video-edit-meta__item is-preview">
              <dt>预览视频</dt>
              <dd className="admin-video-preview-actions">
                <PreviewStatus s={previewGenerating ? REGEN_PREVIEW_STATUS : video.previewStatus} />
                <button
                  type="button"
                  className="admin-btn admin-video-preview-button"
                  onClick={handleRegenPreview}
                  disabled={saving || previewBusy}
                >
                  {previewBusy ? "生成中..." : "重新生成预览"}
                </button>
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </Modal>
  );
}

function tagAssignmentSourceLabel(source: string): string {
  if (source === "manual") return "人工";
  if (source === "auto") return "自动";
  if (source === "crawler") return "爬虫";
  if (source === "telegram") return "Telegram";
  if (source === "legacy") return "自动生成";
  return source || "未知";
}

function tagAssignmentTitle(video: api.AdminVideo, label: string): string {
  const source = video.tagSources?.[label];
  const evidence = video.tagEvidence?.[label];
  return [source ? `来源：${tagAssignmentSourceLabel(source)}` : "", evidence ? `依据：${evidence}` : ""]
    .filter(Boolean)
    .join("；");
}

function fileMeta(v: api.AdminVideo): string {
  return fileMetaParts(v).join(" · ");
}

function fileMetaParts(v: api.AdminVideo): string[] {
  return [normalizeExt(v.ext), v.size > 0 ? formatBytes(v.size) : ""].filter(Boolean);
}

function normalizeExt(ext: string): string {
  const value = (ext ?? "").replace(/^\./, "").trim();
  return value ? value.toUpperCase() : "";
}

type VideoFilterErrors = Partial<Record<keyof VideoAdvancedFilterValues, string>>;

/** Each message sits on the field it names, so the filter dialog can block apply live. */
function videoFilterErrors(value: VideoAdvancedFilterValues, today: string): VideoFilterErrors {
  const errors: VideoFilterErrors = {};
  if (dateIsAfter(value.createdFrom, today)) errors.createdFrom = "入库时间不能超过当天";
  else if (dateRangeIsReversed(value.createdFrom, value.createdTo)) {
    errors.createdFrom = "入库时间开始日期不能晚于结束日期";
  }
  if (dateIsAfter(value.createdTo, today)) errors.createdTo = "入库时间不能超过当天";
  if (numberRangeIsReversed(value.durationMinMinutes, value.durationMaxMinutes)) {
    errors.durationMinMinutes = "视频时长最短值不能大于最长值";
  }
  return errors;
}

function countVideoAdvancedFilters(value: VideoAdvancedFilterValues): number {
  let count = 0;
  if (value.createdFrom || value.createdTo) count++;
  if (value.durationMinMinutes || value.durationMaxMinutes) count++;
  return count;
}

function dateRangeIsReversed(from: string, to: string): boolean {
  return !!from && !!to && from > to;
}

function dateIsAfter(value: string, maximum: string): boolean {
  return !!value && value > maximum;
}

function earlierDateInputValue(value: string, maximum: string): string {
  return value && value < maximum ? value : maximum;
}

function localDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function numberRangeIsReversed(min: string, max: string): boolean {
  return !!min && !!max && Number(min) > Number(max);
}

function openNativeDatePicker(input: HTMLInputElement) {
  if (typeof input.showPicker !== "function") return;
  try {
    input.showPicker();
  } catch {
    // Some browsers expose showPicker but restrict when it may be called.
  }
}

function toggleTag(tags: string[], label: string): string[] {
  return tags.includes(label) ? tags.filter((tag) => tag !== label) : [...tags, label];
}
