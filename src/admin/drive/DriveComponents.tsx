import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { useToast } from "@/components/ToastContext";
import { Select } from "@/components/Select";
import { syncPreviewSettings } from "@/lib/previewSettings";
import { usePreviewPolicy } from "@/lib/usePreviewEnabled";
import * as api from "../api";
import { DriveGenerationActions } from "./DriveGenerationActions";
import {
  generationStateLabel,
  generationStateClass,
  generationDetail,
  generationTitle,
} from "./constants";
import { Tooltip } from "@/components/Tooltip";

export function StatusTag({
  status,
  error,
  hasCred,
}: {
  status: string;
  error?: string;
  hasCred: boolean;
}) {
  if (!hasCred) {
    return <span className="admin-status is-pending">未配置凭证</span>;
  }
  if (status === "ok") {
    return <span className="admin-status is-ok">已连接</span>;
  }
  if (status === "error")
    return (
      <Tooltip label={error}>
        <span className="admin-status is-error">
          错误
        </span>
      </Tooltip>
    );
  return <span className="admin-status">{status || "未连接"}</span>;
}

export function DriveCardMetrics({ d }: { d: api.AdminDrive }) {
  return (
    <div className="admin-drive-card__info">
      <div className="admin-drive-card__metric">
        <span>封面数 (就绪/失败)</span>
        <strong>
          {d.thumbnailReadyCount ?? 0}
          <span style={{ fontSize: "11px", fontWeight: "normal", color: "var(--text-faint)" }}>
            {" "}/ {d.thumbnailFailedCount ?? 0}
          </span>
        </strong>
      </div>
      <div className="admin-drive-card__metric">
        <span>预览视频数 (就绪/失败)</span>
        <strong>
          {d.teaserReadyCount ?? 0}
          <span style={{ fontSize: "11px", fontWeight: "normal", color: "var(--text-faint)" }}>
            {" "}/ {d.teaserFailedCount ?? 0}
          </span>
        </strong>
      </div>
      <div className="admin-drive-card__metric">
        <span>视频指纹数 (就绪/失败)</span>
        <strong>
          {d.fingerprintReadyCount ?? 0}
          <span style={{ fontSize: "11px", fontWeight: "normal", color: "var(--text-faint)" }}>
            {" "}/ {d.fingerprintFailedCount ?? 0}
          </span>
        </strong>
      </div>
    </div>
  );
}

const DRIVE_PARALLELISM_OPTIONS = ["1", "2", "3", "4", "5"] as const;

export function DriveGenerationPanel({
  d,
  runtimeLoading = false,
  countsLoading = false,
  onGenerationUpdated,
  onParallelismSaved,
}: {
  d: api.AdminDrive;
  runtimeLoading?: boolean;
  countsLoading?: boolean;
  onGenerationUpdated: () => void;
  onParallelismSaved?: (saved: api.DriveConfigSaveResult & { generationParallelism: number }) => void;
}) {
  const { show } = useToast();
  const [savingParallelism, setSavingParallelism] = useState(false);
  const previewPolicy = usePreviewPolicy();
  const parallelism = d.generationParallelism ?? 0;

  useEffect(() => {
    const controller = new AbortController();
    void syncPreviewSettings(controller.signal);
    return () => controller.abort();
  }, []);

  async function handleParallelismChange(next: number) {
    if (savingParallelism || next === parallelism) return;
    setSavingParallelism(true);
    try {
      const saved = await api.setDriveGenerationParallelism(d.id, next);
      onParallelismSaved?.(saved);
    } catch (error) {
      show(error instanceof Error ? error.message : "设置生成并发失败", "error");
    } finally {
      setSavingParallelism(false);
    }
  }

  return (
    <div className="admin-detail-card">
      <header className="admin-detail-card__title admin-gen-head">
        <div className="admin-detail-card__title-left">
          <Activity size={16} />
          <span>生成状态</span>
        </div>
        <div className="admin-gen-controls">
          <div className="admin-drive-parallelism">
            <Tooltip label="同时生成资源的视频数；默认按来源类型（云盘 1，本地来源只受全局名额限制），立即生效">
              <span className="admin-drive-parallelism__label" aria-hidden="true">生成并发</span>
            </Tooltip>
            <Select
              size="sm"
              aria-label="单盘生成并发"
              value={String(parallelism)}
              disabled={savingParallelism}
              onValueChange={(value) => void handleParallelismChange(Number(value))}
              options={[
                { value: "0", label: "默认" },
                ...DRIVE_PARALLELISM_OPTIONS.map((value) => ({ value, label: value })),
              ]}
            />
          </div>
          <DriveGenerationActions driveId={d.id} onUpdated={onGenerationUpdated} />
        </div>
      </header>

      <div className="admin-gen-columns">
        <DriveGenCol
          label="扫盘"
          status={d.scanGenerationStatus}
          loading={runtimeLoading}
          showCounts={false}
        />
        <DriveGenCol
          label="封面"
          status={d.thumbnailGenerationStatus}
          loading={runtimeLoading}
          countsLoading={countsLoading}
          ready={d.thumbnailReadyCount}
          pending={d.thumbnailPendingCount}
          failed={d.thumbnailFailedCount}
        />
        <DriveGenCol
          label="预览视频"
          status={d.previewGenerationStatus}
          loading={runtimeLoading}
          countsLoading={countsLoading}
          disabled={previewPolicy === false}
          disabledTitle="预览视频生成已关闭"
          ready={d.teaserReadyCount}
          pending={d.teaserPendingCount}
          failed={d.teaserFailedCount}
        />
        <DriveGenCol
          label="视频指纹"
          status={d.fingerprintGenerationStatus}
          loading={runtimeLoading}
          countsLoading={countsLoading}
          ready={d.fingerprintReadyCount}
          pending={d.fingerprintPendingCount}
          failed={d.fingerprintFailedCount}
        />
      </div>
    </div>
  );
}

