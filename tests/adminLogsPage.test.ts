import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AdminLogEntry,
  clearLogs,
  downloadLogs,
  getLogsMeta,
  listLogs,
  logQueryParams,
  logStreamURL,
} from "../src/admin/api.ts";
import {
  filterRuntimeLogEntries,
  formatDurationMs,
  structuredHTTPAccessLog,
} from "../src/admin/LogsPage.tsx";
import {
  LOG_INITIAL_VISIBLE_COUNT,
  LOG_LOAD_MORE_COUNT,
  LOG_LOAD_MORE_THRESHOLD_PX,
  nextVisibleLogCount,
  selectVisibleLogEntries,
} from "../src/admin/useLogScroller.ts";
import {
  LOG_BUFFER_LIMIT,
  LOG_FETCH_BATCH_LIMIT,
  LOG_REFRESH_INTERVAL_MS,
  logRefreshRetryDelay,
  mergeRuntimeLogEntries,
  mergeRuntimeLogSnapshot,
} from "../src/admin/useRuntimeLogs.ts";

const appSource = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const layoutSource = readFileSync(
  new URL("../src/admin/AdminLayout.tsx", import.meta.url),
  "utf8"
);
const logsPageSource = readFileSync(
  new URL("../src/admin/LogsPage.tsx", import.meta.url),
  "utf8"
);
const runtimeLogsSource = readFileSync(
  new URL("../src/admin/useRuntimeLogs.ts", import.meta.url),
  "utf8"
);
const logScrollerSource = readFileSync(
  new URL("../src/admin/useLogScroller.ts", import.meta.url),
  "utf8"
);
const adminCss = readFileSync(
  new URL("../src/styles/admin.css", import.meta.url),
  "utf8"
);

