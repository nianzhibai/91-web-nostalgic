import {
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  CheckCircle2,
  Link2,
  LoaderCircle,
  Play,
  Plus,
  Upload,
} from "lucide-react";
import * as api from "./api";
import { editorFormChanged, editorFormFromCrawler, editorFormWithImportedScript, type CrawlerEditorForm } from "./crawlerEditor";
import { Modal } from "./Modal";
import { ConfirmModal } from "./ConfirmModal";
import { useToast } from "@/components/ToastContext";
import { Select } from "@/components/Select";
import { CrawlerUploadTargetField } from "./drive/CrawlerUploadTargetField";
import { SpiderIcon } from "./icons/SpiderIcon";
import { ScriptFileIcon } from "./icons/ScriptFileIcon";
import { AdminEmptyVisual } from "./AdminEmptyVisual";
import { CrawlerListSkeleton } from "./CrawlersPageLoading";
import {
  crawlerActionReasons,
  crawlerActivity,
  crawlerBusy,
  crawlerCrawlStatus,
  crawlerGenerationStatus,
  crawlerTestSummary,
  crawlerUploadResult,
  crawlerUploadStatus,
  type CrawlerAction,
  type CrawlerDisplayStatus,
} from "./crawlerStatus";
import { useAdminFloatingActionSpace } from "./useAdminFloatingActionSpace";
import { useAdminRouteActive } from "./AdminRouteCache";
import { useAdminResource } from "./useAdminResource";
import { ResourceErrorBanners } from "./ResourceErrorBanners";
import { Tooltip } from "@/components/Tooltip";

const POLL_INTERVAL_MS = 5000;

