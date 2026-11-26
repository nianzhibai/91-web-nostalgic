import { useId } from "react";
import { Select } from "@/components/Select";
import { kindLabel } from "./constants";
import * as api from "../api";

export function CrawlerUploadTargetField({
  value,
  onChange,
  uploadTargets,
  disabled = false,
}: {
  value: string;
  onChange: (v: string) => void;
  uploadTargets: api.AdminDrive[];
  disabled?: boolean;
}) {
  const targetId = useId();

  return (
    <div className="admin-form__row">
      <label htmlFor={targetId}>视频上传目标</label>
      <Select
        id={targetId}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        options={[
          { value: "", label: "本地保存，不上传" },
          ...uploadTargets.map((d) => ({
            value: d.id,
            label: `${kindLabel[d.kind] ?? d.kind} · ${d.name || d.id}`,
          })),
        ]}
      />
    </div>
  );
}
