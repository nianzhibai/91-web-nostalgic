import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Link } from "react-router";
import { RefreshCw, Trash2 } from "lucide-react";
import { MOBILE_NAV_QUERY, useMediaQuery } from "@/lib/responsive";
import * as api from "./api";
import { useToast } from "@/components/ToastContext";
import { Select } from "@/components/Select";
import { ConfirmModal } from "./ConfirmModal";
import { AdminEmptyVisual } from "./AdminEmptyVisual";
import { AdminPagination } from "./AdminPagination";
import { ResourceErrorBanners } from "./ResourceErrorBanners";
import { formatBytes } from "./storageFormat";
import { useAdminRouteActive } from "./AdminRouteCache";
import { useAdminPaginationSync } from "./useAdminPaginationSync";
import { useAdminResource } from "./useAdminResource";
import { buildVideoSourceNameMap, mergedVideoSourceOptions } from "./videoSourceNames";
import { Tooltip } from "@/components/Tooltip";

const MERGED_PAGE_SIZE = 20;

type PageSetter = Dispatch<SetStateAction<number>>;
type SourceStateFilter = "" | api.MergedVideo["sourceState"];

const SOURCE_STATE_OPTIONS: Array<{ value: SourceStateFilter; label: string }> = [
  { value: "", label: "全部状态" },
  { value: "recorded", label: "源文件仍在" },
  { value: "gone", label: "源文件已删" },
  { value: "replaced", label: "源文件已替换" },
];

function sourceStateLabel(item: api.MergedVideo): string {
  if (item.sourceState === "gone") return "源文件已删";
  if (item.sourceState === "replaced") return "源文件已替换";
  return item.sharedSource ? "共用源文件" : "源文件仍在";
}

// The backend records the matching signal, not who confirmed the merge: a merge
// confirmed in review keeps its signature evidence. The last two keys come from
// legacy blacklist records migrated into merged videos.
function mergeReasonLabel(reason: string): string {
  switch (reason) {
    case "content_hash":
      return "哈希一致";
    case "sampled_sha256":
      return "指纹一致";
    case "content_signature":
    case "content_frames":
      return "画面一致";
    case "file_name_size":
      return "文件名和大小一致";
    case "title_duration_thumbnail":
      return "标题时长封面一致";
    default:
      return "依据未记录";
  }
}

