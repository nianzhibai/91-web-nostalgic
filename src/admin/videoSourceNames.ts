import type * as api from "./api";

export const LOCAL_UPLOAD_SOURCE_ID = "local-upload";
export const TELEGRAM_LOCAL_SOURCE_ID = "telegram-local";

type NamedSource = { id: string; name?: string };

export function buildVideoSourceNameMap(
  drives: readonly NamedSource[],
  crawlers: readonly NamedSource[] = []
): Map<string, string> {
  const map = new Map<string, string>();
  for (const drive of drives) {
    map.set(drive.id, drive.name || drive.id);
  }
  for (const crawler of crawlers) {
    map.set(crawler.id, crawler.name || crawler.id);
  }
  map.set(LOCAL_UPLOAD_SOURCE_ID, "本地存储");
  map.set(TELEGRAM_LOCAL_SOURCE_ID, "Telegram");
  return map;
}

export function mergedVideoSourceOptions(
  drives: readonly api.AdminDrive[],
  crawlers: readonly api.AdminCrawler[] = [],
  includeTelegram = false
): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [
    { value: "", label: "全部来源" },
  ];
  for (const drive of drives) {
    if (drive.id === LOCAL_UPLOAD_SOURCE_ID || drive.id === TELEGRAM_LOCAL_SOURCE_ID) {
      continue;
    }
    options.push({ value: drive.id, label: drive.name || drive.id });
  }
  options.push({ value: LOCAL_UPLOAD_SOURCE_ID, label: "本地存储" });
  if (includeTelegram) {
    options.push({ value: TELEGRAM_LOCAL_SOURCE_ID, label: "Telegram" });
  }
  for (const crawler of crawlers) {
    options.push({ value: crawler.id, label: crawler.name || crawler.id });
  }
  return options;
}
