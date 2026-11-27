import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "./api";

export const LOG_REFRESH_INTERVAL_MS = 3000;
export const LOG_FETCH_BATCH_LIMIT = 1000;
export const LOG_BUFFER_LIMIT = 10000;

const LOG_MAX_RETRY_DELAY_MS = 30000;
const LOG_SSE_FLUSH_MS = 80;
const EMPTY_FILTERS: api.AdminLogFilters = {};

type ActiveLogRequest = {
  controller: AbortController;
  version: number;
};

type LoadTailOptions = {
  interrupt: boolean;
  showProgress: boolean;
};

function isAbortError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "AbortError"
  );
}

function boundedEntries(entries: api.AdminLogEntry[], limit = LOG_BUFFER_LIMIT) {
  return entries.length > limit ? entries.slice(-limit) : entries;
}

export function mergeRuntimeLogEntries(
  current: api.AdminLogEntry[],
  incoming: api.AdminLogEntry[],
  limit = LOG_BUFFER_LIMIT
) {
  if (incoming.length === 0) {
    return current.length > limit ? current.slice(-limit) : current;
  }

  const knownIDs = new Set(current.map((entry) => entry.id));
  const merged = [...current];
  for (const entry of incoming) {
    if (knownIDs.has(entry.id)) continue;
    knownIDs.add(entry.id);
    merged.push(entry);
  }
  if (merged.length === current.length && current.length <= limit) return current;
  return merged.length > limit ? merged.slice(-limit) : merged;
}

export function logRefreshRetryDelay(failureCount: number) {
  const exponent = Math.max(0, Math.min(failureCount - 1, 10));
  return Math.min(
    LOG_REFRESH_INTERVAL_MS * 2 ** exponent,
    LOG_MAX_RETRY_DELAY_MS
  );
}

function lastEntryID(entries: api.AdminLogEntry[]) {
  return entries.length > 0 ? entries[entries.length - 1].id : undefined;
}

function snapshotWithBoundedEntries(snapshot: api.AdminLogSnapshot): api.AdminLogSnapshot {
  const entries = boundedEntries(snapshot.entries);
  return {
    ...snapshot,
    entries,
    nextBefore: entries[0]?.id ?? snapshot.nextBefore,
    nextAfter: lastEntryID(entries) ?? snapshot.nextAfter,
  };
}

export function mergeRuntimeLogSnapshot(
  current: api.AdminLogSnapshot | null,
  incoming: api.AdminLogEntry[]
): api.AdminLogSnapshot {
  if (!current) {
    const entries = boundedEntries(incoming);
    return {
      entries,
      hasMore: false,
      nextBefore: entries[0]?.id,
      nextAfter: lastEntryID(entries),
    };
  }

  const entries = mergeRuntimeLogEntries(current.entries, incoming);
  const droppedHead = entries.length === LOG_BUFFER_LIMIT && entries[0]?.id !== current.entries[0]?.id;
  const hasMore = Boolean(current.hasMore || droppedHead);
  const nextBefore = entries[0]?.id ?? current.nextBefore;
  const nextAfter = lastEntryID(entries) ?? current.nextAfter;
  if (
    entries === current.entries &&
    current.hasMore === hasMore &&
    current.nextBefore === nextBefore &&
    current.nextAfter === nextAfter
  ) {
    return current;
  }

  return {
    entries,
    hasMore,
    nextBefore,
    nextAfter,
  };
}

