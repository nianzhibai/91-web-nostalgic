import type { Document } from "yaml";
import { readSectionDraft } from "./sectionYaml";

// Defaults and bounds mirror backend/internal/config/ytdlp.go; keep in sync.
// Only the common fields are visual; paths, format and impersonation stay in
// the source editor.
export const YTDLP_DEFAULTS = {
  ytdlpEnabled: false,
  ytdlpProxy: "",
  ytdlpMaxHeight: 1080,
  ytdlpMaxFileSizeBytes: 4 * 1024 ** 3,
  ytdlpMaxDurationSeconds: 14400,
  ytdlpMaxPlaylistItems: 10,
  ytdlpConcurrency: 1,
  ytdlpUseSourceThumbnail: true,
};

export const YTDLP_BOUNDS = {
  ytdlpMaxHeight: { min: 0, max: 8640 },
  ytdlpMaxFileSizeBytes: { min: 1, max: 16 * 1024 ** 3 },
  ytdlpMaxDurationSeconds: { min: 60, max: 86400 },
  ytdlpMaxPlaylistItems: { min: 1, max: 50 },
  ytdlpConcurrency: { min: 1, max: 3 },
};

export type YTDLPDraft = typeof YTDLP_DEFAULTS;
export type YTDLPField = keyof YTDLPDraft;

export const YTDLP_YAML_KEYS: Record<YTDLPField, string> = {
  ytdlpEnabled: "enabled",
  ytdlpProxy: "proxy",
  ytdlpMaxHeight: "max_height",
  ytdlpMaxFileSizeBytes: "max_file_size_bytes",
  ytdlpMaxDurationSeconds: "max_duration",
  ytdlpMaxPlaylistItems: "max_playlist_items",
  ytdlpConcurrency: "concurrency",
  ytdlpUseSourceThumbnail: "use_source_thumbnail",
};
export const YTDLP_FIELDS = Object.keys(YTDLP_YAML_KEYS) as YTDLPField[];

export function ytdlpDraftFromDocument(document: Document): YTDLPDraft {
  return readSectionDraft(document, "ytdlp", YTDLP_DEFAULTS, YTDLP_YAML_KEYS, (field, value, key) => {
    if (!(field in YTDLP_BOUNDS)) return undefined;
    if (typeof value !== "number" || !Number.isSafeInteger(value)) {
      throw new Error(`ytdlp.${key} 必须为整数`);
    }
    // Zero means unlimited for height and uses the backend default for other limits.
    if (value === 0 && field !== "ytdlpMaxHeight") return YTDLP_DEFAULTS[field];
    const { min, max } = YTDLP_BOUNDS[field as keyof typeof YTDLP_BOUNDS];
    if (value < min || value > max) {
      throw new Error(`ytdlp.${key} 必须在 ${min} 到 ${max} 之间`);
    }
    return value;
  });
}
