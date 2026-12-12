import type { Document } from "yaml";
import { parseTelegramUserIDs } from "../telegram/config";
import { readSectionDraft } from "./sectionYaml";

export const TELEGRAM_DEFAULTS = {
  telegramEnabled: false,
  telegramApiId: 0,
  telegramApiHash: "",
  telegramBotToken: "",
  telegramConnectionProxy: "",
  telegramStorageDirectory: "",
  telegramAllowedUserIds: "",
  telegramSiteBaseUrl: "",
  telegramMaxFileSizeBytes: 4 * 1024 ** 3,
  telegramDownloadThreads: 6,
  telegramMaxPendingJobs: 100,
  telegramFetchTimeoutSeconds: 1800,
  telegramUploadDriveId: "",
  telegramUploadDirectory: "Telegram",
  telegramUploadProxy: "",
};

export type TelegramDraft = typeof TELEGRAM_DEFAULTS;
export type TelegramField = keyof TelegramDraft;

export const TELEGRAM_YAML_KEYS: Record<TelegramField, string> = {
  telegramEnabled: "enabled",
  telegramApiId: "api_id",
  telegramApiHash: "api_hash",
  telegramBotToken: "bot_token",
  telegramConnectionProxy: "connection_proxy",
  telegramStorageDirectory: "storage_directory",
  telegramAllowedUserIds: "allowed_user_ids",
  telegramSiteBaseUrl: "site_base_url",
  telegramMaxFileSizeBytes: "max_file_size_bytes",
  telegramDownloadThreads: "download_threads",
  telegramMaxPendingJobs: "max_pending_jobs",
  telegramFetchTimeoutSeconds: "fetch_timeout_seconds",
  telegramUploadDriveId: "upload_drive_id",
  telegramUploadDirectory: "upload_directory",
  telegramUploadProxy: "upload_proxy",
};
export const TELEGRAM_FIELDS = Object.keys(
  TELEGRAM_YAML_KEYS,
) as TelegramField[];

export function telegramDraftFromDocument(document: Document): TelegramDraft {
  return readSectionDraft(document, "telegram", TELEGRAM_DEFAULTS, TELEGRAM_YAML_KEYS, (field, value) => {
    if (field !== "telegramAllowedUserIds") return undefined;
    if (
      !Array.isArray(value) ||
      value.some((id) => !Number.isSafeInteger(id) || id <= 0)
    ) {
      throw new Error("telegram.allowed_user_ids 必须是正整数 ID 列表");
    }
    return [...new Set(value)].join(", ");
  });
}

export function telegramFieldValue(draft: TelegramDraft, field: TelegramField) {
  return field === "telegramAllowedUserIds"
    ? parseTelegramUserIDs(draft[field])
    : draft[field];
}
