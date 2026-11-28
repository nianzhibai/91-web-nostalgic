import { useId } from "react";
import { ArrowLeft, CircleAlert, CloudOff, RefreshCw } from "lucide-react";
import { Tooltip } from "@/components/Tooltip";

type DriveDetailUnavailableProps = {
  notFound: boolean;
  retrying: boolean;
  onBack: () => void;
  onRetry: () => void;
};

export function DriveDetailUnavailable({ notFound, retrying, onBack, onRetry }: DriveDetailUnavailableProps) {
  const titleId = useId();
  const Icon = notFound ? CloudOff : CircleAlert;

  return (
    <section className="admin-page admin-drives-page">
      <header className="admin-drive-detail__header-bar">
        <Tooltip label="返回网盘列表">
          <button
            type="button"
            className="admin-drive-detail__back-btn"
            onClick={onBack}
            aria-label="返回网盘列表"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
        </Tooltip>
        <h1 className="admin-drive-detail__title">网盘详情</h1>
      </header>

      <div className="admin-drive-unavailable">
        <div
          className={`admin-drive-unavailable__card${notFound ? "" : " is-error"}`}
          role={notFound ? "status" : "alert"}
          aria-labelledby={titleId}
          aria-busy={retrying || undefined}
        >
          <span className="admin-drive-unavailable__icon" aria-hidden="true">
            <Icon size={28} strokeWidth={1.6} />
          </span>
          <h2 id={titleId} className="admin-drive-unavailable__title">
            {notFound ? "网盘不存在" : "网盘数据加载失败"}
          </h2>
          <div className="admin-drive-unavailable__actions">
            {!notFound && (
              <button type="button" className="admin-btn is-primary" onClick={onRetry} disabled={retrying}>
                <RefreshCw size={14} className={retrying ? "admin-spin" : undefined} aria-hidden="true" />
                {retrying ? "加载中…" : "重新加载"}
              </button>
            )}
            <button type="button" className={`admin-btn${notFound ? " is-primary" : ""}`} onClick={onBack}>
              返回网盘列表
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
