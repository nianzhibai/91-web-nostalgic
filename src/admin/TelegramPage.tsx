import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router";
import {
  Check,
  Clock3,
  HardDrive,
  History,
  Link2,
  Loader2,
  Radio,
  UserRound,
} from "lucide-react";
import * as api from "./api";
import { AdminPagination } from "./AdminPagination";
import { useAdminRouteActive } from "./AdminRouteCache";
import { useToast } from "@/components/ToastContext";
import { Select } from "@/components/Select";
import { TelegramIcon } from "@/components/icons/TelegramIcon";
import { formatRecentTime } from "@/lib/format";
import { formatBytes } from "./storageFormat";
import { importStageLabel } from "./telegram/config";
import { useTelegramAvailability } from "./telegram/useTelegramAvailability";
import { useTelegramStatus } from "./telegram/TelegramStatusProvider";
import { useAdminResource } from "./useAdminResource";
import { TelegramUploadSettings } from "./telegram/TelegramUploadSettings";
import { StatusCard } from "./telegram/StatusCard";
import { YTDLPPanel } from "./telegram/YTDLPPanel";
import "@/styles/telegram.css";

const RECENT_IMPORT_LIMIT = 32;
const IMPORT_PAGE_SIZE = 8;
const activeImportStates = new Set([
  "queued",
  "downloading",
  "validating",
  "saving",
]);

const stateLabels: Record<string, string> = {
  disabled: "未启用",
  connecting: "连接中",
  connected: "连接正常",
  error: "连接异常",
  conflict: "连接冲突",
  needs_reconnect: "等待恢复接收",
};
const dateLabel = (value?: string) =>
  !value || value.startsWith("0001-")
    ? "尚无记录"
    : new Date(value).toLocaleString();

const TEST_PASSED_FEEDBACK_MS = 2000;

function ImportDetails({ job }: { job: api.ImportJob }) {
  const isLink = job.sourceKind === "ytdlp";
  const createdAt = formatRecentTime(job.createdAt);
  const transferring = job.state === "downloading" && job.totalBytes > 0 && job.bytesDownloaded > 0;
  const status = activeImportStates.has(job.state) ? "active" : job.state;

  return (
    <>
      <div className="tg-job-source" aria-hidden="true">
        {isLink ? <Link2 size={18} /> : <TelegramIcon size={20} />}
      </div>
      <div className="tg-job-body">
        <div className="tg-job-head">
          <h4 className="tg-job-title" title={job.title || undefined}>{job.title || "未命名视频"}</h4>
          <span className={`tg-job-status tg-job-status--${status}`}>{importStageLabel(job)}</span>
        </div>
        <ul className="tg-job-meta">
          <li className="tg-job-origin" title={isLink ? job.sourceLabel : undefined}>
            {isLink ? job.sourceLabel || "外部链接" : "Telegram"}
          </li>
          {job.totalBytes > 0 && !transferring && (
            <li><HardDrive size={13} aria-hidden="true" />{formatBytes(job.totalBytes)}</li>
          )}
          {createdAt && (
            <li>
              <Clock3 size={13} aria-hidden="true" />
              <time dateTime={job.createdAt} title={dateLabel(job.createdAt)}>{createdAt}</time>
            </li>
          )}
          {job.senderId && (
            <li title="发送者 Telegram ID">
              <UserRound size={13} aria-hidden="true" />
              <span className="sr-only">发送者 </span>{job.senderId}
            </li>
          )}
          {job.retryCount > 0 && <li className="tg-job-retry">已重试 {job.retryCount} 次</li>}
        </ul>
        {transferring && (
          <div className="tg-job-progress">
            <progress aria-label="下载进度" value={job.bytesDownloaded} max={job.totalBytes} />
            <span>{formatBytes(job.bytesDownloaded)} / {formatBytes(job.totalBytes)}</span>
          </div>
        )}
        {job.error && <p className="tg-job-error">{job.error}</p>}
      </div>
    </>
  );
}

export function TelegramPage() {
  const active = useAdminRouteActive();
  const { enabled, error } = useTelegramAvailability();
  if (enabled === false) {
    return active ? (
      <Navigate to="/admin/settings?section=telegram" replace />
    ) : null;
  }
  if (enabled === null) {
    if (!error) return null;
    return (
      <div className="admin-page telegram-page">
        <p className="tg-error" role="alert">
          {error}
        </p>
        <Link to="/admin/settings?section=telegram">前往 Telegram 配置</Link>
      </div>
    );
  }
  return <TelegramWorkspace />;
}