function formatMergedAt(timestampMs: number): string {
  if (!timestampMs) return "—";
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return "—";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function mergedSourceDeleteConflictMessage(error: api.APIResponseError): string {
  switch (error.code as api.MergedSourceDeleteErrorCode | undefined) {
    case "source_revision_changed":
      return "源文件状态已变化，已刷新列表，请核对后重试";
    case "source_shared":
      return "该源文件正被其他活动视频共用，不可删除";
    case "source_replaced":
      return "网盘该位置的文件已被替换，已跳过删除";
    case "source_unverified":
      return "无法核实源文件身份，已取消删除以保护文件";
    case "source_removal_in_progress":
      return "该源文件正在删除中，请稍后重试";
    default:
      return error.message || "删除源文件失败";
  }
}

export function MergedVideosTab({
  drives,
  crawlers = [],
  includeTelegram = false,
  page,
  setPage,
}: {
  drives: api.AdminDrive[];
  crawlers?: api.AdminCrawler[];
  includeTelegram?: boolean;
  page: number;
  setPage: PageSetter;
}) {
  const routeActive = useAdminRouteActive();
  const compact = useMediaQuery(MOBILE_NAV_QUERY);
  const { show } = useToast();
  const [driveId, setDriveId] = useState("");
  const [sourceState, setSourceState] = useState<SourceStateFilter>("");
  const [deleteTarget, setDeleteTarget] = useState<api.MergedVideo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const queryKey = JSON.stringify([page, MERGED_PAGE_SIZE, driveId, sourceState]);
  const resource = useAdminResource<api.MergedVideoList | null>(
    (signal) =>
      api.listMergedVideos(
        {
          driveId: driveId || undefined,
          sourceState: sourceState || undefined,
          page,
          size: MERGED_PAGE_SIZE,
        },
        signal
      ),
    { queryKey, active: routeActive, intervalMs: null, initialData: null }
  );

  const previousResult = useRef<{ data: api.MergedVideoList; page: number } | null>(null);
  if (resource.data) previousResult.current = { data: resource.data, page };
  const visibleResult = previousResult.current;
  const items = visibleResult?.data.items ?? [];
  const total = visibleResult?.data.total ?? 0;
  const loading = resource.loading;
  const loadError = resource.ready ? "" : resource.error;
  const displayedPage = visibleResult?.page ?? null;

  const totalPages = Math.max(1, Math.ceil(total / MERGED_PAGE_SIZE));
  const settled = resource.ready && !resource.refreshing && !resource.failure;
  const showInitialLoading = (displayedPage === null || items.length === 0) && !loadError && loading;
  useAdminPaginationSync({
    active: routeActive,
    page,
    pageSize: MERGED_PAGE_SIZE,
    totalPages,
    settled,
    setPage,
  });

  const driveNameMap = buildVideoSourceNameMap(drives, crawlers);
  const sourceOptions = mergedVideoSourceOptions(drives, crawlers, includeTelegram);
  const hasFilter = Boolean(driveId || sourceState);

  function handleStateChange(next: SourceStateFilter) {
    setSourceState(next);
    setPage(1);
  }

  function handleDriveChange(next: string) {
    setDriveId(next);
    setPage(1);
  }

  async function confirmDeleteSource() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    setDeleteError("");
    try {
      await api.deleteMergedVideoSource(target.videoId, target.sourceRevision);
      setDeleteTarget(null);
      show("已删除重复源文件，保留视频及旧链接映射不变", "success");
      void resource.invalidate();
    } catch (error) {
      if (error instanceof api.APIResponseError && error.status === 409) {
        setDeleteTarget(null);
        show(mergedSourceDeleteConflictMessage(error), "info");
        void resource.invalidate();
      } else {
        setDeleteError(error instanceof Error ? error.message : "删除源文件失败");
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="admin-videos-merged">
      <ResourceErrorBanners
        failures={[
          { label: "已合并列表更新失败", error: resource.ready && resource.error, retry: resource.refresh },
        ]}
      />

      <div className="admin-page__actions admin-merged-filters">
        {compact ? (
          <div className="admin-merged-filters__select-wrap">
            <Select
              size="sm"
              aria-label="按源文件状态筛选"
              value={sourceState}
              onValueChange={(next) => handleStateChange(next as SourceStateFilter)}
              options={SOURCE_STATE_OPTIONS}
            />
          </div>
        ) : (
          <div className="admin-merged-filters__group" role="group" aria-label="源文件状态筛选">
            {SOURCE_STATE_OPTIONS.map((option) => (
              <button
                key={option.value || "all"}
                type="button"
                className={`admin-merged-filter-pill${sourceState === option.value ? " is-active" : ""}`}
                aria-pressed={sourceState === option.value}
                onClick={() => handleStateChange(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
        <div className="admin-merged-filters__source-wrap">
          <Select
            size="sm"
            aria-label="按来源盘筛选已合并视频"
            value={driveId}
            onValueChange={handleDriveChange}
            options={sourceOptions}
          />
        </div>
      </div>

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
          variant={hasFilter ? "no-results" : "empty"}
          text={hasFilter ? "未查询到" : "暂无已合并视频"}
          className="admin-empty-state admin-empty-state--plain"
        />
      ) : (
        <section
          className={`admin-videos-results${loading ? " is-page-loading" : ""}`}
          aria-label="已合并视频列表"
          aria-busy={loading || undefined}
          inert={loading}
        >
          <table className="admin-table admin-table--static-rows admin-merged-table admin-videos-results__content">
            <thead>
              <tr>
                <th>文件名</th>
                <th>来源</th>
                <th>大小</th>
                <th>合并时间</th>
                <th className="is-actions">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const sourceName = driveNameMap.get(item.driveId) ?? item.driveId;
                const canDeleteSource = item.sourceState === "recorded" && !item.sharedSource;
                return (
                  <tr key={item.videoId}>
                    <td className="admin-merged-table__file" data-label="文件名">
                      <div className="admin-merged-filecell">
                        <Tooltip label={item.fileName || item.videoId} overflowOnly>
                          <span className="admin-merged-filename">
                            {item.fileName || <span className="admin-text-faint">（无文件名）</span>}
                          </span>
                        </Tooltip>
                        <div className="admin-merged-badges">
                          <span
                            className={`admin-merged-state-pill is-${item.sourceState}${item.sharedSource ? " is-shared" : ""}`}
                          >
                            {sourceStateLabel(item)}
                          </span>
                          <span className="admin-merged-reason-pill">
                            {mergeReasonLabel(item.mergeReason)}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td data-label="来源" className="admin-mono-cell admin-merged-table__meta admin-merged-table__source">
                      <Tooltip label={sourceName} overflowOnly>
                        <span className="admin-merged-source-name">
                          {sourceName}
                        </span>
                      </Tooltip>
                    </td>
                    <td data-label="大小" className="admin-mono-cell admin-merged-table__meta admin-merged-table__size">
                      {item.sizeBytes > 0 ? formatBytes(item.sizeBytes) : "—"}
                    </td>
                    <td data-label="合并时间" className="admin-mono-cell admin-merged-table__meta admin-merged-table__time">
                      {formatMergedAt(item.mergedAt)}
                    </td>
                    <td className="is-actions admin-merged-table__actions" data-label="操作">
                      <div className="admin-merged-actions">
                        <Link
                          className="admin-btn"
                          to={`/video/${encodeURIComponent(item.canonicalVideoId)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          查看保留视频
                        </Link>
                        {canDeleteSource && (
                          <Tooltip label="删除重复源文件">
                            <button
                              type="button"
                              className="admin-btn admin-video-action-icon-button is-danger"
                              onClick={() => setDeleteTarget(item)}
                              aria-label={`删除 ${item.fileName || item.videoId} 源文件`}
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </button>
                          </Tooltip>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {totalPages > 1 && (
            <AdminPagination
              page={displayedPage ?? page}
              totalPages={totalPages}
              total={total}
              itemLabel="条记录"
              pending={loading}
              onPage={setPage}
            />
          )}
        </section>
      )}

      <ConfirmModal
        open={deleteTarget !== null}
        title="删除重复源文件"
        message={
          deleteTarget
            ? `确定删除「${deleteTarget.fileName || deleteTarget.videoId}」对应的重复源文件吗？保留视频及旧链接映射不会受影响。`
            : ""
        }
        confirmText="确认删除"
        danger
        hideIcon
        centerMessage
        modalClassName="admin-modal--delete-confirm admin-modal--source-delete-flat"
        loading={deleting}
        error={deleteError}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteError("");
        }}
        onConfirm={confirmDeleteSource}
      />
    </div>
  );
}