function DriveGenCol({
  label,
  status,
  ready,
  pending,
  failed,
  showCounts = true,
  loading = false,
  countsLoading = false,
  disabled = false,
  disabledTitle,
}: {
  label: string;
  status?: api.DriveGenerationStatus;
  ready?: number;
  pending?: number;
  failed?: number;
  showCounts?: boolean;
  loading?: boolean;
  countsLoading?: boolean;
  disabled?: boolean;
  disabledTitle?: string;
}) {
  const state = status?.state || "idle";
  const detail = generationDetail(status);
  const showDisabled = disabled && !loading && Boolean(status) && state === "idle";
  const title = showDisabled ? disabledTitle : generationTitle(status, detail);
  const stateLabel = loading
    ? "加载中"
    : !status
    ? "状态未知"
    : showDisabled
    ? "已关闭"
    : label === "抓取" && state === "scanning"
    ? "抓取中"
    : generationStateLabel(state);
  const showScanProgress = !loading && !showCounts && (Boolean(status?.result) || state === "scanning" || (status?.scannedCount ?? 0) > 0 || (status?.addedCount ?? 0) > 0);
  const scannedLabel = label === "抓取" ? "已抓取" : "已扫描";
  return (
    <div className="admin-gen-col">
      <div className="admin-gen-col__head">
        <span className="admin-gen-col__label">{label}</span>
        <Tooltip label={title || undefined}>
          <span
            className={`admin-status admin-generation-state is-${generationStateClass(state)}`}
          >
            {stateLabel}
          </span>
        </Tooltip>
      </div>
      {detail && <div className="admin-gen-col__detail">{detail}</div>}
      {showScanProgress && (
        <div className="admin-gen-col__counts admin-gen-col__counts--scan">
          <div className="admin-gen-col__count"><span>{scannedLabel}</span><strong>{status?.scannedCount ?? 0}</strong></div>
          <div className="admin-gen-col__count"><span>{status?.result ? "已新增" : "预计新增"}</span><strong>{status?.addedCount ?? 0}</strong></div>
        </div>
      )}
      {showCounts && (
        <div className="admin-gen-col__counts">
          <div className="admin-gen-col__count"><span>就绪</span><strong>{countsLoading ? "—" : ready ?? 0}</strong></div>
          <div className="admin-gen-col__count"><span>待生成</span><strong>{countsLoading ? "—" : pending ?? 0}</strong></div>
          <div className="admin-gen-col__count"><span>失败</span><strong>{countsLoading ? "—" : failed ?? 0}</strong></div>
        </div>
      )}
    </div>
  );
}