function TelegramWorkspace() {
  const active = useAdminRouteActive();
  const { show } = useToast();
  const statusResource = useTelegramStatus();
  // The backend already includes bot-origin yt-dlp jobs in source=telegram.
  const jobsResource = useAdminResource((signal) => api.listTelegramImports(RECENT_IMPORT_LIMIT, signal), {
    queryKey: "telegram-imports", active, initialData: [],
    intervalMs: (items) => items.some((job) => activeImportStates.has(job.state)) ? 5000 : 15_000,
  });
  const status = statusResource.data;
  const jobs = jobsResource.data;
  const loading = jobsResource.loading;
  const error = jobsResource.error;
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState("");
  // A passing test changes nothing on screen, so the button itself confirms it.
  const [testPassed, setTestPassed] = useState(false);
  useEffect(() => {
    if (!testPassed) return;
    const timer = window.setTimeout(() => setTestPassed(false), TEST_PASSED_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [testPassed]);

  const filteredJobs = jobs.filter(
    (job) =>
      !filter ||
      (filter === "active"
        ? activeImportStates.has(job.state)
        : job.state === filter),
  );
  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / IMPORT_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * IMPORT_PAGE_SIZE;
  const pagedJobs = filteredJobs.slice(pageStart, pageStart + IMPORT_PAGE_SIZE);

  useEffect(() => {
    setPage((current) => Math.min(current, totalPages));
  }, [totalPages]);

  async function run(name: string, action: () => Promise<void>, target: "status" | "jobs" = "status") {
    setBusy(name);
    try {
      await action();
      await (target === "jobs" ? jobsResource : statusResource).invalidate();
      return true;
    } catch (err) {
      show(err instanceof Error ? err.message : "操作失败", "error");
      return false;
    } finally {
      setBusy("");
    }
  }
  const connection = status?.connection;
  const state = connection?.state ?? "connecting";
  const connectionError = ["error", "conflict", "needs_reconnect"].includes(state);
  const needsResume = state === "needs_reconnect";

  return (
    <div className="admin-page telegram-page">
      <div className="tg-overview">
        <StatusCard
          id="tg-connection"
          title="连接状态"
          icon={Radio}
          resource={statusResource}
          tone={connectionError ? "error" : state === "connected" ? "connected" : state === "connecting" ? "pending" : "idle"}
          label={stateLabels[state] ?? state}
          meta={connection?.username && `@${connection.username}`}
          action={
            <>
              <button
                type="button"
                className="admin-btn"
                disabled={!!busy || !connection?.enabled}
                onClick={async () => {
                  setTestPassed(false);
                  const passed = await run("test", async () => {
                    await api.testTelegram();
                  });
                  setTestPassed(passed);
                }}
              >
                {busy === "test" ? (
                  <Loader2 size={14} className="tg-spin" aria-hidden="true" />
                ) : testPassed ? (
                  <Check size={14} aria-hidden="true" />
                ) : null}
                {testPassed ? "连接正常" : "测试连接"}
              </button>
              <span className="sr-only" role="status" aria-live="polite">
                {testPassed ? "连接正常" : ""}
              </span>
            </>
          }
        >
          <dl className="tg-connection-metrics">
            <div>
              <dt>最近连接</dt>
              <dd>{connection ? dateLabel(connection.lastConnected) : "—"}</dd>
            </div>
            <div>
              <dt>最近消息</dt>
              <dd>{connection ? dateLabel(connection.lastMessage) : "—"}</dd>
            </div>
            <div>
              <dt>存储可用</dt>
              <dd>
                {connection ? formatBytes(connection.cacheAvailableBytes) : "—"}
              </dd>
            </div>
          </dl>
          {!!connection?.notificationFailures && (
            <p className="tg-note">
              有 {connection.notificationFailures}{" "}
              条结果通知发送失败，视频保存结果不受影响。
            </p>
          )}
          {needsResume && (
            <div className="tg-actions tg-panel-footer">
              <button
                className="admin-btn"
                disabled={!!busy}
                onClick={() =>
                  void run("resume", async () => {
                    await api.resumeTelegram();
                  })
                }
              >
                恢复接收
              </button>
            </div>
          )}
        </StatusCard>
        <YTDLPPanel />
      </div>
      <TelegramUploadSettings />
      <section className="tg-panel" aria-labelledby="tg-jobs">
        <div className="tg-heading">
          <h3 id="tg-jobs">
            <History size={16} aria-hidden="true" />最近导入
          </h3>
          <Select
            size="sm"
            aria-label="任务状态"
            value={filter}
            onValueChange={(next) => {
              setFilter(next);
              setPage(1);
            }}
            options={[
              { value: "", label: "全部状态" },
              { value: "active", label: "处理中" },
              { value: "completed", label: "已保存" },
              { value: "failed", label: "失败" },
              { value: "canceled", label: "已取消" },
            ]}
          />
        </div>
        {error && (
          <div className="tg-actions">
            <p className="tg-error" role="alert">{error}</p>
            <button type="button" className="admin-btn" onClick={() => void jobsResource.refresh()}>重试</button>
          </div>
        )}
        {loading ? (
          <p className="tg-empty" role="status">
            正在加载记录…
          </p>
        ) : (
          !filteredJobs.length &&
          !error && (
            <div className="tg-empty">
              <p>{filter ? "暂无记录" : "暂无导入记录"}</p>
            </div>
          )
        )}
        <div className="tg-jobs" hidden={loading}>
          {pagedJobs.map((job) => (
            <article key={job.id} className="tg-job">
              <ImportDetails job={job} />
              {(job.videoHref || job.canCancel || job.canRetry) && (
                <div className="tg-job-actions">
                  {job.videoHref && (
                    <Link className="admin-btn" to={job.videoHref}>打开视频</Link>
                  )}
                  {job.canCancel && (
                    <button
                      className="admin-btn"
                      disabled={!!busy}
                      onClick={() =>
                        void run(job.id, async () => {
                          await api.cancelImport(job.id);
                        }, "jobs")
                      }
                    >
                      取消
                    </button>
                  )}
                  {job.canRetry && (
                    <button
                      className="admin-btn"
                      disabled={!!busy}
                      onClick={() =>
                        void run(job.id, async () => {
                          await api.retryImport(job.id);
                        }, "jobs")
                      }
                    >
                      重试
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>
      {totalPages > 1 && (
        <AdminPagination
          page={currentPage}
          totalPages={totalPages}
          total={filteredJobs.length}
          itemLabel="记录"
          pending={loading}
          onPage={setPage}
        />
      )}
    </div>
  );
}
