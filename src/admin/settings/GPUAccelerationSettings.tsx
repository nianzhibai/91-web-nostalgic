import { useEffect, useRef, useState } from "react";
import * as api from "../api";
import { SettingsRow } from "./SettingsSection";
import { Tooltip } from "@/components/Tooltip";

type Props = {
  enabled: boolean;
  disabled: boolean;
  onChange: (enabled: boolean) => void;
};

function shortGPUName(name: string) {
  const model = name.match(/\[([^\]]*(?:Graphics|Radeon|RTX|RX|Arc|Iris|UHD)[^\]]*)\]/i)?.[1] ?? name;
  const compact = model
    .replace(/\((?:R|TM)\)|[®™]/gi, "")
    .replace(/^(?:NVIDIA\s+|Intel(?:\s+Corporation)?\s+|AMD\s+|Rockchip\s+)/i, "")
    .replace(/^(?:GeForce|Radeon)\s+/i, "")
    .replace(/\s*\b(?:Laptop GPU|Laptop|Graphics)\b/gi, "")
    .trim();
  return compact && compact !== "GPU" && compact !== "VPU" ? compact : name;
}

export function GPUAccelerationSettings({ enabled, disabled, onChange }: Props) {
  const [status, setStatus] = useState<api.GPUStatus | null>(null);
  const [checking, setChecking] = useState(false);
  // Why the last explicit probe could not enable acceleration.
  const [probeError, setProbeError] = useState("");
  const probeRequest = useRef<AbortController | null>(null);
  const requestSequence = useRef(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      if (probeRequest.current) return;
      const sequence = ++requestSequence.current;
      void api.getGPUStatus(controller.signal).then((next) => {
        if (!controller.signal.aborted && sequence === requestSequence.current) setStatus(next);
      }).catch(() => {
        // Background refreshes are best-effort; only explicit probes report errors.
      });
    };
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    return () => {
      controller.abort();
      probeRequest.current?.abort();
      window.clearInterval(timer);
    };
  }, []);

  async function enableGPU() {
    if (checking || disabled) return;
    const controller = new AbortController();
    probeRequest.current = controller;
    ++requestSequence.current;
    setChecking(true);
    setProbeError("");
    try {
      const next = await api.probeGPU(controller.signal);
      if (controller.signal.aborted) return;
      setStatus(next);
      if (next.available) {
        onChangeRef.current(true);
      } else {
        setProbeError("未检测到可用的加速硬件");
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setProbeError(cause instanceof Error ? cause.message : "硬件加速检测失败");
      }
    } finally {
      if (!controller.signal.aborted) {
        setChecking(false);
        probeRequest.current = null;
      }
    }
  }

  const gpuName = enabled && status?.available ? status.name?.trim() || "" : "";
  const failed = !checking && !enabled && Boolean(probeError);
  const detail = checking ? "检测中" : failed ? probeError : shortGPUName(gpuName);
  const detailTitle = checking ? undefined : (failed ? probeError : gpuName) || undefined;

  return (
    <div className="admin-config-gpu">
      <SettingsRow
        label={
          <span className="admin-config-gpu__label">
            <span id="generation-gpu-label">硬件加速</span>
            <Tooltip label={detailTitle}>
              <span
                id="generation-gpu-detail"
                className={`admin-config-gpu__detail${failed ? " is-error" : ""}`}
                role="status"
                aria-live="polite"
              >
                {detail}
              </span>
            </Tooltip>
          </span>
        }
        layout="inline"
      >
        <div className="admin-config-control admin-config-control--switch">
          <button
            id="generation-gpu-toggle"
            type="button"
            className={`toggle-switch ${enabled ? "is-on" : ""}`}
            role="switch"
            aria-checked={enabled}
            aria-labelledby="generation-gpu-label"
            aria-describedby={detail ? "generation-gpu-detail" : undefined}
            disabled={disabled || checking}
            onClick={() => enabled ? onChange(false) : void enableGPU()}
          >
            <span className="toggle-switch__dot" />
          </button>
        </div>
      </SettingsRow>
    </div>
  );
}
