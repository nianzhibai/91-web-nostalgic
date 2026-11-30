import {
  type ReactNode,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import * as api from "./api";
import { ConfirmModal } from "./ConfirmModal";
import { useToast } from "@/components/ToastContext";
import { useNativeBackHandler } from "@/lib/useNativeBack";
import { useLogScroller } from "./useLogScroller";
import { useRuntimeLogs } from "./useRuntimeLogs";
import {
  useAdminRouteActive,
  useAdminRouteRevalidation,
} from "./AdminRouteCache";
import { copyTextToClipboard } from "../lib/clipboard";
import { Tooltip } from "@/components/Tooltip";

const AUTO_REFRESH_STORAGE_KEY = "admin.logs.autoRefresh";
const EMPTY_LOG_ENTRIES: api.AdminLogEntry[] = [];
const contextKeys = ["component", "requestId", "taskId", "driveId", "videoId", "fileId", "stage"] as const;

function initialAutoRefreshPreference() {
  if (typeof window === "undefined") return true;
  try {
    const stored = window.localStorage.getItem(AUTO_REFRESH_STORAGE_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

const levelLabels: Record<api.AdminLogLevel, string> = {
  debug: "DEBUG",
  info: "INFO",
  warn: "WARN",
  error: "ERROR",
};

const sourceLabels: Record<api.AdminLogSource, string> = {
  app: "应用",
  http: "访问",
};

const sourceOptions: Array<{
  value: api.AdminLogSource | "";
  label: string;
}> = [
  { value: "", label: "ALL" },
  { value: "app", label: "应用" },
  { value: "http", label: "访问" },
];

const levelOptions: Array<{
  value: api.AdminLogLevel | "";
  label: string;
}> = [
  { value: "", label: "ALL" },
  { value: "debug", label: "DEBUG" },
  { value: "info", label: "INFO" },
  { value: "warn", label: "WARN" },
  { value: "error", label: "ERROR" },
];

const statusOptions = [
  { value: "", label: "ALL" },
  { value: "2xx", label: "2xx" },
  { value: "3xx", label: "3xx" },
  { value: "4xx", label: "4xx" },
  { value: "5xx", label: "5xx" },
] as const;

const methodOptions: Array<{
  value: api.AdminLogMethod | "";
  label: string;
}> = [
  { value: "", label: "ALL" },
  { value: "GET", label: "GET" },
  { value: "POST", label: "POST" },
  { value: "PUT", label: "PUT" },
  { value: "PATCH", label: "PATCH" },
  { value: "DELETE", label: "DELETE" },
  { value: "OPTIONS", label: "OPTIONS" },
  { value: "HEAD", label: "HEAD" },
];

type StructuredHTTPAccessLog = {
  requestId?: string;
  method: string;
  path: string;
  route?: string;
  remote: string;
  status: number;
  bytes: number;
  elapsed: string;
};

function formatTimestamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (part: number) => String(part).padStart(2, "0");
  return [
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
  ].join(" ");
}

export function formatDurationMs(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return "-";
  if (ms < 1) return `${Math.round(ms * 1000)}µs`;
  if (ms < 1000) return `${ms.toFixed(ms < 10 ? 2 : 1)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatAttrs(attrs?: Record<string, unknown>) {
  if (!attrs) return "";
  const keys = Object.keys(attrs).sort();
  if (keys.length === 0) return "";
  return keys
    .map((key) => {
      const val = attrs[key];
      const rendered = typeof val === "string" ? (/\s/.test(val) ? JSON.stringify(val) : val) : JSON.stringify(val);
      return `${key}=${rendered}`;
    })
    .join(" ");
}

function formatRawLine(entry: api.AdminLogEntry) {
  const parts: string[] = [
    formatTimestamp(entry.timestamp),
    `[${levelLabels[entry.level]}]`,
    `[${entry.source}]`,
  ];
  if (entry.http) {
    parts.push(
      `${entry.http.method} ${entry.http.path} ${entry.http.status} ${entry.http.bytes}B ${formatDurationMs(entry.http.durationMs)}`
    );
    if (entry.http.remote) parts.push(`remote=${entry.http.remote}`);
  }
  for (const key of contextKeys) {
    if (entry[key]) parts.push(`${key}=${JSON.stringify(entry[key])}`);
  }
  if (entry.message) parts.push(entry.message);
  const attrsText = formatAttrs(entry.attrs);
  if (attrsText) parts.push(attrsText);
  if (entry.error) parts.push(`error=${entry.error}`);
  const line = parts.join(" ");
  return entry.stack ? `${line}\n${entry.stack}` : line;
}

function formatByteCount(value: number) {
  const bytes = Math.max(0, Number.isFinite(value) ? value : 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) {
    return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  }
  if (bytes < 1024 ** 3) {
    return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  }
  return `${(bytes / 1024 ** 3).toFixed(bytes < 10 * 1024 ** 3 ? 1 : 0)} GB`;
}

export function structuredHTTPAccessLog(
  entry: api.AdminLogEntry
): StructuredHTTPAccessLog | null {
  if (entry.source !== "http" || !entry.http) return null;
  return {
    requestId: entry.requestId,
    method: entry.http.method,
    path: entry.http.path,
    route: entry.http.route,
    remote: entry.http.remote || "-",
    status: entry.http.status,
    bytes: entry.http.bytes,
    elapsed: formatDurationMs(entry.http.durationMs),
  };
}

export type RuntimeLogViewFilters = {
  source: api.AdminLogSource | "";
  level: api.AdminLogLevel | "";
  method: api.AdminLogMethod | "";
  status?: string;
  query: string;
};

function matchesStatusFilter(status: number | undefined, filter: string) {
  if (!filter) return true;
  if (status === undefined) return false;
  if (/^[2-5]xx$/i.test(filter)) {
    return Math.floor(status / 100) === Number(filter[0]);
  }
  return status === Number(filter);
}

export function filterRuntimeLogEntries(
  entries: api.AdminLogEntry[],
  filters: RuntimeLogViewFilters
) {
  const query = filters.query.trim().toLowerCase();
  const statusFilter = filters.status?.trim() ?? "";
  return entries.filter((entry) => {
    if (filters.source && entry.source !== filters.source) return false;
    if (filters.level && entry.level !== filters.level) return false;
    if (filters.method && entry.http?.method !== filters.method) return false;
    if (statusFilter && !matchesStatusFilter(entry.http?.status, statusFilter)) return false;
    if (!query) return true;

    const searchableText = [
      entry.timestamp,
      entry.source,
      entry.level,
      entry.http?.method,
      entry.http?.status,
      entry.http?.path,
      entry.http?.route,
      entry.http?.remote,
      entry.http?.bytes,
      entry.requestId,
      entry.taskId,
      entry.component,
      entry.driveId,
      entry.videoId,
      entry.fileId,
      entry.stage,
      entry.error,
      entry.stack,
      entry.message,
      entry.attrs ? JSON.stringify(entry.attrs) : undefined,
    ]
      .filter((value) => value !== undefined)
      .join(" ")
      .toLowerCase();
    return searchableText.includes(query);
  });
}

function LogToggle({
  checked,
  icon,
  label,
  onChange,
}: {
  checked: boolean;
  icon: ReactNode;
  label: string;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      className={`admin-log-toggle ${checked ? "is-on" : ""}`}
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      {icon}
      <span>{label}</span>
      <span className="admin-log-toggle__track" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

export function LogsPage() {
  const { show } = useToast();
  const routeActive = useAdminRouteActive();
  const [source, setSource] = useState<api.AdminLogSource | "">("");
  const [level, setLevel] = useState<api.AdminLogLevel | "">("");
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState<api.AdminLogMethod | "">("");
  const [search, setSearch] = useState("");
  const [downloading, setDownloading] = useState(false);
  const downloadControllerRef = useRef<AbortController | null>(null);
  const deferredSearch = useDeferredValue(search.trim());
  const [serverSearch, setServerSearch] = useState(deferredSearch);
  useEffect(() => {
    const timer = window.setTimeout(() => setServerSearch(deferredSearch), 250);
    return () => window.clearTimeout(timer);
  }, [deferredSearch]);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [showRawLogs, setShowRawLogs] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(initialAutoRefreshPreference);
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenActive = fullscreen && routeActive;
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState("");
  const [copyFeedback, setCopyFeedback] = useState<{ id: number; state: "copied" | "failed" } | null>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement>(null);
  const inlineLogViewerSlotRef = useRef<HTMLDivElement>(null);
  const [logViewerHost] = useState<HTMLDivElement | null>(() => {
    if (typeof document === "undefined") return null;
    const host = document.createElement("div");
    host.className = "admin-log-viewer-host";
    return host;
  });
  const filters = useMemo<api.AdminLogFilters>(() => ({
    source: source || undefined,
    level: level || undefined,
    status: status || undefined,
    method: method || undefined,
    query: serverSearch,
  }), [source, level, status, method, serverSearch]);
  const {
    snapshot,
    meta,
    loading,
    refreshing,
    error,
    reload,
    resetAfterClear,
    loadingOlder,
    viewingHistory,
    loadOlder,
  } = useRuntimeLogs({ autoRefresh: autoRefresh && routeActive, filters });
  const searchPending = search.trim() !== deferredSearch || deferredSearch !== serverSearch;
  const logsBusy = loading || refreshing || loadingOlder || searchPending;
  useEffect(() => () => {
    downloadControllerRef.current?.abort();
    if (copyFeedbackTimerRef.current !== null) {
      window.clearTimeout(copyFeedbackTimerRef.current);
    }
  }, []);
  useAdminRouteRevalidation(() => {
    void reload();
  });
  const bufferedEntries = snapshot?.entries ?? EMPTY_LOG_ENTRIES;
  const matchingEntries = useMemo(
    () =>
      filterRuntimeLogEntries(bufferedEntries, {
        source,
        level,
        status,
        method,
        query: deferredSearch,
      }),
    [bufferedEntries, deferredSearch, level, method, source, status]
  );
  const filterViewKey = `${source}\u0000${level}\u0000${status}\u0000${method}\u0000${deferredSearch}\u0000${viewingHistory ? snapshot?.entries[0]?.id : "latest"}`;

  useLayoutEffect(() => {
    if (!fullscreenActive) return;
    const html = document.documentElement;
    const body = document.body;
    const shell = document.querySelector<HTMLElement>(".admin-shell");
    const shellWasInert = shell?.inert ?? false;
    html.classList.add("admin-logs-fullscreen-active");
    body.classList.add("admin-logs-fullscreen-active");
    if (shell) shell.inert = true;
    return () => {
      html.classList.remove("admin-logs-fullscreen-active");
      body.classList.remove("admin-logs-fullscreen-active");
      if (shell) shell.inert = shellWasInert;
    };
  }, [fullscreenActive]);

  useLayoutEffect(() => {
    if (!logViewerHost) return;
    const target = fullscreenActive ? document.body : inlineLogViewerSlotRef.current;
    if (target && logViewerHost.parentNode !== target) {
      target.appendChild(logViewerHost);
    }
  }, [fullscreenActive, logViewerHost]);

  useEffect(
    () => () => {
      logViewerHost?.remove();
    },
    [logViewerHost]
  );

  const {
    viewportRef,
    visibleEntries: entries,
    hiddenEntryCount,
    canLoadMore,
    followTail,
    handleViewportScroll,
    enableFollowTail,
    prepareViewportTransition,
  } = useLogScroller({
    entries: matchingEntries,
    loading,
    viewKey: filterViewKey,
    showRawLogs,
    fullscreen: fullscreenActive,
  });
  useNativeBackHandler(fullscreenActive, () => {
    prepareViewportTransition();
    setFullscreen(false);
  }, "fullscreen");

  useEffect(() => {
    try {
      window.localStorage.setItem(AUTO_REFRESH_STORAGE_KEY, String(autoRefresh));
    } catch {
      // Storage availability does not affect the active page session.
    }
  }, [autoRefresh]);

  useEffect(() => {
    if (!fullscreenActive) return;
    const focusFrame = window.requestAnimationFrame(() => {
      fullscreenButtonRef.current?.focus();
    });
    const handleEscape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !document.querySelector(".admin-modal-backdrop")
      ) {
        prepareViewportTransition();
        setFullscreen(false);
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [fullscreenActive, prepareViewportTransition]);

  function toggleFullscreen() {
    prepareViewportTransition();
    setFullscreen((value) => !value);
  }

  async function copyLogLine(entry: api.AdminLogEntry) {
    const copied = await copyTextToClipboard(formatRawLine(entry));
    setCopyFeedback({ id: entry.id, state: copied ? "copied" : "failed" });
    if (copyFeedbackTimerRef.current !== null) {
      window.clearTimeout(copyFeedbackTimerRef.current);
    }
    copyFeedbackTimerRef.current = window.setTimeout(() => {
      copyFeedbackTimerRef.current = null;
      setCopyFeedback(null);
    }, copied ? 1800 : 2400);
  }

  async function downloadMatchingLogs() {
    if (downloading) return;
    const controller = new AbortController();
    downloadControllerRef.current = controller;
    setDownloading(true);
    try {
      const blob = await api.downloadLogs(filters, controller.signal);
      const blobURL = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobURL;
      link.download = `runtime-logs-${new Date().toISOString().replace(/[:.]/g, "-")}.log`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobURL), 1000);
    } catch (downloadError) {
      if (!controller.signal.aborted) show(downloadError instanceof Error ? downloadError.message : "日志导出失败", "error");
    } finally {
      downloadControllerRef.current = null;
      if (!controller.signal.aborted) setDownloading(false);
    }
  }

  async function clearRuntimeLogs() {
    if (clearing) return;
    setClearing(true);
    setClearError("");
    try {
      await api.clearLogs();
      resetAfterClear();
      setClearConfirmOpen(false);
    } catch (error) {
      setClearError(error instanceof Error ? error.message : "日志清空失败");
    } finally {
      setClearing(false);
    }
  }

  const activeStructuredFilterCount =
    Number(Boolean(source)) +
    Number(Boolean(level)) +
    Number(Boolean(status)) +
    Number(Boolean(method));
  const hasFilters = Boolean(source || level || status || method || deferredSearch);
  const rawVisibleText = useMemo(
    () => entries.map(formatRawLine).join("\n"),
    [entries]
  );

  const logViewer = (
    <section
      className={`admin-card admin-log-card ${fullscreenActive ? "is-fullscreen" : ""}`}
      role={fullscreenActive ? "dialog" : undefined}
      aria-modal={fullscreenActive ? true : undefined}
      aria-label="运行日志"
    >
        {error && (
          <div className="admin-log-error" role="alert">
            <strong>日志刷新失败</strong>
            <span>{error}</span>
          </div>
        )}
        {meta?.writeHealth?.lastError && (
          <div className="admin-log-error" role="alert">
            <strong>日志持久化写入异常</strong>
            <span>
              {meta.writeHealth.droppedWrites > 0
                ? `${meta.writeHealth.lastError}（已丢弃 ${meta.writeHealth.droppedWrites} 条）`
                : meta.writeHealth.lastError}
            </span>
          </div>
        )}

        <div className="admin-log-controls">
          {!fullscreenActive && (
            <>
              <label className="admin-log-search">
                <span className="sr-only">搜索日志</span>
                <input
                  type="search"
                  value={search}
                  maxLength={200}
                  placeholder="搜索日志内容"
                  onChange={(event) => setSearch(event.target.value)}
                />
                {search ? (
                  <button
                    type="button"
                    className="admin-log-search__icon"
                    aria-label="清除搜索"
                    onClick={() => setSearch("")}
                  >
                    <X size={16} />
                  </button>
                ) : (
                  <Search
                    size={16}
                    className="admin-log-search__indicator"
                    aria-hidden="true"
                  />
                )}
              </label>

              <button
                type="button"
                className="admin-btn admin-log-filter-toggle"
                aria-expanded={filtersExpanded}
                aria-controls="admin-log-structured-filters"
                onClick={() => setFiltersExpanded((value) => !value)}
              >
                <SlidersHorizontal size={16} />
                筛选
                {activeStructuredFilterCount > 0 && (
                  <span className="admin-log-filter-count">
                    {activeStructuredFilterCount}
                  </span>
                )}
                {filtersExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
            </>
          )}

          {!fullscreenActive && (
            <div
              id="admin-log-structured-filters"
              className={`admin-log-filter-panel${filtersExpanded ? " is-expanded" : ""}`}
            >
              <div className="admin-log-filter-panel__top">
                <div className="admin-log-filter-group">
                  <span className="admin-log-filter-label">来源</span>
                  <div className="admin-log-filter-chips">
                    {sourceOptions.map((option) => (
                      <button
                        key={option.value || "all"}
                        type="button"
                        className={`admin-log-filter-chip ${source === option.value ? "is-active" : ""}`}
                        aria-pressed={source === option.value}
                        onClick={() => setSource(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  className="admin-log-clear-filters"
                  disabled={activeStructuredFilterCount === 0}
                  onClick={() => {
                    setSource("");
                    setLevel("");
                    setStatus("");
                    setMethod("");
                  }}
                >
                  清除筛选
                </button>
              </div>

              <div className="admin-log-filter-group">
                <span className="admin-log-filter-label">级别</span>
                <div className="admin-log-filter-chips">
                  {levelOptions.map((option) => (
                    <button
                      key={option.value || "all"}
                      type="button"
                      className={`admin-log-filter-chip ${level === option.value ? "is-active" : ""}`}
                      aria-pressed={level === option.value}
                      onClick={() => setLevel(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="admin-log-filter-group">
                <span className="admin-log-filter-label">状态码</span>
                <div className="admin-log-filter-chips">
                  {statusOptions.map((option) => (
                    <button
                      key={option.value || "all"}
                      type="button"
                      className={`admin-log-filter-chip ${status === option.value ? "is-active" : ""}`}
                      aria-pressed={status === option.value}
                      onClick={() => setStatus(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="admin-log-filter-group">
                <span className="admin-log-filter-label">请求方法</span>
                <div className="admin-log-filter-chips">
                  {methodOptions.map((option) => (
                    <button
                      key={option.value || "all"}
                      type="button"
                      className={`admin-log-filter-chip ${method === option.value ? "is-active" : ""}`}
                      aria-pressed={method === option.value}
                      onClick={() => setMethod(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

            </div>
          )}

          <div className="admin-log-control-row">
            <div className="admin-log-toggles">
              <LogToggle
                checked={showRawLogs}
                icon={<Code2 size={16} />}
                label="显示原始日志"
                onChange={setShowRawLogs}
              />
              <LogToggle
                checked={autoRefresh && !viewingHistory}
                icon={<Timer size={16} />}
                label="自动刷新"
                onChange={(value) => {
                  setAutoRefresh(value);
                  if (value && viewingHistory) void reload();
                }}
              />
            </div>

            <div className="admin-log-actions">
              <button
                type="button"
                className="admin-btn"
                disabled={loading || refreshing || clearing}
                onClick={() => void reload()}
              >
                <RefreshCw size={16} className={refreshing ? "admin-spin" : ""} />
                刷新日志
              </button>
              <button
                type="button"
                className="admin-btn"
                disabled={loading || downloading || clearing || searchPending}
                onClick={() => void downloadMatchingLogs()}
              >
                <Download size={16} />
                {downloading ? "导出中" : "下载日志"}
              </button>
              <button
                type="button"
                className="admin-btn is-danger"
                disabled={clearing || (meta ? meta.totalCount === 0 : bufferedEntries.length === 0)}
                onClick={() => {
                  setClearError("");
                  setClearConfirmOpen(true);
                }}
              >
                <Trash2 size={16} />
                {clearing ? "清空中…" : "清空日志"}
              </button>
              <button
                ref={fullscreenButtonRef}
                type="button"
                className="admin-btn admin-log-fullscreen-toggle"
                aria-pressed={fullscreenActive}
                onClick={toggleFullscreen}
              >
                {fullscreenActive ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                {fullscreenActive ? "退出全屏" : "全屏查看"}
              </button>
            </div>
          </div>
        </div>

        <div className="admin-log-panel">
          <div
            ref={viewportRef}
            className="admin-log-panel__viewport"
            role="log"
            aria-label="日志条目"
            aria-busy={logsBusy}
            onScroll={handleViewportScroll}
          >
            {snapshot?.hasMore && !canLoadMore && (
              <button type="button" className="admin-btn admin-log-history" disabled={loadingOlder || refreshing} onClick={() => void loadOlder()}>
                <ChevronUp size={14} />{loadingOlder ? "加载中" : "更早记录"}
              </button>
            )}
            {logsBusy && entries.length === 0 ? (
              <div className="admin-log-loading" role="status">
                正在加载日志
              </div>
            ) : entries.length === 0 ? (
              !error && (
                <div className="admin-log-empty">
                  {viewingHistory ? "没有更早的日志" : hasFilters
                    ? "没有符合当前筛选条件的日志"
                    : "当前还没有产生可显示的日志"}
                </div>
              )
            ) : (
              <>
                {canLoadMore && (
                  <div className="admin-log-load-more">
                    <span>向上滚动加载更多</span>
                    <div className="admin-log-load-more__stats">
                      <span>已载入 {entries.length} 行</span>
                      <span>已隐藏 {hiddenEntryCount} 行</span>
                    </div>
                  </div>
                )}
                {showRawLogs ? (
                  <pre className="admin-log-raw" spellCheck={false}>
                    {rawVisibleText}
                  </pre>
                ) : (
                  <div className="admin-log-list">
                    {entries.map((entry) => {
                      const parsedHTTP = structuredHTTPAccessLog(entry);
                      return (
                        <div
                          key={entry.id}
                          className={`admin-log-row is-${entry.level}`}
                          data-log-entry-id={entry.id}
                          onDoubleClick={() => void copyLogLine(entry)}
                        >
                          <time dateTime={entry.timestamp}>
                            {formatTimestamp(entry.timestamp)}
                          </time>
                          <div className="admin-log-row__main">
                            <span className={`admin-log-badge is-${entry.level}`}>
                              {levelLabels[entry.level]}
                            </span>
                            <span className="admin-log-source">
                              {sourceLabels[entry.source]}
                            </span>
                            {parsedHTTP ? (
                              <>
                                {parsedHTTP.requestId && (
                                  <Tooltip label={`请求 ID：${parsedHTTP.requestId}`}>
                                    <span className="admin-log-pill is-request">
                                      <span className="admin-log-pill__value">{parsedHTTP.requestId}</span>
                                    </span>
                                  </Tooltip>
                                )}
                                <span
                                  className={`admin-log-badge is-status-${Math.floor(parsedHTTP.status / 100)}`}
                                >
                                  {parsedHTTP.status}
                                </span>
                                <span className="admin-log-pill">
                                  {parsedHTTP.elapsed}
                                </span>
                                <span className="admin-log-pill">
                                  {parsedHTTP.remote}
                                </span>
                                <span className="admin-log-badge is-method">
                                  {parsedHTTP.method}
                                </span>
                                <Tooltip label={parsedHTTP.path} overflowOnly>
                                  <span className="admin-log-path">
                                    {parsedHTTP.path}
                                  </span>
                                </Tooltip>
                                <span className="admin-log-message is-muted">
                                  {formatByteCount(parsedHTTP.bytes)}
                                </span>
                              </>
                            ) : (
                              <>
                                {contextKeys.some((key) => entry[key]) && (
                                  <span className="admin-log-context">{contextKeys.filter((key) => entry[key]).map((key) => `${key}=${entry[key]}`).join(" ")}</span>
                                )}
                                <span className="admin-log-message">{entry.message}{entry.error && `: ${entry.error}`}</span>
                                {entry.attrs && Object.keys(entry.attrs).length > 0 && (
                                  <span className="admin-log-context">{formatAttrs(entry.attrs)}</span>
                                )}
                                {entry.stack && <details className="admin-log-stack"><summary>错误堆栈</summary><pre>{entry.stack}</pre></details>}
                              </>
                            )}
                          </div>
                          <Tooltip
                            label={
                              copyFeedback?.id === entry.id
                                ? copyFeedback.state === "copied"
                                  ? "已复制"
                                  : "复制失败"
                                : "复制日志"
                            }
                          >
                            <button
                              type="button"
                              className="admin-log-row__copy"
                              aria-label="复制这条日志"
                              onClick={(event) => {
                                event.stopPropagation();
                                void copyLogLine(entry);
                              }}
                              onDoubleClick={(event) => event.stopPropagation()}
                            >
                              {copyFeedback?.id === entry.id ? (
                                copyFeedback.state === "copied" ? (
                                  <Check size={13} aria-hidden="true" />
                                ) : (
                                  <X size={13} aria-hidden="true" />
                                )
                              ) : (
                                <Copy size={13} aria-hidden="true" />
                              )}
                            </button>
                          </Tooltip>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {(viewingHistory || (!followTail && entries.length > 0)) && (
            <button
              type="button"
              className="admin-log-jump-latest"
              onClick={() => { if (viewingHistory) void reload(); else enableFollowTail(); }}
            >
              <ChevronDown size={15} />
              回到最新日志
            </button>
          )}
        </div>

        <span className="sr-only" role="status" aria-live="polite">
          {copyFeedback?.state === "copied"
            ? "日志已复制"
            : copyFeedback?.state === "failed"
              ? "复制失败"
              : ""}
        </span>
    </section>
  );

  return (
    <>
      <div className="admin-page admin-logs-page">
        <div
          ref={inlineLogViewerSlotRef}
          className="admin-log-viewer-slot"
        />
        {logViewerHost ? createPortal(logViewer, logViewerHost) : logViewer}
      </div>

      <ConfirmModal
        open={clearConfirmOpen}
        title="清空日志"
        message="确定要清空后台文件日志吗？"
        confirmText="确认"
        danger
        hideIcon
        modalClassName="admin-modal--logs-clear"
        loading={clearing}
        error={clearError}
        onCancel={() => {
          setClearConfirmOpen(false);
          setClearError("");
        }}
        onConfirm={() => void clearRuntimeLogs()}
      />
    </>
  );
}
