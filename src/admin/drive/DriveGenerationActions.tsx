import { useToast } from "@/components/ToastContext";
import { Tooltip } from "@/components/Tooltip";
import * as api from "../api";

const GENERATE_LABEL = "生成资源";
const GENERATE_TOOLTIP = "触发生成并重新排队失败任务";

export function DriveGenerationActions({ driveId, onUpdated }: { driveId: string; onUpdated?: () => void }) {
  const { show } = useToast();

  async function generate() {
    try {
      const result = await api.generateDrive(driveId);
      show(result.message, result.state === "started" ? "success" : "info");
      onUpdated?.();
    } catch (error) {
      show(error instanceof Error ? error.message : "触发失败", "error");
    }
  }

  return (
    <Tooltip label={GENERATE_TOOLTIP}>
      <button type="button" className="admin-btn admin-generation-trigger" onClick={() => void generate()}>
        <span>{GENERATE_LABEL}</span>
      </button>
    </Tooltip>
  );
}
