import type { ReactNode } from "react";
import { CheckCircle2, Circle, CircleAlert, Loader2, type LucideIcon } from "lucide-react";
import type { useAdminResource } from "../useAdminResource";

type StatusCardProps = {
  id: string;
  title: string;
  icon: LucideIcon;
  badge?: string;
  action: ReactNode;
  resource: Pick<ReturnType<typeof useAdminResource>, "ready" | "loading" | "refreshing" | "error" | "refresh">;
  tone: "connected" | "error" | "pending" | "idle";
  label: string;
  errorLabel?: string;
  meta?: string;
  children: ReactNode;
};

const icons = { connected: CheckCircle2, error: CircleAlert, pending: Loader2, idle: Circle };

export function StatusCard({
  id, title, icon: Icon, badge, action, resource, tone, label, errorLabel, meta, children,
}: StatusCardProps) {
  const { ready, loading, refreshing, error } = resource;
  const reading = loading || refreshing;
  if (error) {
    tone = "error";
    label = errorLabel ?? (ready ? "状态刷新失败" : "状态读取失败");
  } else if (!ready) {
    tone = "pending";
    label = "正在读取状态…";
  }
  const StatusIcon = icons[tone];
  return (
    <section className="tg-panel tg-service-card" aria-labelledby={id}>
      <div className="tg-heading">
        <h3 id={id}>
          <Icon size={16} aria-hidden="true" />{title}
          {badge && <span className="tg-job-status">{badge}</span>}
        </h3>
        {error ? (
          <button
            type="button"
            className="admin-btn"
            disabled={reading}
            onClick={() => void resource.refresh()}
          >
            {reading ? "重试中…" : "重试"}
          </button>
        ) : action}
      </div>
      <div className={`tg-status is-${tone}`} role={error ? "alert" : "status"}>
        <StatusIcon className={tone === "pending" ? "tg-spin" : undefined} size={18} aria-hidden="true" />
        <strong>{label}</strong>
        {tone !== "error" && meta && <span className="tg-status__meta" title={meta}>{meta}</span>}
      </div>
      <div className="tg-service-card__body">{children}</div>
    </section>
  );
}
