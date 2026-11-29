import { useEffect, useRef, useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";
import { useOptionalToast } from "@/components/ToastContext";
import { isNavigatorOnline, subscribeNetworkOnline } from "@/lib/pwa";

export function PwaStatusOverlays() {
  const toast = useOptionalToast();
  const online = useSyncExternalStore(
    subscribeNetworkOnline,
    isNavigatorOnline,
    () => true
  );
  const wasOfflineRef = useRef(!online);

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

  if (online) return null;

  return (
    <div className="pwa-offline-banner" role="status" aria-live="polite">
      <WifiOff size={15} aria-hidden="true" />
      <span>网络已断开，恢复后将自动重连</span>
    </div>
  );
}
