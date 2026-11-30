import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Link } from "react-router";
import { ExternalLink, Image, RefreshCw } from "lucide-react";
import * as api from "./api";
import { useToast } from "@/components/ToastContext";
import { ConfirmModal } from "./ConfirmModal";
import { AdminEmptyVisual } from "./AdminEmptyVisual";
import { AdminPagination } from "./AdminPagination";
import { ResourceErrorBanners } from "./ResourceErrorBanners";
import { formatBytes } from "./storageFormat";
import { useAdminRouteActive } from "./AdminRouteCache";
import { useAdminPaginationSync } from "./useAdminPaginationSync";
import { useAdminResource } from "./useAdminResource";
import { buildVideoSourceNameMap } from "./videoSourceNames";
import { Tooltip } from "@/components/Tooltip";

const REVIEWS_PAGE_SIZE = 10;

type PageSetter = Dispatch<SetStateAction<number>>;

type PendingMerge = {
  keep: api.AdminVideo;
  merge: api.AdminVideo;
};

function verdictLabel(verdict: api.DuplicateReviewEvidence["verdict"]): string {
  if (verdict === "strong") return "高度相似";
  if (verdict === "probable") return "疑似重复";
  return "待复核";
}

function formatDuration(seconds: number): string {
  if (!seconds) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatSeenAt(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function reviewKey(review: api.DuplicateReview): string {
  return `${review.left.id}:${review.right.id}`;
}

export function DuplicateReviewsTab({
  drives,
  crawlers = [],
  page,
  setPage,
}: {
  drives: api.AdminDrive[];
  crawlers?: api.AdminCrawler[];
  page: number;
  setPage: PageSetter;
}) {
  const routeActive = useAdminRouteActive();
  const { show } = useToast();
  const [pendingMerge, setPendingMerge] = useState<PendingMerge | null>(null);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState("");
  const [dismissingKey, setDismissingKey] = useState("");

  const queryKey = JSON.stringify([page, REVIEWS_PAGE_SIZE]);
  const resource = useAdminResource<api.DuplicateReviewList | null>(
    (signal) => api.listDuplicateReviews({ page, size: REVIEWS_PAGE_SIZE }, signal),
    { queryKey, active: routeActive, intervalMs: null, initialData: null }
  );

  const previousResult = useRef<{ data: api.DuplicateReviewList; page: number } | null>(null);
  if (resource.data) previousResult.current = { data: resource.data, page };
  const visibleResult = previousResult.current;
  const items = visibleResult?.data.items ?? [];
  const total = visibleResult?.data.total ?? 0;
  const loading = resource.loading;
  const loadError = resource.ready ? "" : resource.error;
  const displayedPage = visibleResult?.page ?? null;

  const totalPages = Math.max(1, Math.ceil(total / REVIEWS_PAGE_SIZE));
  const settled = resource.ready && !resource.refreshing && !resource.failure;
  const showInitialLoading = (displayedPage === null || items.length === 0) && !loadError && loading;
  useAdminPaginationSync({
    active: routeActive,
    page,
    pageSize: REVIEWS_PAGE_SIZE,
    totalPages,
    settled,
    setPage,
  });

  const driveNameMap = buildVideoSourceNameMap(drives, crawlers);

  async function confirmMerge() {
    if (!pendingMerge) return;
    const { keep, merge } = pendingMerge;
    setMerging(true);
    setMergeError("");
    try {
      await api.mergeDuplicateReview(keep.id, merge.id);
      setPendingMerge(null);
      void resource.invalidate();
      if (resource.ready && items.length === 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      }
    } catch (error) {
      if (error instanceof api.APIResponseError && (error.status === 404 || error.status === 409)) {
        setPendingMerge(null);
        show(
          error.status === 404
            ? "该复核项已处理或不存在，已刷新列表"
            : "视频状态已变化，已刷新列表，请重新核对",
          "info"
        );
        void resource.invalidate();
      } else {
        setMergeError(error instanceof Error ? error.message : "合并失败");
      }
    } finally {
      setMerging(false);
    }
  }

  async function handleDismiss(review: api.DuplicateReview) {
    const key = reviewKey(review);
    if (dismissingKey) return;
    setDismissingKey(key);
    try {
      await api.dismissDuplicateReview(review.left.id, review.right.id);
      void resource.invalidate();
      if (resource.ready && items.length === 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      }
    } catch (error) {
      if (error instanceof api.APIResponseError && error.status === 404) {
        show("该复核项已处理或不存在，已刷新列表", "info");
        void resource.invalidate();
      } else {
        show(error instanceof Error ? error.message : "操作失败", "error");
      }
    } finally {
      setDismissingKey("");
    }
  }

  return (
    <div className="admin-videos-reviews">
      <ResourceErrorBanners
        failures={[
          { label: "待复核列表更新失败", error: resource.ready && resource.error, retry: resource.refresh },
        ]}
      />

      {showInitialLoading ? null : loadError ? (
        <div className="admin-error-state">
          <strong>加载失败</strong>
          <span>{loadError}</span>
          <button type="button" className="admin-btn" onClick={resource.refresh}>
            <RefreshCw size={13} /> 重试
          </button>
        </div>
      ) : items.length === 0 ? (
        <AdminEmptyVisual
          variant="empty"
          text="暂无待复核重复视频"
          className="admin-empty-state admin-empty-state--plain"
        />
      ) : (
        <section
          className={`admin-videos-results${loading ? " is-page-loading" : ""}`}
          aria-label="疑似重复待复核列表"
          aria-busy={loading || undefined}
          inert={loading}
        >
          <div className="admin-review-list admin-videos-results__content">
            {items.map((review) => {
              const key = reviewKey(review);
              const busy = merging || dismissingKey === key;
              const { evidence } = review;
              return (
                <article key={key} className="admin-review-card">
                  <header className="admin-review-card__head">
                    <div className="admin-review-card__evidence">
                      <span className={`admin-review-verdict is-${evidence.verdict}`}>
                        {verdictLabel(evidence.verdict)}
                      </span>
                      <span>
                        窗口 {evidence.matchedWindows}/{evidence.windows}
                      </span>
                      <span>
                        帧 {evidence.matchedFrames}/{evidence.frames}
                      </span>
                      <span>距离中位数 {evidence.medianDistance}</span>
                      {evidence.static && (
                        <span className="admin-review-static-pill">静态画面</span>
                      )}
                    </div>
                    {review.firstSeenAt && (
                      <time className="admin-review-card__time" dateTime={review.firstSeenAt}>
                        发现于 {formatSeenAt(review.firstSeenAt)}
                      </time>
                    )}
                  </header>

                  <div className="admin-review-pair">
                    <ReviewVideoSide
                      video={review.left}
                      driveName={driveNameMap.get(review.left.driveId) ?? review.left.driveId}
                      disabled={busy}
                      onKeep={() => setPendingMerge({ keep: review.left, merge: review.right })}
                    />
                    <ReviewVideoSide
                      video={review.right}
                      driveName={driveNameMap.get(review.right.driveId) ?? review.right.driveId}
                      disabled={busy}
                      onKeep={() => setPendingMerge({ keep: review.right, merge: review.left })}
                    />
                  </div>

                  <footer className="admin-review-card__footer">
                    <button
                      type="button"
                      className="admin-btn"
                      disabled={busy}
                      onClick={() => void handleDismiss(review)}
                    >
                      {dismissingKey === key ? "处理中..." : "不是重复"}
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>

          {totalPages > 1 && (
            <AdminPagination
              page={displayedPage ?? page}
              totalPages={totalPages}
              total={total}
              itemLabel="组复核"
              pending={loading}
              onPage={setPage}
            />
          )}
        </section>
      )}

      <ConfirmModal
        open={pendingMerge !== null}
        title="确认合并重复视频"
        message={
          pendingMerge
            ? `确定保留「${pendingMerge.keep.title}」并将「${pendingMerge.merge.title}」合并进去吗？被合并视频的原网盘文件会保留，之后可在「已合并」中按需清理。`
            : ""
        }
        confirmText="确认合并"
        hideIcon
        centerMessage
        modalClassName="admin-modal--delete-confirm admin-modal--video-delete-flat"
        loading={merging}
        error={mergeError}
        onCancel={() => {
          setPendingMerge(null);
          setMergeError("");
        }}
        onConfirm={confirmMerge}
      />
    </div>
  );
}

function ReviewVideoSide({
  video,
  driveName,
  disabled,
  onKeep,
}: {
  video: api.AdminVideo;
  driveName: string;
  disabled: boolean;
  onKeep: () => void;
}) {
  return (
    <div className="admin-review-side">
      <div className="admin-review-side__main">
        <div className="admin-review-side__thumb" aria-hidden="true">
          {video.thumbnailUrl ? (
            <img src={video.thumbnailUrl} alt="" loading="lazy" decoding="async" />
          ) : (
            <div className="admin-video-thumb-placeholder">
              <Image size={16} />
            </div>
          )}
        </div>
        <div className="admin-review-side__body">
          <div className="admin-review-side__title-row">
            <Tooltip label={video.title} overflowOnly>
              <strong className="admin-review-side__title">
                {video.title}
              </strong>
            </Tooltip>
            <Tooltip label="打开播放页对比">
              <Link
                className="admin-review-side__play"
                to={`/video/${encodeURIComponent(video.id)}`}
                target="_blank"
                rel="noreferrer"
                aria-label={`打开「${video.title}」播放页`}
              >
                <ExternalLink size={14} aria-hidden="true" />
              </Link>
            </Tooltip>
          </div>
          <Tooltip label={video.fileName} overflowOnly>
            <div className="admin-review-side__filename">
              {video.fileName}
            </div>
          </Tooltip>
          <div className="admin-review-side__meta">
            <span>{driveName}</span>
            <span>{formatDuration(video.durationSeconds)}</span>
            <span>{video.size > 0 ? formatBytes(video.size) : "—"}</span>
            {video.ext && <span>{video.ext.replace(/^\./, "").toUpperCase()}</span>}
          </div>
        </div>
      </div>
      <div className="admin-review-side__actions">
        <button
          type="button"
          className="admin-btn is-primary"
          disabled={disabled}
          onClick={onKeep}
        >
          保留此视频并合并另一项
        </button>
      </div>
    </div>
  );
}