export function useRuntimeLogs({
  autoRefresh,
  filters = EMPTY_FILTERS,
}: {
  autoRefresh: boolean;
  filters?: api.AdminLogFilters;
}) {
  const [requestedFilters, setRequestedFilters] = useState(filters);
  const [snapshot, setSnapshot] = useState<api.AdminLogSnapshot | null>(null);
  const [meta, setMeta] = useState<api.AdminLogMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [viewingHistory, setViewingHistory] = useState(false);
  const [streamReady, setStreamReady] = useState(false);

  const viewingHistoryRef = useRef(false);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const lastIDRef = useRef<number | undefined>(undefined);

  const activeRequestRef = useRef<ActiveLogRequest | null>(null);
  const requestVersionRef = useRef(0);

  const invalidateActiveRequest = useCallback(() => {
    requestVersionRef.current += 1;
    activeRequestRef.current?.controller.abort();
    activeRequestRef.current = null;
  }, []);

  const beginRequest = useCallback((interrupt: boolean) => {
    if (activeRequestRef.current) {
      if (!interrupt) return null;
      activeRequestRef.current.controller.abort();
    }

    const request: ActiveLogRequest = {
      controller: new AbortController(),
      version: requestVersionRef.current + 1,
    };
    requestVersionRef.current = request.version;
    activeRequestRef.current = request;
    return request;
  }, []);

  const requestIsCurrent = useCallback(
    (request: ActiveLogRequest) => requestVersionRef.current === request.version,
    []
  );

  const finishRequest = useCallback((request: ActiveLogRequest) => {
    if (activeRequestRef.current === request) activeRequestRef.current = null;
  }, []);

  const loadMeta = useCallback(async (signal?: AbortSignal) => {
    try {
      const nextMeta = await api.getLogsMeta(signal);
      if (!signal?.aborted) setMeta(nextMeta);
      return nextMeta;
    } catch {
      return null;
    }
  }, []);

  const loadTail = useCallback(
    async ({ interrupt, showProgress }: LoadTailOptions) => {
      const request = beginRequest(interrupt);
      if (!request) return;

      const hasSnapshot = snapshotRef.current !== null;
      setLoading(!hasSnapshot);
      setRefreshing(showProgress && hasSnapshot);
      setLoadingOlder(false);
      if (showProgress) setError("");

      try {
        const [next, nextMeta] = await Promise.all([
          api.listLogs(
            {
              ...filters,
              limit: LOG_FETCH_BATCH_LIMIT,
            },
            request.controller.signal
          ),
          api.getLogsMeta(request.controller.signal).catch(() => null),
        ]);
        if (!requestIsCurrent(request)) return;

        const bounded = snapshotWithBoundedEntries(next);
        lastIDRef.current = bounded.nextAfter ?? lastEntryID(bounded.entries);
        viewingHistoryRef.current = false;
        setViewingHistory(false);
        setSnapshot(bounded);
        if (nextMeta) setMeta(nextMeta);
        setStreamReady(true);
        setError("");
      } catch (loadError) {
        if (!requestIsCurrent(request) || isAbortError(loadError)) return;
        setError(loadError instanceof Error ? loadError.message : "日志加载失败");
      } finally {
        if (requestIsCurrent(request)) {
          setLoading(false);
          setRefreshing(false);
          setLoadingOlder(false);
        }
        finishRequest(request);
      }
    },
    [beginRequest, finishRequest, requestIsCurrent, filters]
  );

  const loadOlder = useCallback(async () => {
    const current = snapshotRef.current;
    const before = current?.nextBefore ?? current?.entries[0]?.id;
    if (!current?.hasMore || !before) return;
    const request = beginRequest(true);
    if (!request) return;
    viewingHistoryRef.current = true;
    setViewingHistory(true);
    setLoadingOlder(true);
    setError("");
    try {
      const older = await api.listLogs(
        { ...filters, before, limit: LOG_FETCH_BATCH_LIMIT },
        request.controller.signal
      );
      if (!requestIsCurrent(request)) return;
      setSnapshot(snapshotWithBoundedEntries(older));
    } catch (loadError) {
      if (requestIsCurrent(request) && !isAbortError(loadError)) {
        setError(loadError instanceof Error ? loadError.message : "历史日志加载失败");
      }
    } finally {
      if (requestIsCurrent(request)) setLoadingOlder(false);
      finishRequest(request);
    }
  }, [beginRequest, finishRequest, requestIsCurrent, filters]);

  useEffect(() => {
    invalidateActiveRequest();
    lastIDRef.current = undefined;
    viewingHistoryRef.current = false;
    setViewingHistory(false);
    setStreamReady(false);
    snapshotRef.current = null;
    setSnapshot(null);
    setRequestedFilters(filters);
    void loadTail({ interrupt: true, showProgress: true });
    return invalidateActiveRequest;
  }, [filters, invalidateActiveRequest, loadTail]);

  // Subscribe to SSE live log stream when autoRefresh is active and viewing latest tail.
  useEffect(() => {
    if (!autoRefresh || viewingHistory || !streamReady) return;
    if (typeof EventSource === "undefined") return;

    let cancelled = false;
    let failures = 0;
    let source: EventSource | null = null;
    let reconnectTimer: number | undefined;
    let flushTimer: number | undefined;
    let pending: api.AdminLogEntry[] = [];

    const clearTimers = () => {
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (flushTimer !== undefined) window.clearTimeout(flushTimer);
      reconnectTimer = undefined;
      flushTimer = undefined;
      pending = [];
    };

    const flushPending = () => {
      flushTimer = undefined;
      if (cancelled || pending.length === 0) return;
      const batch = pending;
      pending = [];
      // Advance the resume point only once records reach state, so a stream torn
      // down mid-batch replays unflushed records on reconnect instead of skipping them.
      for (const rec of batch) {
        lastIDRef.current = Math.max(lastIDRef.current ?? 0, rec.id);
      }
      setSnapshot((current) => mergeRuntimeLogSnapshot(current, batch));
      setMeta((current) =>
        current
          ? {
              ...current,
              totalCount: current.totalCount + batch.length,
            }
          : current
      );
    };

    const closeSource = () => {
      if (source) {
        source.close();
        source = null;
      }
    };

    const connect = () => {
      closeSource();
      clearTimers();
      if (cancelled || document.hidden || viewingHistoryRef.current) return;

      const streamURL = api.logStreamURL({
        ...filters,
        after: lastIDRef.current,
      });
      const es = new EventSource(streamURL, { withCredentials: true });
      source = es;

      es.onopen = () => {
        if (cancelled) return;
        failures = 0;
        setError("");
      };

      es.addEventListener("log", (event) => {
        if (cancelled || viewingHistoryRef.current) return;
        try {
          const rec = JSON.parse((event as MessageEvent<string>).data) as api.AdminLogEntry;
          if (typeof rec.id !== "number") return;
          pending.push(rec);
          if (flushTimer === undefined) {
            flushTimer = window.setTimeout(flushPending, LOG_SSE_FLUSH_MS);
          }
        } catch {
          // Ignore malformed frame.
        }
      });

      es.onerror = () => {
        if (cancelled) return;
        closeSource();
        failures += 1;
        // Probe meta to surface session expiry (401 -> auth redirect) cleanly.
        void api.getLogsMeta().then(
          (nextMeta) => {
            if (!cancelled) setMeta(nextMeta);
          },
          (metaErr) => {
            if (cancelled || metaErr instanceof api.UnauthorizedError) return;
            setError(metaErr instanceof Error ? metaErr.message : "实时日志流连接中断，正在重连");
          }
        );
        if (!document.hidden) {
          reconnectTimer = window.setTimeout(connect, logRefreshRetryDelay(failures));
        }
      };
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        closeSource();
        clearTimers();
      } else {
        failures = 0;
        void loadMeta();
        connect();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (!document.hidden) connect();

    return () => {
      cancelled = true;
      closeSource();
      clearTimers();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [autoRefresh, viewingHistory, streamReady, filters, loadMeta]);

  const reload = useCallback(
    () => loadTail({ interrupt: true, showProgress: true }),
    [loadTail]
  );

  const resetAfterClear = useCallback(() => {
    invalidateActiveRequest();
    lastIDRef.current = undefined;
    setStreamReady(false);
    setSnapshot({ entries: [], hasMore: false });
    setMeta((current) =>
      current
        ? {
            ...current,
            totalCount: 0,
            storageBytes: 0,
            components: [],
          }
        : current
    );
    setError("");
    void loadTail({ interrupt: true, showProgress: false });
  }, [invalidateActiveRequest, loadTail]);

  // New filters are pending even before the request effect clears the old data.
  const filtersChanged = requestedFilters !== filters;
  return {
    snapshot: filtersChanged ? null : snapshot,
    meta,
    loading: filtersChanged || loading,
    refreshing: !filtersChanged && refreshing,
    error: filtersChanged ? "" : error,
    reload,
    resetAfterClear,
    loadingOlder: !filtersChanged && loadingOlder,
    viewingHistory: !filtersChanged && viewingHistory,
    loadOlder,
  };
}
