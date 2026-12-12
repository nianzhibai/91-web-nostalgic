import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Select } from "@/components/Select";
import { TelegramIcon } from "@/components/icons/TelegramIcon";
import { SettingsRow, SettingsSection } from "./SettingsSection";
import type { SettingsDraft, VisualField } from "./configYaml";
import { YTDLP_BOUNDS } from "./ytdlpYaml";
import "@/styles/telegram.css";

const HEIGHT_OPTIONS = [0, 720, 1080, 1440, 2160].map((height) => ({
  value: String(height),
  label: height === 0 ? "不限" : `${height}p`,
}));
const concurrency = YTDLP_BOUNDS.ytdlpConcurrency;
const CONCURRENCY_OPTIONS = Array.from(
  { length: concurrency.max - concurrency.min + 1 },
  (_, i) => ({ value: String(concurrency.min + i), label: String(concurrency.min + i) }),
);

const LIMITS = [
  { field: "ytdlpMaxFileSizeBytes", label: "文件上限（GiB）", scale: 1024 ** 3 },
  { field: "ytdlpMaxDurationSeconds", label: "时长上限（分钟）", scale: 60 },
  { field: "ytdlpMaxPlaylistItems", label: "合集展开上限", scale: 1 },
] as const;
type Limit = (typeof LIMITS)[number];
type LimitField = Limit["field"];

function parseLimit({ field, scale }: Limit, text: string) {
  const pattern = scale === 1 ? /^\d+$/ : /^(?:\d+\.?\d*|\.\d+)$/;
  const value = Number(text);
  if (!pattern.test(text.trim()) || !Number.isFinite(value)) return null;
  const { min, max } = YTDLP_BOUNDS[field];
  // Like the Telegram size control, use 0.01 GiB as the smallest visual limit.
  const lowerBound = field === "ytdlpMaxFileSizeBytes" ? Math.round(0.01 * scale) : min;
  return Math.max(lowerBound, Math.min(max, Math.round(value * scale)));
}

// Keep intermediate text (e.g. "1.") editable without putting it in config.yaml.
export function useYTDLPLimitInputs() {
  const [entries, setEntries] = useState<Partial<Record<LimitField, string>>>({});
  function invalid(limit: Limit) {
    const text = entries[limit.field];
    return text !== undefined && parseLimit(limit, text) === null;
  }
  return {
    entries,
    invalid,
    hasError: LIMITS.some(invalid),
    reset: () => setEntries({}),
    set(field: LimitField, text: string) {
      setEntries((previous) => ({ ...previous, [field]: text }));
    },
    blur(limit: Limit) {
      if (invalid(limit)) return;
      setEntries((previous) => {
        const next = { ...previous };
        delete next[limit.field];
        return next;
      });
    },
  };
}

type TextField =
  | "telegramApiHash"
  | "telegramBotToken"
  | "telegramConnectionProxy"
  | "telegramAllowedUserIds"
  | "telegramSiteBaseUrl"
  | "telegramStorageDirectory"
  | "ytdlpProxy";

type Props = {
  active: boolean;
  disabled: boolean;
  draft: SettingsDraft;
  limits: ReturnType<typeof useYTDLPLimitInputs>;
  onChange: <Field extends VisualField>(
    field: Field,
    value: SettingsDraft[Field],
  ) => void;
};