test("admin log viewer is reachable from the authenticated admin layout", () => {
  assert.match(appSource, /path="logs"[\s\S]*?<LogsPage \/>/);
  assert.match(layoutSource, /\{ to: "\/admin\/logs", Icon: ScrollText \}/);
  assert.match(
    logsPageSource,
    /useRuntimeLogs\(\{ autoRefresh: autoRefresh && routeActive, filters \}\)/
  );
  assert.match(runtimeLogsSource, /new EventSource\(streamURL, \{ withCredentials: true \}\)/);
  assert.match(runtimeLogsSource, /document\.addEventListener\("visibilitychange"/);
  assert.doesNotMatch(runtimeLogsSource, /setInterval\(/);
  assert.match(runtimeLogsSource, /LOG_FETCH_BATCH_LIMIT = 1000/);
  assert.match(runtimeLogsSource, /LOG_BUFFER_LIMIT = 10000/);
  assert.match(runtimeLogsSource, /\.\.\.filters,\s*limit: LOG_FETCH_BATCH_LIMIT/);
  assert.match(logsPageSource, /useDeferredValue\(search\.trim\(\)\)/);
  assert.match(
    logsPageSource,
    /filterRuntimeLogEntries\(bufferedEntries[\s\S]*?useLogScroller\(\{[\s\S]*?entries: matchingEntries/
  );
  assert.match(
    logsPageSource,
    /向上滚动加载更多[\s\S]*?已载入 \{entries\.length\} 行[\s\S]*?已隐藏 \{hiddenEntryCount\} 行/
  );
  assert.match(logScrollerSource, /LOG_INITIAL_VISIBLE_COUNT = 100/);
  assert.match(logScrollerSource, /LOG_LOAD_MORE_COUNT = 200/);
  assert.match(logScrollerSource, /LOG_LOAD_MORE_THRESHOLD_PX = 72/);
  assert.match(logsPageSource, /debug: "DEBUG"/);
  assert.match(logsPageSource, /info: "INFO"/);
  assert.match(logsPageSource, /warn: "WARN"/);
  assert.match(logsPageSource, /error: "ERROR"/);
  assert.match(logsPageSource, /\{ value: "app", label: "应用" \}/);
  assert.match(logsPageSource, /\{ value: "http", label: "访问" \}/);
  assert.match(logsPageSource, /状态码/);
  assert.doesNotMatch(logsPageSource, /组件|setComponent/);
  assert.match(logsPageSource, /刷新日志[\s\S]*?下载日志[\s\S]*?清空日志[\s\S]*?全屏查看/);
  assert.match(logsPageSource, /api\.clearLogs\(\)/);
  assert.match(logsPageSource, /meta\?\.writeHealth\?\.lastError/);
  assert.match(logsPageSource, /createPortal\(logViewer, logViewerHost\)/);
  assert.match(logsPageSource, /copyTextToClipboard\(formatRawLine\(entry\)\)/);
  assert.match(logsPageSource, /className="admin-log-row__copy"/);
  assert.match(logsPageSource, /error=\{clearError\}/);
  assert.doesNotMatch(logsPageSource, /show\("日志已(?:导出|清空|复制)"/);
  assert.doesNotMatch(logsPageSource, /followPointer/);
  assert.match(adminCss, /\.admin-log-row\.is-warn\s*\{/);
  assert.match(adminCss, /\.admin-log-badge\.is-warn,/);
  assert.match(adminCss, /\.admin-log-badge\.is-debug\s*\{/);
});

test("log initial queries fetch one batch and distinguish missing results from refreshing", () => {
  assert.ok(LOG_FETCH_BATCH_LIMIT < LOG_BUFFER_LIMIT);
  assert.match(
    runtimeLogsSource,
    /const loadTail = useCallback\([\s\S]*?api\.listLogs\(\s*\{\s*\.\.\.filters,\s*limit: LOG_FETCH_BATCH_LIMIT/
  );
  assert.match(runtimeLogsSource, /api\.getLogsMeta\(request\.controller\.signal\)/);
  assert.match(runtimeLogsSource, /\{ \.\.\.filters, before, limit: LOG_FETCH_BATCH_LIMIT \}/);
  assert.match(
    runtimeLogsSource,
    /const hasSnapshot = snapshotRef\.current !== null;\s*setLoading\(!hasSnapshot\);\s*setRefreshing\(showProgress && hasSnapshot\)/
  );
  assert.match(runtimeLogsSource, /const filtersChanged = requestedFilters !== filters/);
});

test("historical queries, metadata, stream URL, and exports use the new API contract", async () => {
  const params = logQueryParams({
    source: "app",
    level: ["warn", "error"],
    component: "scan",
    status: "5xx",
    query: "drive-1",
    before: 500,
    from: "2026-09-09T00:00:00Z",
    to: "2026-09-09T01:00:00Z",
  });
  assert.equal(params.get("source"), "app");
  assert.equal(params.get("level"), "warn,error");
  assert.equal(params.get("component"), "scan");
  assert.equal(params.get("status"), "5xx");
  assert.equal(params.get("before"), "500");
  assert.equal(params.get("from"), "2026-09-09T00:00:00Z");
  assert.equal(params.get("q"), "drive-1");

  const stream = logStreamURL({ source: "app", level: "error", after: 42, limit: 100, before: 10 });
  assert.equal(stream, "/admin/api/logs/stream?after=42&source=app&level=error");

  const originalFetch = globalThis.fetch;
  let requestedURL = "";
  globalThis.fetch = async (input) => {
    requestedURL = String(input);
    if (requestedURL.includes("/logs/meta")) {
      return Response.json({
        storageBytes: 1024,
        maxStorageBytes: 30 * 1024 * 1024,
        totalCount: 12,
        level: "info",
        retentionDays: 14,
        components: ["scan", "preview"],
        writeHealth: { failedWrites: 0, droppedWrites: 0 },
      });
    }
    return new Response("all retained matching log entries", { headers: { "Content-Type": "text/plain" } });
  };
  try {
    const meta = await getLogsMeta();
    assert.equal(meta.totalCount, 12);
    assert.deepEqual(meta.components, ["scan", "preview"]);

    const blob = await downloadLogs({ level: "error", query: "drive-1", before: 500, format: "jsonl" });
    const url = new URL(requestedURL, "http://localhost");
    assert.equal(url.pathname, "/admin/api/logs/export");
    assert.equal(url.searchParams.get("format"), "jsonl");
    assert.equal(url.searchParams.get("level"), "error");
    assert.equal(url.searchParams.get("q"), "drive-1");
    assert.equal(url.searchParams.has("before"), false);
    assert.equal(await blob.text(), "all retained matching log entries");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin log buffering merges live entries and tracks pagination bounds", () => {
  const entry = (id: number): AdminLogEntry => ({
    id,
    timestamp: "2026-08-02T00:00:00Z",
    source: "app",
    level: "info",
    message: `entry-${id}`,
  });

  assert.equal(LOG_REFRESH_INTERVAL_MS, 3000);
  assert.equal(LOG_FETCH_BATCH_LIMIT, 1000);
  assert.equal(LOG_BUFFER_LIMIT, 10000);
  assert.equal(LOG_INITIAL_VISIBLE_COUNT, 100);
  assert.equal(LOG_LOAD_MORE_COUNT, 200);
  assert.equal(LOG_LOAD_MORE_THRESHOLD_PX, 72);
  assert.equal(nextVisibleLogCount(100, 564), 300);
  assert.equal(nextVisibleLogCount(300, 564), 500);
  assert.equal(nextVisibleLogCount(500, 564), 564);
  assert.deepEqual(selectVisibleLogEntries([1, 2, 3, 4], 2), [3, 4]);
  assert.deepEqual(
    mergeRuntimeLogEntries([entry(1), entry(2)], [entry(2), entry(3)], 3).map((item) => item.id),
    [1, 2, 3]
  );
  assert.deepEqual(
    mergeRuntimeLogEntries([entry(1), entry(2)], [entry(3), entry(4)], 3).map((item) => item.id),
    [2, 3, 4]
  );

  const merged = mergeRuntimeLogSnapshot(
    { entries: [entry(1), entry(2)], hasMore: false, nextBefore: 1, nextAfter: 2 },
    [entry(2), entry(3)]
  );
  assert.deepEqual(merged.entries.map((item) => item.id), [1, 2, 3]);
  assert.equal(merged.nextBefore, 1);
  assert.equal(merged.nextAfter, 3);
});

test("admin log filters run locally across structured fields and attrs", () => {
  const entries: AdminLogEntry[] = [
    {
      id: 1,
      timestamp: "2026-08-02T00:00:00Z",
      source: "app",
      level: "debug",
      component: "scan",
      message: "worker ready",
      attrs: { scanned: 42 },
    },
    {
      id: 2,
      timestamp: "2026-08-02T00:00:01Z",
      source: "http",
      level: "warn",
      message: "",
      http: {
        method: "POST",
        status: 429,
        path: "/admin/api/videos",
        remote: "203.0.113.7",
        bytes: 64,
        durationMs: 12.5,
      },
    },
    {
      id: 3,
      timestamp: "2026-08-02T00:00:02Z",
      source: "http",
      level: "error",
      message: "",
      http: {
        method: "GET",
        status: 503,
        path: "/api/videos",
        bytes: 128,
        durationMs: 1500,
      },
      error: "upstream unavailable",
    },
  ];

  const filter = (overrides: Partial<Parameters<typeof filterRuntimeLogEntries>[1]>) =>
    filterRuntimeLogEntries(entries, {
      source: "",
      level: "",
      method: "",
      status: "",
      query: "",
      ...overrides,
    }).map((entry) => entry.id);

  assert.deepEqual(filter({ source: "app" }), [1]);
  assert.deepEqual(filter({ level: "debug" }), [1]);
  assert.deepEqual(filter({ method: "POST" }), [2]);
  assert.deepEqual(filter({ status: "4xx" }), [2]);
  assert.deepEqual(filter({ status: "5xx" }), [3]);
  assert.deepEqual(filter({ query: "203.0.113.7" }), [2]);
  assert.deepEqual(filter({ query: "UPSTREAM" }), [3]);
  assert.deepEqual(filter({ query: "42" }), [1, 2]);
  assert.deepEqual(filter({ source: "http", level: "warn", method: "POST" }), [2]);
});

test("admin log reconnect backs off up to thirty seconds", () => {
  assert.equal(logRefreshRetryDelay(1), 3000);
  assert.equal(logRefreshRetryDelay(2), 6000);
  assert.equal(logRefreshRetryDelay(3), 12000);
  assert.equal(logRefreshRetryDelay(4), 24000);
  assert.equal(logRefreshRetryDelay(5), 30000);
  assert.equal(logRefreshRetryDelay(20), 30000);
});

test("admin log API client sends bounded encoded filters and clears logs", async () => {
  const originalFetch = globalThis.fetch;
  let requestedURL = "";
  let requestedInit: RequestInit | undefined;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    requestedURL = String(input);
    requestedInit = init;
    return Response.json({ entries: [], hasMore: false });
  }) as typeof fetch;

  try {
    await listLogs({
      source: "app",
      level: "error",
      component: "scan",
      method: "POST",
      query: "任务 失败",
      limit: 250,
      before: 99,
    });
    assert.equal(
      requestedURL,
      "/admin/api/logs?limit=250&before=99&source=app&level=error&component=scan&method=POST&q=%E4%BB%BB%E5%8A%A1+%E5%A4%B1%E8%B4%A5"
    );
    assert.equal(requestedInit?.credentials, "include");

    await clearLogs();
    assert.equal(requestedURL, "/admin/api/logs");
    assert.equal(requestedInit?.method, "DELETE");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("HTTP access records are read directly from entry.http", () => {
  assert.equal(formatDurationMs(0.35), "350µs");
  assert.equal(formatDurationMs(12.34), "12.3ms");
  assert.equal(formatDurationMs(1500), "1.50s");

  assert.deepEqual(
    structuredHTTPAccessLog({
      id: 7,
      timestamp: "2026-08-02T00:00:00Z",
      source: "http",
      level: "warn",
      requestId: "request-7",
      message: "",
      http: {
        method: "PATCH",
        status: 429,
        path: "/admin/api/videos/7",
        route: "/admin/api/videos/{id}",
        remote: "10.0.0.2",
        bytes: 24,
        durationMs: 2.5,
      },
    }),
    {
      requestId: "request-7",
      method: "PATCH",
      path: "/admin/api/videos/7",
      route: "/admin/api/videos/{id}",
      remote: "10.0.0.2",
      status: 429,
      bytes: 24,
      elapsed: "2.50ms",
    }
  );
});