export function CrawlersPage() {
  const floatingActionPageRef = useAdminFloatingActionSpace<HTMLElement>();
  const routeActive = useAdminRouteActive();
  const maintenance = useAdminResource<api.MaintenanceJobStatus | null>(api.getScanAllJobStatus,
    { queryKey: "maintenance", active: routeActive, initialData: null,
      intervalMs: (status) => status?.running || status?.queued ? POLL_INTERVAL_MS : 15_000 });
  const maintenanceBusy = Boolean(maintenance.data?.running || maintenance.data?.queued);
  const crawlers = useAdminResource(api.listCrawlers, {
    queryKey: "crawlers", active: routeActive, initialData: [],
    intervalMs: (items) => maintenanceBusy || items.some(crawlerBusy) ? POLL_INTERVAL_MS : 15_000,
  });
  const drives = useAdminResource(api.listDrives, { queryKey: "crawler-upload-targets", active: routeActive, intervalMs: null, initialData: [] });
  const { data: list, setData: setList, loading, invalidate: refresh } = crawlers;
  const uploadTargets = drives.data.filter((drive) => drive.canUpload);
  const [detailTargetId, setDetailTargetId] = useState("");
  const [pendingActions, setPendingActions] = useState<Record<string, CrawlerAction>>({});
  const pendingActionsRef = useRef<Record<string, CrawlerAction>>({});
  // undefined = 编辑器关闭；null = 新建；其余 = 编辑已有爬虫
  const [editorTarget, setEditorTarget] = useState<api.AdminCrawler | null | undefined>(undefined);
  const [deleteTarget, setDeleteTarget] = useState<api.AdminCrawler | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const { show } = useToast();

  function beginAction(id: string, action: CrawlerAction) {
    if (pendingActionsRef.current[id]) return false;
    pendingActionsRef.current = { ...pendingActionsRef.current, [id]: action };
    setPendingActions(pendingActionsRef.current);
    return true;
  }

  function finishAction(id: string) {
    const next = { ...pendingActionsRef.current };
    delete next[id];
    pendingActionsRef.current = next;
    setPendingActions(next);
  }

  function actionReasons(crawler: api.AdminCrawler) {
    return crawlerActionReasons(crawler, {
      pending: pendingActionsRef.current[crawler.id],
      maintenanceBusy,
      uploadTargetAvailable: uploadTargets.some(target => target.id === crawler.uploadDriveId),
    });
  }

  async function run(crawler: api.AdminCrawler) {
    const reason = actionReasons(crawler).run;
    if (reason) {
      show(reason, "info");
      return;
    }
    if (!beginAction(crawler.id, "run")) return;
    try {
      const resp = await api.runCrawler(crawler.id);
      if (!resp.accepted) {
        show(resp.message || "当前爬虫有正在进行的任务", "info");
        return;
      }
      show("已触发抓取任务", "success");
    } catch (e) {
      show(e instanceof Error ? e.message : "触发失败", "error");
    } finally {
      await refresh();
      finishAction(crawler.id);
    }
  }

  async function uploadVideos(crawler: api.AdminCrawler) {
    const reason = actionReasons(crawler).upload;
    if (reason) {
      show(reason, "info");
      return;
    }
    if (!beginAction(crawler.id, "upload")) return;
    try {
      if (crawler.localVideoCount === 0) {
        show("当前没有需要上传的视频", "info");
        return;
      }
      const resp = await api.uploadCrawlerVideos(crawler.id);
      if (!resp.accepted) {
        show(resp.message || "当前爬虫暂不满足上传条件", "info");
        return;
      }
      show("已触发当前爬虫的上传任务", "success");
    } catch (e) {
      show(e instanceof Error ? e.message : "触发上传失败", "error");
    } finally {
      await refresh();
      finishAction(crawler.id);
    }
  }

  async function stop(crawler: api.AdminCrawler) {
    if (!beginAction(crawler.id, "stop")) return;
    try {
      const resp = await api.stopCrawlerTasks(crawler.id);
      const hasCrawlTask = crawler.currentTask?.state === "queued" || crawler.currentTask?.state === "running";
      show(resp.stopped
        ? hasCrawlTask ? "已暂停抓取" : "已请求停止任务"
        : "当前没有可停止任务", "info");
    } catch (e) {
      show(e instanceof Error ? e.message : "停止失败", "error");
    } finally {
      await refresh();
      finishAction(crawler.id);
    }
  }

  async function togglePaused(crawler: api.AdminCrawler) {
    if (!beginAction(crawler.id, "pause")) return;
    const next = !crawler.paused;
    setList((prev) => prev.map((item) => (item.id === crawler.id ? { ...item, paused: next } : item)));
    try {
      await api.setCrawlerPaused(crawler.id, next);
    } catch (e) {
      setList(prev => prev.map(item => item.id === crawler.id ? { ...item, paused: crawler.paused } : item));
      show(e instanceof Error ? e.message : "切换暂停状态失败", "error");
    } finally {
      await refresh();
      finishAction(crawler.id);
    }
  }

  function selectDeleteTarget(crawler: api.AdminCrawler | null) {
    setDeleteError("");
    setDeleteTarget(crawler);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteError("");
    setDeleting(true);
    try {
      const resp = await api.deleteCrawler(deleteTarget.id);
      if (resp.warning) {
        show(`已删除爬虫配置，但脚本文件清理失败：${resp.warning}`, "error");
      } else {
        show(`已删除爬虫，并清理 ${resp.deletedVideos} 个本地视频`, "success");
      }
      selectDeleteTarget(null);
      if (detailTargetId === deleteTarget.id) setDetailTargetId("");
      await refresh();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  }


  return (
    <section
      ref={floatingActionPageRef}
      className="admin-page admin-page--with-floating-actions admin-crawlers-page"
    >
      <ResourceErrorBanners failures={[
        { label: "爬虫列表更新失败", error: crawlers.error, retry: crawlers.refresh },
        { label: "上传目标更新失败", error: drives.error, retry: drives.refresh },
        { label: "维护状态更新失败", error: maintenance.error, retry: maintenance.refresh },
      ]} />
      <div className="admin-crawler-console">
        <div
          className="admin-card admin-crawler-list"
          aria-busy={loading || undefined}
        >
          {loading ? (
            <CrawlerListSkeleton />
          ) : crawlers.error && list.length === 0 ? null : list.length === 0 ? (
            <AdminEmptyVisual
              variant="empty"
              text="暂无爬虫"
              className="admin-crawler-empty"
            />
          ) : (
            <div className="admin-crawler-table">
              {list.map((crawler) => (
                <CrawlerRow
                  key={crawler.id}
                  crawler={crawler}
                  expanded={detailTargetId === crawler.id}
                  pendingAction={pendingActions[crawler.id]}
                  onToggleOpen={() => setDetailTargetId((current) => (current === crawler.id ? "" : crawler.id))}
                  onRun={() => run(crawler)}
                  onUpload={() => uploadVideos(crawler)}
                  onStop={() => stop(crawler)}
                  onEdit={() => {
                    setDetailTargetId("");
                    setEditorTarget(crawler);
                  }}
                  onDelete={() => {
                    setDetailTargetId("");
                    selectDeleteTarget(crawler);
                  }}
                  onTogglePaused={() => togglePaused(crawler)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <button
        data-admin-floating-actions
        type="button"
        className="admin-btn admin-create-fab"
        onClick={() => setEditorTarget(null)}
      >
        <Plus size="1em" aria-hidden="true" />
        添加爬虫
      </button>

      {editorTarget !== undefined && (
        <CrawlerEditorModal
          key={editorTarget?.id ?? "new"}
          open
          crawler={editorTarget}
          uploadTargets={uploadTargets}
          onClose={() => setEditorTarget(undefined)}
          onSaved={() => {
            setEditorTarget(undefined);
            void refresh();
          }}
        />
      )}

      <ConfirmModal
        open={deleteTarget !== null}
        title="删除爬虫"
        message={`确定删除爬虫「${deleteTarget?.name ?? ""}」？正在运行的任务将先自动停止；退出后，本地保留的视频、封面、预览和抓取文件将一并删除，已迁移到网盘的视频不受影响。`}
        plainConfirm
        hideIcon
        loading={deleting}
        error={deleteError}
        onCancel={() => selectDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </section>
  );
}

function CrawlerRow({
  crawler,
  expanded,
  pendingAction,
  onToggleOpen,
  onRun,
  onUpload,
  onStop,
  onEdit,
  onDelete,
  onTogglePaused,
}: {
  crawler: api.AdminCrawler;
  expanded: boolean;
  pendingAction?: CrawlerAction;
  onToggleOpen: () => void;
  onRun: () => void;
  onUpload: () => void;
  onStop: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onTogglePaused: () => void;
}) {
  const activity = pendingAction === "run" || pendingAction === "upload" || pendingAction === "stop"
    ? { text: "处理中", tone: "generating" } : crawlerActivity(crawler);
  return (
    <div className={`admin-crawler-row ${expanded ? "is-expanded" : ""}`}>
      <div className="admin-crawler-row__line">
        <button type="button" className="admin-crawler-row__main" onClick={onToggleOpen} aria-expanded={expanded}>
          <SpiderIcon size={20} className="admin-crawler-row__icon" />
          <span className="admin-crawler-row__title-wrap">
            <span className="admin-crawler-row__title-line">
              <strong>{crawler.name}</strong>
              {activity && (
                <span className={`admin-status admin-generation-state is-${activity.tone}`}>
                  {activity.text}
                </span>
              )}
            </span>
            <span className="admin-crawler-row__meta">
              上次抓取 {formatLastCrawl(crawler.lastCrawlAt)} · 每次新增 {crawler.targetNew || "10"} 条 · 累计爬取 {crawler.totalCrawledCount ?? 0} 条
            </span>
          </span>
        </button>
        <div className="admin-crawler-row__actions">
          <button className="admin-btn" type="button" onClick={onTogglePaused} disabled={!!pendingAction}>
            {pendingAction === "pause" ? "处理中..." : crawler.paused ? "恢复使用" : "暂停使用"}
          </button>
          <button className="admin-btn" type="button" onClick={onRun}>
            {pendingAction === "run" ? "触发中..." : "立即抓取"}
          </button>
          <button className="admin-btn" type="button" onClick={onUpload}>
            {pendingAction === "upload" ? "触发中..." : "触发上传"}
          </button>
          <button className="admin-btn" type="button" onClick={onEdit} disabled={!!pendingAction}>
            编辑
          </button>
          <button className="admin-btn is-danger" type="button" onClick={onDelete} disabled={!!pendingAction}>
            删除
          </button>
        </div>
      </div>
      {expanded && (
        <CrawlerDetail
          crawler={crawler}
          stopping={pendingAction === "stop"}
          actionPending={!!pendingAction}
          onStop={onStop}
        />
      )}
    </div>
  );
}

function CrawlerDetail({
  crawler,
  stopping,
  actionPending,
  onStop,
}: {
  crawler: api.AdminCrawler;
  stopping: boolean;
  actionPending: boolean;
  onStop: () => void;
}) {
  const scan = crawler.scanGenerationStatus;
  const recentCrawl = crawler.currentTask ?? crawler.lastCrawlResult;
  const upload = crawlerUploadStatus(crawler);
  const uploadResult = crawlerUploadResult(crawler);
  const busy = crawlerBusy(crawler);
  return (
    <div className="admin-crawler-detail">
      {busy && (
        <div className="admin-crawler-detail__actions">
          <button className="admin-btn" type="button" onClick={onStop} disabled={actionPending}>
            {stopping ? "暂停中..." : "暂停"}
          </button>
        </div>
      )}
      <div className="admin-crawler-detail__grid">
        <GenStageCard
          label="抓取"
          status={scan}
          display={crawlerCrawlStatus(crawler)}
          counts={[
            { label: "累计爬取", value: crawler.totalCrawledCount ?? 0 },
            { label: "最近检查", value: recentCrawl?.checked ?? 0 },
            { label: "最近新增", value: recentCrawl?.newVideos ?? 0 },
          ]}
        />
        <GenStageCard
          label="上传"
          status={crawler.uploadGenerationStatus}
          display={upload}
          counts={[
            { label: "累计上传", value: crawler.migratedVideoCount ?? 0 },
            { label: "最近上传", value: uploadResult?.uploadedCount ?? 0 },
            { label: "本地保留", value: crawler.localVideoCount ?? 0 },
          ]}
        />
        <GenStageCard
          label="封面"
          status={crawler.thumbnailGenerationStatus}
          counts={[
            { label: "已生成", value: crawler.thumbnailReadyCount },
            { label: "待生成", value: crawler.thumbnailPendingCount },
            { label: "失败", value: crawler.thumbnailFailedCount, tone: "danger" },
          ]}
        />
        <GenStageCard
          label="预览视频"
          status={crawler.previewGenerationStatus}
          counts={[
            { label: "已生成", value: crawler.teaserReadyCount },
            { label: "待生成", value: crawler.teaserPendingCount },
            { label: "失败", value: crawler.teaserFailedCount, tone: "danger" },
          ]}
        />
        <GenStageCard
          label="视频指纹"
          status={crawler.fingerprintGenerationStatus}
          counts={[
            { label: "已生成", value: crawler.fingerprintReadyCount },
            { label: "待生成", value: crawler.fingerprintPendingCount },
            { label: "失败", value: crawler.fingerprintFailedCount, tone: "danger" },
          ]}
        />
      </div>
    </div>
  );
}

function GenStageCard({
  label,
  status,
  display,
  counts,
}: {
  label: string;
  status?: api.DriveGenerationStatus;
  display?: CrawlerDisplayStatus;
  counts: Array<{ label: string; value: number; tone?: "danger" }>;
}) {
  const mapped = display ?? crawlerGenerationStatus(status);
  return (
    <div className="admin-gen-col">
      <div className="admin-gen-col__head">
        <span className="admin-gen-col__label">{label}</span>
        <span className={`admin-status admin-generation-state is-${mapped.tone}`}>
          {mapped.text}
        </span>
      </div>
      {status?.currentTitle && <div className="admin-gen-col__detail">{status.currentTitle}</div>}
      <div className="admin-gen-col__counts">
        {counts.map((count) => (
          <div className="admin-gen-col__count" key={count.label}>
            <span>{count.label}</span>
            <strong className={count.tone === "danger" && count.value > 0 ? "is-danger" : undefined}>{count.value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- 编辑器 ----------

function CrawlerEditorModal({
  open,
  crawler,
  uploadTargets,
  onClose,
  onSaved,
}: {
  open: boolean;
  crawler: api.AdminCrawler | null;
  uploadTargets: api.AdminDrive[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = crawler !== null;
  const [initialForm] = useState<CrawlerEditorForm>(() => editorFormFromCrawler(crawler));
  const [form, setForm] = useState<CrawlerEditorForm>(initialForm);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [scriptURL, setScriptURL] = useState("");
  const [importMode, setImportMode] = useState<"file" | "url">("file");
  const [importing, setImporting] = useState(false);
  const [replacingScript, setReplacingScript] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<api.CrawlerDryRunResult | null>(null);
  const [testError, setTestError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  // Field validation stays next to the owning control; request errors stay inside the dialog.
  const [scriptError, setScriptError] = useState("");
  const [urlError, setURLError] = useState("");
  const [targetError, setTargetError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [sourceUpdated, setSourceUpdated] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { show } = useToast();
  const busy = importing || testing || saving;
  const selectedFeed = form.feeds.find(feed => feed.id === form.selectedFeedId);
  const feedError = !form.scriptPath || selectedFeed ? ""
    : form.selectedFeedId ? "脚本已不支持原选栏目，请重新选择。" : "请选择抓取栏目。";

  // 导入成功后展示脚本信息，替换时再展开导入区。
  const showImportArea = !form.scriptPath || replacingScript;

  function requestClose() {
    if (busy) return;
    if (editorFormChanged(form, initialForm)) setDiscardConfirmOpen(true);
    else onClose();
  }

  function set<K extends keyof CrawlerEditorForm>(key: K, value: CrawlerEditorForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDialogError("");
  }

  function clearTest() {
    setTestResult(null);
    setTestError("");
  }

  function changeImportMode(next: "file" | "url") {
    setImportMode(next);
    setScriptError("");
    setURLError("");
  }

  function changeScriptURL(next: string) {
    setScriptURL(next);
    setURLError("");
    setDialogError("");
  }

  function beginReplace() {
    setScriptURL(form.scriptSourceUrl);
    changeImportMode(form.scriptSourceUrl ? "url" : "file");
    setSourceUpdated(false);
    setDialogError("");
    setReplacingScript(true);
  }

  function cancelReplace() {
    setScriptURL("");
    setScriptError("");
    setURLError("");
    setDialogError("");
    setReplacingScript(false);
  }

  function applyImportedScript(script: api.ImportCrawlerScriptResult) {
    setForm((prev) => editorFormWithImportedScript(prev, script));
    clearTest();
    setReplacingScript(false);
  }

  async function importFile(file: File | null | undefined) {
    if (!file || busy) return;
    setDialogError("");
    if (!file.name.toLowerCase().endsWith(".py")) {
      setScriptError("仅支持 .py 脚本文件");
      return;
    }
    setScriptError("");
    setImporting(true);
    try {
      applyImportedScript(await api.importCrawlerScriptFile(file));
    } catch (e) {
      setDialogError(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImporting(false);
    }
  }

  async function importURL() {
    if (busy) return;
    setDialogError("");
    const url = scriptURL.trim();
    if (!url) {
      setURLError("请填写链接");
      return;
    }
    setScriptError("");
    setImporting(true);
    try {
      const resp = await api.importCrawlerScriptURL(url);
      applyImportedScript({ ...resp, sourceUrl: resp.sourceUrl || url });
      setScriptURL("");
    } catch (e) {
      setDialogError(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImporting(false);
    }
  }

  async function updateFromSource() {
    if (busy) return;
    const url = form.scriptSourceUrl.trim();
    if (!url) return;
    setDialogError("");
    setSourceUpdated(false);
    setImporting(true);
    try {
      const resp = await api.importCrawlerScriptURL(url);
      applyImportedScript({ ...resp, sourceUrl: resp.sourceUrl || url });
      setSourceUpdated(true);
    } catch (e) {
      setDialogError(e instanceof Error ? e.message : "从原链接更新失败");
    } finally {
      setImporting(false);
    }
  }

  async function test() {
    if (busy) return;
    const scriptPath = form.scriptPath.trim();
    if (!scriptPath) {
      setScriptError("请先导入爬虫脚本");
      return;
    }
    if (feedError) return;
    setDialogError("");
    setTesting(true);
    clearTest();
    try {
      setTestResult(await api.testCrawlerScript({ scriptPath, proxy: form.proxy.trim(), selectedFeedId: form.selectedFeedId }));
    } catch (e) {
      setTestError(e instanceof Error ? e.message : "测试失败");
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    if (busy) return;
    if (!form.scriptPath.trim()) {
      setScriptError("请先导入爬虫脚本");
      return;
    }
    if (feedError) return;
    const target = form.targetNew.trim();
    if (target && (!/^\d+$/.test(target) || Number(target) < 1)) {
      setTargetError("每次新增视频数需为正整数");
      return;
    }
    setDialogError("");
    setSaving(true);
    try {
      const resp = await api.upsertCrawler({
        id: crawler?.id,
        selectedFeedId: form.selectedFeedId,
        scriptPath: form.scriptPath.trim(),
        scriptSourceUrl: form.scriptSourceUrl.trim(),
        targetNew: target,
        proxy: form.proxy.trim(),
        uploadProxy: form.uploadProxy.trim(),
        uploadDriveId: form.uploadDriveId,
      });
      if (resp.warning) {
        show(`已保存，但初始化失败：${resp.warning}`, "error");
      } else if (resp.deferred) {
        show(resp.message || "已保存，将在当前爬虫任务结束后生效", "success");
      }
      onSaved();
    } catch (e) {
      setDialogError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    if (busy) return;
    importFile(e.dataTransfer.files?.[0]);
  }

  return (
    <Modal
      open={open}
      title={isEdit ? "编辑爬虫" : "添加爬虫"}
      onClose={requestClose}
      error={dialogError}
      className="admin-modal--crawler"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={requestClose} disabled={busy}>
            取消
          </button>
          <button type="button" className="admin-btn is-primary" onClick={save} disabled={busy || !form.scriptPath || !!feedError}>
            {saving ? "保存中..." : "确认"}
          </button>
        </>
      }
    >
      <div className="admin-crawler-editor">
        <div className="admin-crawler-editor__grid">
          <section className="admin-crawler-panel admin-crawler-panel--script" aria-labelledby="crawler-script-heading">
            <header className="admin-crawler-panel__head">
              <span className="admin-crawler-section-number" aria-hidden="true">01</span>
              <h3 id="crawler-script-heading">爬虫脚本</h3>
            </header>

            <input
              ref={fileInputRef}
              type="file"
              accept=".py,text/x-python"
              disabled={busy}
              hidden
              onChange={(e) => {
                importFile(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />

            {form.scriptPath && (
              <div className="admin-crawler-current-script">
                <div className="admin-crawler-script-identity">
                  <ScriptFileIcon size={40} className="admin-crawler-script-icon" />
                  <div>
                    <strong>{form.name || "已导入脚本"}</strong>
                  </div>
                  <CheckCircle2 size={17} className="admin-crawler-script-check" aria-label="脚本已导入" />
                </div>
                <div className="admin-crawler-script-meta">
                  <span>{form.scriptSourceUrl ? "链接导入" : "本地导入"}</span>
                  <span>{form.feeds.length} 个可选栏目</span>
                </div>
                {form.scriptSourceUrl && <Tooltip label={form.scriptSourceUrl} overflowOnly>
                  <p className="admin-crawler-script-source">{form.scriptSourceUrl}</p>
                </Tooltip>}
                <div className="admin-crawler-current-script__actions">
                  {replacingScript ? (
                    <button type="button" className="admin-btn" onClick={cancelReplace} disabled={busy}>取消替换</button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="admin-btn"
                        disabled={busy}
                        onClick={beginReplace}
                      >
                        替换脚本文件
                      </button>
                      {form.scriptSourceUrl && (
                        <Tooltip label={`从 ${form.scriptSourceUrl} 重新拉取脚本`}>
                          <button
                            type="button"
                            className="admin-btn"
                            onClick={updateFromSource}
                            disabled={busy}
                          >
                            {importing ? "更新中..." : "从原链接更新"}
                          </button>
                        </Tooltip>
                      )}
                      {sourceUpdated && (
                        <span className="admin-crawler-source-note" role="status">
                          <CheckCircle2 size={14} aria-hidden="true" />
                          已拉取最新脚本
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {showImportArea && (
              <div className="admin-crawler-import-box">
                <div className="admin-crawler-import-methods" role="group" aria-label="脚本导入方式">
                  <button type="button" aria-pressed={importMode === "file"} disabled={busy} onClick={() => changeImportMode("file")}>
                    <Upload size={14} aria-hidden="true" />本地文件
                  </button>
                  <button type="button" aria-pressed={importMode === "url"} disabled={busy} onClick={() => changeImportMode("url")}>
                    <Link2 size={14} aria-hidden="true" />脚本链接
                  </button>
                </div>
                {importMode === "file" ? (
                  <div
                    className={`admin-crawler-dropzone${dragOver ? " is-dragover" : ""}${busy ? " is-busy" : ""}${scriptError ? " is-invalid" : ""}`}
                    role="button"
                    aria-label="上传爬虫脚本"
                    aria-disabled={busy}
                    tabIndex={busy ? -1 : 0}
                    onClick={() => !busy && fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (!busy) fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!busy) setDragOver(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
                    }}
                    onDrop={onDrop}
                  >
                    <span className="admin-crawler-dropzone__icon">
                      {importing ? <LoaderCircle size={24} className="admin-spin" aria-hidden="true" /> : <Upload size={24} strokeWidth={1.5} aria-hidden="true" />}
                    </span>
                    <strong>{importing ? "正在导入脚本" : "点击上传或拖入文件"}</strong>
                  </div>
                ) : (
                  <div className="admin-crawler-link-import">
                    <label htmlFor="crawler-script-url">脚本链接</label>
                    <input
                      id="crawler-script-url"
                      type="url"
                      className={`admin-input${urlError ? " is-invalid" : ""}`}
                      value={scriptURL}
                      placeholder="https://example.com/crawler.py"
                      aria-invalid={Boolean(urlError) || undefined}
                      aria-describedby={urlError ? "crawler-script-url-error" : undefined}
                      onChange={(e) => changeScriptURL(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          importURL();
                        }
                      }}
                      disabled={busy}
                    />
                    {urlError && (
                      <p id="crawler-script-url-error" className="admin-field-error" role="alert">
                        {urlError}
                      </p>
                    )}
                    <button className="admin-btn" type="button" onClick={importURL} disabled={busy || !scriptURL.trim()}>
                      {importing && <LoaderCircle size={14} className="admin-spin" aria-hidden="true" />}
                      {importing ? "导入中..." : "导入脚本"}
                    </button>
                  </div>
                )}
                {scriptError && <p className="admin-crawler-field-error" role="alert">{scriptError}</p>}
              </div>
            )}
          </section>

          <section className="admin-crawler-panel admin-crawler-panel--settings" aria-labelledby="crawler-settings-heading">
            <header className="admin-crawler-panel__head">
              <span className="admin-crawler-section-number" aria-hidden="true">02</span>
              <h3 id="crawler-settings-heading">抓取设置</h3>
            </header>
            <div className="admin-crawler-params">
              <div className="admin-crawler-params__main">
                <div className="admin-form__row">
                  <label htmlFor="crawler-feed">抓取栏目</label>
                  <Select
                    id="crawler-feed"
                    value={form.selectedFeedId}
                    disabled={busy || !form.scriptPath || form.feeds.length === 0}
                    aria-invalid={!!feedError}
                    aria-describedby={feedError ? "crawler-feed-error" : undefined}
                    placeholder={!form.scriptPath ? "导入脚本后选择" : form.selectedFeedId ? `原栏目 ${form.selectedFeedId} 已不可用` : "请选择栏目"}
                    options={form.feeds.map(feed => ({ value: feed.id, label: feed.label }))}
                    onValueChange={(feedId) => {
                      set("selectedFeedId", feedId);
                      clearTest();
                    }}
                  />
                </div>
                <div className="admin-form__row">
                  <label htmlFor="crawler-target">每次新增视频数</label>
                  <div className="admin-crawler-number-input">
                    <input
                      id="crawler-target"
                      type="number"
                      min={1}
                      className={targetError ? "is-invalid" : undefined}
                      aria-invalid={Boolean(targetError) || undefined}
                      aria-describedby={targetError ? "crawler-target-error" : undefined}
                      value={form.targetNew}
                      disabled={busy}
                      onChange={(e) => {
                        set("targetNew", e.target.value);
                        setTargetError("");
                      }}
                      placeholder="10"
                    />
                    <span aria-hidden="true">条</span>
                  </div>
                  {targetError && (
                    <p id="crawler-target-error" className="admin-field-error" role="alert">
                      {targetError}
                    </p>
                  )}
                </div>
              </div>
              {feedError && <p id="crawler-feed-error" className="admin-crawler-field-error" role="alert">{feedError}</p>}
              <div className="admin-crawler-destination">
                <CrawlerUploadTargetField
                  value={form.uploadDriveId}
                  onChange={(value) => set("uploadDriveId", value)}
                  uploadTargets={uploadTargets}
                  disabled={busy}
                />
              </div>
              <div className="admin-crawler-network">
                <div className="admin-form__row">
                  <label htmlFor="crawler-proxy">抓取代理</label>
                  <input
                    id="crawler-proxy"
                    placeholder="支持 HTTP/HTTPS 和 SOCKS5/SOCKS5H"
                    disabled={busy}
                    value={form.proxy}
                    onChange={(e) => {
                      set("proxy", e.target.value);
                      clearTest();
                    }}
                  />
                </div>
                <div className="admin-form__row">
                  <label htmlFor="crawler-upload-proxy">上传代理</label>
                  <input
                    id="crawler-upload-proxy"
                    placeholder="支持 HTTP/HTTPS 和 SOCKS5/SOCKS5H"
                    disabled={busy}
                    value={form.uploadProxy}
                    onChange={(e) => set("uploadProxy", e.target.value)}
                  />
                </div>
              </div>
            </div>
          </section>
        </div>

        <section className={`admin-crawler-test-panel${testing ? " is-testing" : ""}`} aria-labelledby="crawler-test-heading" aria-busy={testing}>
          <header className="admin-crawler-panel__head admin-crawler-test-panel__bar">
            <span className="admin-crawler-section-number" aria-hidden="true">03</span>
            <h3 id="crawler-test-heading">测试脚本</h3>
            <button className="admin-btn" type="button" onClick={test} disabled={!form.scriptPath || busy || !!feedError}>
              {testing ? "测试中..." : testResult ? "重新测试" : "运行测试"}
            </button>
          </header>
          {testResult && <CrawlerTestResult result={testResult} />}
          {testError && (
            <div className="admin-crawler-test-result is-error" role="alert">
              <div className="admin-crawler-test-result__error">{testError}</div>
            </div>
          )}
        </section>
      </div>
      <ConfirmModal
        open={discardConfirmOpen}
        title="放弃未保存更改"
        message="当前爬虫配置有未保存的更改，确定要放弃吗？"
        confirmText="放弃更改"
        danger
        centerMessage
        modalClassName="admin-modal--delete-confirm"
        onCancel={() => setDiscardConfirmOpen(false)}
        onConfirm={onClose}
      />
    </Modal>
  );
}

function CrawlerTestResult({ result }: { result: api.CrawlerDryRunResult }) {
  const item = result.items[0];
  const failure = crawlerTestFailure(result);
  const media = result.mediaCheck;

  return (
    <div className={`admin-crawler-test-result ${result.ok ? "is-ok" : "is-error"}`} aria-live="polite">
      <div className="admin-crawler-test-result__head">
        <span className={`admin-status is-${result.ok ? "ok" : "error"}`}>{crawlerTestSummary(result)}</span>
        <span>{result.feedLabel || result.feedId}</span>
        <span>已解析 {result.items.length} 条样本</span>
        {result.durationMs > 0 && <span>{Math.round(result.durationMs / 1000)} 秒</span>}
      </div>
      {failure && <div className="admin-crawler-test-result__error">{failure}</div>}
      {item && (
        <div className="admin-crawler-sample">
          <span><Play size={17} aria-hidden="true" /></span>
          <div><small>抓取样本</small><strong>{item.title}</strong></div>
        </div>
      )}
      <details className="admin-crawler-test-result__details">
        <summary>查看检测详情</summary>
        <div className="admin-crawler-test-result__grid">
          <CrawlerTestField label="抓取栏目" value={result.feedLabel || result.feedId} />
          <CrawlerTestField label="协议交互" value={result.validated.includes("protocol") ? "已通过" : "未通过"} />
          <CrawlerTestField label="媒体探测" value={result.validated.includes("media_probe") ? "已通过" : media ? "未通过" : "未验证"} />
          {item && <>
            <CrawlerTestField label="唯一标识" value={item.sourceId} />
            <CrawlerTestField label="视频直链" value={item.mediaUrl} />
            <CrawlerTestField label="封面图" value={item.thumbnailUrl} />
            <CrawlerTestField label="详情页" value={item.detailUrl} />
          </>}
          {media && <CrawlerTestField label="样本媒体" value={[
            media.ok ? "检查通过" : "检查失败",
            media.status ? `HTTP ${media.status}` : "",
            media.contentType,
            media.contentLengthBytes ? formatBytes(media.contentLengthBytes) : "",
          ].filter(Boolean).join(" · ")} />}
        </div>
      </details>
      {result.log && result.log.length > 0 && (
        <details className="admin-crawler-test-result__log">
          <summary>脚本日志</summary>
          <pre>{result.log.join("\n")}</pre>
        </details>
      )}
    </div>
  );
}

function CrawlerTestField({ label, value }: { label: string; value?: string | number }) {
  if (value === undefined || value === "") return null;
  return (
    <div className="admin-crawler-test-result__field">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function crawlerTestFailure(result: api.CrawlerDryRunResult) {
  return result.error || result.mediaCheck?.error || "";
}

function formatLastCrawl(ts?: number) {
  if (!ts) return "从未";
  return new Date(ts * 1000).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}
