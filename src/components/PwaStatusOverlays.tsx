import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router";
import { Play, WifiOff, X } from "lucide-react";
import { useAuth } from "@/admin/AuthContext";
import { useOptionalToast } from "@/components/ToastContext";
import {
  consumeStandaloneResumeTarget,
  isNavigatorOnline,
  rememberStandaloneRoute,
  subscribeNetworkOnline,
  type StandaloneResumeTarget,
} from "@/lib/pwa";
import { routeToPath } from "@/lib/videoReturnPath";

const RESUME_AUTO_DISMISS_MS = 8_000;

export function PwaStatusOverlays() {
  const location = useLocation();
  const navigate = useNavigate();
  const { status } = useAuth();
  const toast = useOptionalToast();
  const online = useSyncExternalStore(
    subscribeNetworkOnline,
    isNavigatorOnline,
    () => true
  );
  const wasOfflineRef = useRef(!online);
  const resumeCheckedRef = useRef(false);
  const [resumeTarget, setResumeTarget] = useState<StandaloneResumeTarget | null>(null);

  useEffect(() => {
    if (!online) {
      wasOfflineRef.current = true;
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      toast?.show("网络已恢复", "success");
    }
  }, [online, toast]);

  const currentPath = routeToPath(location);

  useEffect(() => {
    if (status !== "authed") return;
    if (!resumeCheckedRef.current) {
      resumeCheckedRef.current = true;
      const target = consumeStandaloneResumeTarget(currentPath);
      if (target) {
        setResumeTarget(target);
        return;
      }
    }
    if (currentPath !== "/") {
      setResumeTarget(null);
    }
    rememberStandaloneRoute(currentPath);
  }, [currentPath, status]);

  useEffect(() => {
    if (!resumeTarget) return;
    const timer = window.setTimeout(() => setResumeTarget(null), RESUME_AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [resumeTarget]);

  const handleResume = () => {
    if (!resumeTarget) return;
    const targetPath = resumeTarget.path;
    setResumeTarget(null);
    navigate(targetPath);
  };

  return (
    <>
      {!online && (
        <div className="pwa-offline-banner" role="status" aria-live="polite">
          <WifiOff size={15} aria-hidden="true" />
          <span>网络已断开，恢复后将自动重连</span>
        </div>
      )}

      {resumeTarget && (
        <div className="pwa-resume-pill" role="region" aria-label="恢复上次观看">
          <button
            type="button"
            className="pwa-resume-pill__action"
            onClick={handleResume}
          >
            <Play size={14} aria-hidden="true" />
            <span>{resumeTarget.label}</span>
          </button>
          <button
            type="button"
            className="pwa-resume-pill__close"
            aria-label="关闭恢复提示"
            onClick={() => setResumeTarget(null)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
