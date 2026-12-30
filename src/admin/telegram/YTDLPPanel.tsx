import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Check, Link2, Loader2, Trash2 } from "lucide-react";
import * as api from "../api";
import { StatusCard } from "./StatusCard";
import { useAdminRouteActive } from "../AdminRouteCache";
import { Modal } from "../Modal";
import { useAdminResource } from "../useAdminResource";
import { useToast } from "@/components/ToastContext";

const UP_TO_DATE_FEEDBACK_MS = 2000;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function formatJSRuntime(runtime?: string, version?: string): string {
  const name = runtime?.trim() ?? "";
  if (!name) return "—";

  const firstLine = version?.trim().split(/\r?\n/, 1)[0]?.trim() ?? "";
  if (!firstLine) return name;

  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Runtimes like Deno/QuickJS echo their own name and target triple in `--version`.
  const normalized = firstLine
    .replace(new RegExp(`^${escapedName}(?:\\s+version)?(?:\\s+|$)`, "i"), "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();

  return normalized ? `${name} ${normalized}` : name;
}

export function YTDLPPanel() {
  const active = useAdminRouteActive();
  const { show } = useToast();
  const statusResource = useAdminResource<api.YTDLPStatus | null>(
    (signal) => api.getYTDLPStatus(signal),
    { queryKey: "ytdlp-status", active, initialData: null, intervalMs: null },
  );
  const status = statusResource.data;
  const [busy, setBusy] = useState<"" | "check" | "update">("");
  // An available update turns the check button into the update action; an
  // up-to-date result is confirmed on the button itself, like the connection test.
  const [availableUpdate, setAvailableUpdate] = useState<api.YTDLPUpdateCheck | null>(null);
  const [upToDate, setUpToDate] = useState(false);
  const [cookiesOpen, setCookiesOpen] = useState(false);

  useEffect(() => {
    if (!active) setCookiesOpen(false);
  }, [active]);

  useEffect(() => {
    if (!upToDate) return;
    const timer = window.setTimeout(() => setUpToDate(false), UP_TO_DATE_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [upToDate]);

  async function checkUpdate() {
    setBusy("check");
    setUpToDate(false);
    try {
      const result = await api.checkYTDLPUpdate();
      if (!result.hasUpdate) setUpToDate(true);
      else if (result.canUpdate) setAvailableUpdate(result);
      else show(`发现新版本 ${result.latestVersion}，当前安装方式不支持自动更新`, "info");
    } catch (error) {
      show(errorMessage(error, "检查更新失败"), "error");
    } finally {
      setBusy("");
    }
  }

  async function update() {
    setBusy("update");
    try {
      const result = await api.updateYTDLP();
      setAvailableUpdate(null);
      show(result.updated ? `已更新到 ${result.currentVersion}` : "已是最新版本", "success");
      await statusResource.invalidate();
    } catch (error) {
      show(errorMessage(error, "更新失败"), "error");
    } finally {
      setBusy("");
    }
  }

  function handleCookieSaved(entry: api.YTDLPCookieEntry) {
    statusResource.setData((current) =>
      current
        ? {
            ...current,
            cookies: [
              ...current.cookies.filter((item) => item.domain !== entry.domain),
              entry,
            ].sort((left, right) => left.domain.localeCompare(right.domain)),
          }
        : current,
    );
    void statusResource.invalidate();
  }

  function handleCookieDeleted(domain: string) {
    statusResource.setData((current) =>
      current
        ? {
            ...current,
            cookies: current.cookies.filter((item) => item.domain !== domain),
          }
        : current,
    );
    void statusResource.invalidate();
  }

  const unavailableError = !!status && !status.available && status.enabled;
  const updateTarget =
    status?.available && availableUpdate?.currentVersion === status.version
      ? availableUpdate.latestVersion
      : "";
  const cookieCount = status?.cookies.length ?? 0;

  return (
    <StatusCard
      id="tg-ytdlp-panel-title"
      title="外链解析"
      icon={Link2}
      resource={statusResource}
      badge={status && !status.enabled ? "未启用" : undefined}
      tone={status?.available ? "connected" : unavailableError ? "error" : "idle"}
      label={status?.available ? "yt-dlp 可用" : "yt-dlp 不可用"}
      errorLabel={api.isAPIErrorStatus(statusResource.failure, 404) ? "后端不支持外链解析" : undefined}
      meta={status?.version}
      action={unavailableError ? (
        <button
          type="button"
          className="admin-btn"
          disabled={statusResource.refreshing}
          onClick={() => void statusResource.refresh()}
        >
          {statusResource.refreshing ? "检测中…" : "重新检测"}
        </button>
      ) : (
        <>
          <button
            type="button"
            className={`admin-btn${updateTarget ? " is-primary" : ""}`}
            disabled={!!busy || !status?.available}
            onClick={() => void (updateTarget ? update() : checkUpdate())}
          >
            {busy ? <Loader2 size={14} className="tg-spin" aria-hidden="true" />
              : upToDate && <Check size={14} aria-hidden="true" />}
            {updateTarget ? `更新到 ${updateTarget}` : upToDate ? "已是最新" : "检查更新"}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {upToDate ? "已是最新" : ""}
          </span>
        </>
      )}
    >
      <dl className="tg-connection-metrics">
        <div>
          <dt>程序</dt>
          <dd title={status?.binaryPath}>{status?.binaryPath || "—"}</dd>
        </div>
        <div>
          <dt>JS 运行时</dt>
          <dd title={status?.jsRuntimePath}>
            {formatJSRuntime(status?.jsRuntime, status?.jsRuntimeVersion)}
          </dd>
        </div>
        <div>
          <dt>Cookies</dt>
          <dd>
            {status ? (
              <button type="button" className="tg-text-link" onClick={() => setCookiesOpen(true)}>
                {cookieCount ? `${cookieCount} 个站点` : "添加"}
              </button>
            ) : "—"}
          </dd>
        </div>
      </dl>
      {cookiesOpen && active && status && (
        <CookiesDialog
          cookies={status.cookies}
          onClose={() => setCookiesOpen(false)}
          onSaved={handleCookieSaved}
          onDeleted={handleCookieDeleted}
        />
      )}
    </StatusCard>
  );
}

const MAX_COOKIE_BYTES = 1024 ** 2;

function CookiesDialog({
  cookies,
  onClose,
  onSaved,
  onDeleted,
}: {
  cookies: api.YTDLPCookieEntry[];
  onClose: () => void;
  onSaved: (entry: api.YTDLPCookieEntry) => void;
  onDeleted: (domain: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(cookies.length === 0);
  const [domain, setDomain] = useState("");
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState<"" | "read" | "save" | "delete">("");
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (pendingDelete) cancelDelete.current?.focus();
  }, [pendingDelete]);

  function resetForm() {
    setDomain("");
    setContent("");
    setError("");
    setAdding(false);
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setContent("");
    if (file.size > MAX_COOKIE_BYTES) {
      setError("Cookie 文件不能超过 1 MiB");
      return;
    }
    setBusy("read");
    try {
      setContent(await file.text());
      setError("");
    } catch {
      setError("无法读取所选文件");
    } finally {
      setBusy("");
    }
  }

  async function save() {
    if (new TextEncoder().encode(content).length > MAX_COOKIE_BYTES) {
      setError("Cookie 文件不能超过 1 MiB");
      return;
    }
    setBusy("save");
    setError("");
    try {
      onSaved(await api.saveYTDLPCookie(domain.trim(), content));
      resetForm();
    } catch (err) {
      setError(errorMessage(err, "保存失败"));
    } finally {
      setBusy("");
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setBusy("delete");
    setError("");
    try {
      await api.deleteYTDLPCookie(target);
      setPendingDelete(null);
      onDeleted(target);
    } catch (err) {
      setError(errorMessage(err, "删除失败"));
    } finally {
      setBusy("");
    }
  }

  const showForm = adding || cookies.length === 0;
  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept=".txt,text/plain"
        onChange={(event) => void chooseFile(event)}
        hidden
      />
      <Modal
        open
        title={showForm ? "添加 Cookies" : "Cookies"}
        className="tg-cookie-dialog"
        onClose={() => { if (!busy) onClose(); }}
        error={error}
        footer={showForm ? (
          <>
            <button
              type="button"
              className="admin-btn tg-cookie-file"
              disabled={!!busy}
              onClick={() => fileInput.current?.click()}
            >
              {busy === "read" ? "正在读取…" : "从文件读取"}
            </button>
            <button
              type="button"
              className="admin-btn"
              disabled={!!busy}
              onClick={cookies.length ? resetForm : onClose}
            >
              {cookies.length ? "返回" : "取消"}
            </button>
            <button
              type="button"
              className="admin-btn is-primary"
              disabled={!!busy || !domain.trim() || !content.trim()}
              onClick={() => void save()}
            >
              {busy === "save" ? "正在保存…" : "保存"}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="admin-btn" disabled={!!busy} onClick={onClose}>
              关闭
            </button>
            <button
              type="button"
              className="admin-btn is-primary"
              disabled={!!busy}
              onClick={() => {
                setPendingDelete(null);
                setError("");
                setAdding(true);
              }}
            >
              添加
            </button>
          </>
        )}
      >
        {showForm ? (
          <div className="admin-form">
            <div className="admin-form__row">
              <label htmlFor="tg-cookie-domain">域名</label>
              <input
                id="tg-cookie-domain"
                value={domain}
                onChange={(event) => setDomain(event.target.value)}
                placeholder="youtube.com"
                autoComplete="off"
                spellCheck={false}
                disabled={!!busy}
              />
            </div>
            <div className="admin-form__row">
              <label htmlFor="tg-cookie-content">内容</label>
              <textarea
                id="tg-cookie-content"
                value={content}
                onChange={(event) => setContent(event.target.value)}
                placeholder="粘贴 Netscape 格式的 cookies.txt"
                autoComplete="off"
                spellCheck={false}
                disabled={!!busy}
              />
            </div>
          </div>
        ) : (
          <ul className="tg-cookie-list">
            {cookies.map((entry) => {
              const confirming = pendingDelete === entry.domain;
              return (
                <li key={entry.domain} className={confirming ? "is-confirming" : undefined}>
                  <strong title={entry.domain}>{entry.domain}</strong>
                  {confirming ? (
                    <button
                      type="button"
                      className="admin-btn is-danger"
                      disabled={!!busy}
                      onClick={() => void confirmDelete()}
                    >
                      {busy === "delete" ? "删除中…" : "确认删除"}
                    </button>
                  ) : (
                    <time dateTime={entry.updatedAt}>{new Date(entry.updatedAt).toLocaleDateString()}</time>
                  )}
                  <button
                    ref={confirming ? cancelDelete : undefined}
                    type="button"
                    className="admin-btn"
                    aria-label={confirming ? undefined : `删除 ${entry.domain}`}
                    disabled={!!busy}
                    onClick={() => {
                      setError("");
                      setPendingDelete(confirming ? null : entry.domain);
                    }}
                  >
                    {confirming ? "取消" : <Trash2 size={14} aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Modal>
    </>
  );
}