export function TelegramSettingsSection({
  active,
  disabled,
  draft,
  limits,
  onChange,
}: Props) {
  const controlDisabled = disabled || !active;
  const height = String(draft.ytdlpMaxHeight);
  const heights = HEIGHT_OPTIONS.some((option) => option.value === height)
    ? HEIGHT_OPTIONS
    : [...HEIGHT_OPTIONS, { value: height, label: `${height}p` }];

  function switchRow(field: "telegramEnabled" | "ytdlpEnabled" | "ytdlpUseSourceThumbnail", label: string) {
    return (
      <SettingsRow label={label} htmlFor={field} layout="inline">
        <div className="admin-config-control admin-config-control--switch">
          <button
            id={field}
            type="button"
            className={`toggle-switch ${draft[field] ? "is-on" : ""}`}
            role="switch"
            aria-checked={draft[field]}
            onClick={() => onChange(field, !draft[field])}
          >
            <span className="toggle-switch__dot" />
          </button>
        </div>
      </SettingsRow>
    );
  }

  // Free-form values get a full-width input under the label.
  function textRow(
    field: TextField,
    label: string,
    input: InputHTMLAttributes<HTMLInputElement> = {},
  ) {
    return (
      <SettingsRow label={label} htmlFor={field}>
        <input
          id={field}
          className="tg-config-input"
          autoComplete="off"
          spellCheck={false}
          {...input}
          value={draft[field]}
          onChange={(event) => onChange(field, event.target.value)}
        />
      </SettingsRow>
    );
  }

  // Short numbers sit beside the label, like the switches and other settings rows.
  function numberRow(
    id: string,
    label: string,
    input: InputHTMLAttributes<HTMLInputElement>,
    error?: string,
  ) {
    return (
      <SettingsRow key={id} label={label} htmlFor={id} layout="inline">
        <div className="admin-config-control admin-config-control--picker">
          <div className={`admin-config-number-field tg-config-number${error ? " is-invalid" : ""}`}>
            <input
              id={id}
              autoComplete="off"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-error` : undefined}
              {...input}
            />
          </div>
          {error && <span id={`${id}-error`} className="is-error">{error}</span>}
        </div>
      </SettingsRow>
    );
  }

  function selectRow(
    id: string,
    label: string,
    options: { value: string; label: string }[],
    value: string,
    onValueChange: (value: string) => void,
    className: string,
  ) {
    return (
      <SettingsRow label={label} htmlFor={id} layout="inline">
        <div className="admin-config-control admin-config-control--picker">
          <Select
            id={id}
            size="sm"
            className={`admin-config-select ${className}`}
            options={options}
            value={value}
            disabled={controlDisabled}
            onValueChange={onValueChange}
          />
        </div>
      </SettingsRow>
    );
  }

  // Each grid starts on a new line, so a group can keep related rows together.
  function group(id: string, title: string, ...grids: ReactNode[]) {
    return (
      <section className="tg-setting-group" aria-labelledby={id}>
        <h3 id={id}>{title}</h3>
        {grids.map((grid, index) => <div key={index} className="tg-config-grid">{grid}</div>)}
      </section>
    );
  }

  return (
    <div className="admin-telegram-settings" hidden={!active}>
      <SettingsSection
        id="config-telegram"
        index="03"
        icon={<TelegramIcon size={16} />}
        title="Telegram"
        description="管理机器人连接与视频接收"
      >
        <fieldset disabled={controlDisabled}>
          <div className="tg-config-grid">
            {switchRow("telegramEnabled", "启用 Telegram")}
          </div>
          {group("tg-credentials-title", "机器人凭据", <>
            <SettingsRow label="API ID" htmlFor="telegramApiId">
              <input
                id="telegramApiId"
                className="tg-config-input"
                type="number"
                min="1"
                max="2147483647"
                value={draft.telegramApiId || ""}
                onChange={(e) => onChange("telegramApiId", Number(e.target.value))}
                placeholder="从 my.telegram.org 获取"
              />
            </SettingsRow>
            {textRow("telegramApiHash", "API Hash", { placeholder: "32 位 API Hash" })}
            {textRow("telegramBotToken", "Bot Token", { placeholder: "填写 BotFather 提供的 Token" })}
          </>)}
          {group("tg-connection-title", "连接设置", <>
            {textRow("telegramConnectionProxy", "Telegram 连接代理（留空直连）")}
          </>)}
          {group("tg-access-title", "接收设置", <>
            {textRow("telegramAllowedUserIds", "允许的用户 ID", { placeholder: "123456789, 987654321" })}
            {textRow("telegramSiteBaseUrl", "站点地址（选填）", {
              type: "url",
              placeholder: "https://video.example.com",
            })}
          </>)}
          {group("tg-download-title", "下载设置", <>
            {textRow("telegramStorageDirectory", "视频与会话目录（选填）", {
              placeholder: "默认使用数据目录下的 telegram/",
            })}
            {numberRow("telegramDownloadThreads", "单个视频下载并发路数", {
              type: "number",
              min: 1,
              max: 8,
              step: 1,
              value: draft.telegramDownloadThreads,
              onChange: (e) => onChange("telegramDownloadThreads", Number(e.target.value)),
            })}
            {numberRow("telegramMaxFileSizeBytes", "文件上限（GiB）", {
              type: "number",
              min: 0.01,
              max: 16,
              step: 0.01,
              value: draft.telegramMaxFileSizeBytes / 1024 ** 3,
              onChange: (e) =>
                onChange("telegramMaxFileSizeBytes", Math.round(Number(e.target.value) * 1024 ** 3)),
            })}
            {numberRow("telegramMaxPendingJobs", "待处理任务上限", {
              type: "number",
              min: 1,
              max: 10000,
              value: draft.telegramMaxPendingJobs,
              onChange: (e) => onChange("telegramMaxPendingJobs", Number(e.target.value)),
            })}
            {numberRow("telegramFetchTimeoutSeconds", "获取超时（秒）", {
              type: "number",
              min: 30,
              max: 86400,
              value: draft.telegramFetchTimeoutSeconds,
              onChange: (e) => onChange("telegramFetchTimeoutSeconds", Number(e.target.value)),
            })}
          </>)}
          {group("tg-ytdlp-title", "外链解析", <>
            {switchRow("ytdlpEnabled", "启用 yt-dlp")}
            {switchRow("ytdlpUseSourceThumbnail", "使用原站封面")}
          </>, <>
            {textRow("ytdlpProxy", "下载代理（留空直连）")}
            {selectRow(
              "ytdlp-height",
              "最高分辨率",
              heights,
              height,
              (value) => onChange("ytdlpMaxHeight", Number(value)),
              "tg-config-select--height",
            )}
            {selectRow(
              "ytdlp-concurrency",
              "同时下载数量",
              CONCURRENCY_OPTIONS,
              String(draft.ytdlpConcurrency),
              (value) => onChange("ytdlpConcurrency", Number(value)),
              "admin-config-select--concurrency",
            )}
            {LIMITS.map((limit) => {
              const { field, label, scale } = limit;
              const integer = scale === 1;
              return numberRow(
                field,
                label,
                {
                  type: "text",
                  inputMode: integer ? "numeric" : "decimal",
                  value: limits.entries[field] ?? Number((draft[field] / scale).toFixed(3)),
                  onChange: (event) => {
                    const text = event.target.value;
                    limits.set(field, text);
                    const value = parseLimit(limit, text);
                    if (value !== null && value !== draft[field]) onChange(field, value);
                  },
                  onBlur: () => limits.blur(limit),
                },
                limits.invalid(limit) ? (integer ? "请输入正整数" : "请输入有效数字") : undefined,
              );
            })}
          </>)}
        </fieldset>
      </SettingsSection>
    </div>
  );
}
