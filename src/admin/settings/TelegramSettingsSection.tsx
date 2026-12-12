import { useState } from "react";
import { Select } from "@/components/Select";
import { TelegramIcon } from "@/components/icons/TelegramIcon";
import { SettingsRow, SettingsSection } from "./SettingsSection";
import type { SettingsDraft, VisualField } from "./configYaml";
import { YTDLP_BOUNDS } from "./ytdlpYaml";
import "@/styles/telegram.css";

const HEIGHT_OPTIONS = [0, 720, 1080, 1440, 2160].map((height) => ({
  value: String(height),
  label: height === 0 ? "不限" : height === 2160 ? "2160p（4K）" : `${height}p`,
}));
const concurrency = YTDLP_BOUNDS.ytdlpConcurrency;
const CONCURRENCY_OPTIONS = Array.from(
  { length: concurrency.max - concurrency.min + 1 },
  (_, i) => ({ value: String(concurrency.min + i), label: `${concurrency.min + i} 个任务` }),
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

  return (
    <div className="admin-telegram-settings" hidden={!active}>
      <SettingsSection
        id="config-telegram"
        index="03"
        icon={<TelegramIcon size={16} />}
        title="Telegram"
        description="管理机器人连接与视频接收"
      >
        <fieldset disabled={disabled || !active}>
          <div className="tg-switch-rows">
            {switchRow("telegramEnabled", "启用 Telegram")}
          </div>
          <section
            className="tg-setting-group"
            aria-labelledby="tg-credentials-title"
          >
            <h3 id="tg-credentials-title">机器人凭据</h3>
            <div className="tg-fields tg-fields--thirds">
              <label>
                API ID
                <input
                  type="number"
                  min="1"
                  max="2147483647"
                  value={draft.telegramApiId || ""}
                  onChange={(e) => onChange("telegramApiId", Number(e.target.value))}
                  placeholder="从 my.telegram.org 获取"
                />
              </label>
              <label>
                API Hash
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft.telegramApiHash}
                  onChange={(e) => onChange("telegramApiHash", e.target.value)}
                  placeholder="32 位 API Hash"
                />
              </label>
              <label>
                Bot Token
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft.telegramBotToken}
                  onChange={(e) => onChange("telegramBotToken", e.target.value)}
                  placeholder="填写 BotFather 提供的 Token"
                />
              </label>
            </div>
          </section>
          <section
            className="tg-setting-group"
            aria-labelledby="tg-connection-title"
          >
            <h3 id="tg-connection-title">连接设置</h3>
            <div className="tg-fields tg-fields--thirds">
              <label>
                Telegram 连接代理（选填）
                <input
                  value={draft.telegramConnectionProxy}
                  onChange={(e) => onChange("telegramConnectionProxy", e.target.value)}
                  placeholder="如 socks5h://127.0.0.1:1080 或 http://127.0.0.1:7890"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
            </div>
          </section>
          <section
            className="tg-setting-group"
            aria-labelledby="tg-access-title"
          >
            <h3 id="tg-access-title">接收设置</h3>
            <div className="tg-fields tg-fields--thirds">
              <label className="tg-field--single-line">
                <span>允许的用户 ID（机器人仅接收指定用户发送的视频）</span>
                <input
                  value={draft.telegramAllowedUserIds}
                  onChange={(e) =>
                    onChange("telegramAllowedUserIds", e.target.value)
                  }
                  placeholder="123456789, 987654321"
                />
              </label>
              <label>
                站点地址（选填）
                <input
                  type="url"
                  value={draft.telegramSiteBaseUrl}
                  onChange={(e) =>
                    onChange("telegramSiteBaseUrl", e.target.value)
                  }
                  placeholder="https://video.example.com"
                />
              </label>
            </div>
          </section>
          <section
            className="tg-setting-group"
            aria-labelledby="tg-download-title"
          >
            <h3 id="tg-download-title">下载设置</h3>
            <div className="tg-fields tg-fields--thirds">
              <label>
                视频与会话目录（选填）
                <input
                  value={draft.telegramStorageDirectory}
                  onChange={(e) => onChange("telegramStorageDirectory", e.target.value)}
                  placeholder="默认使用数据目录下的 telegram/"
                />
              </label>
              <label>
                单个视频下载并发路数
                <input
                  type="number"
                  min="1"
                  max="8"
                  step="1"
                  value={draft.telegramDownloadThreads}
                  onChange={(e) =>
                    onChange("telegramDownloadThreads", Number(e.target.value))
                  }
                />
              </label>
            </div>
            <div className="tg-fields tg-fields--thirds">
              <label>
                文件上限（GiB）
                <input
                  type="number"
                  min="0.01"
                  max="16"
                  step="0.01"
                  value={draft.telegramMaxFileSizeBytes / 1024 ** 3}
                  onChange={(e) =>
                    onChange(
                      "telegramMaxFileSizeBytes",
                      Math.round(Number(e.target.value) * 1024 ** 3),
                    )
                  }
                />
              </label>
              <label>
                待处理任务上限
                <input
                  type="number"
                  min="1"
                  max="10000"
                  value={draft.telegramMaxPendingJobs}
                  onChange={(e) =>
                    onChange("telegramMaxPendingJobs", Number(e.target.value))
                  }
                />
              </label>
              <label>
                获取超时（秒）
                <input
                  type="number"
                  min="30"
                  max="86400"
                  value={draft.telegramFetchTimeoutSeconds}
                  onChange={(e) =>
                    onChange(
                      "telegramFetchTimeoutSeconds",
                      Number(e.target.value),
                    )
                  }
                />
              </label>
            </div>
          </section>
          <section className="tg-setting-group" aria-labelledby="tg-ytdlp-title">
            <h3 id="tg-ytdlp-title">外链解析</h3>
            <div className="tg-switch-rows">
              {switchRow("ytdlpEnabled", "启用 yt-dlp")}
              {switchRow("ytdlpUseSourceThumbnail", "使用原站封面")}
            </div>
            <div className="tg-fields tg-fields--thirds">
              <div className="tg-field">
                <label htmlFor="ytdlp-height">最高分辨率</label>
                <Select
                  id="ytdlp-height"
                  options={heights}
                  value={height}
                  disabled={disabled || !active}
                  onValueChange={(value) => onChange("ytdlpMaxHeight", Number(value))}
                />
              </div>
              <div className="tg-field">
                <label htmlFor="ytdlp-concurrency">同时下载</label>
                <Select
                  id="ytdlp-concurrency"
                  options={CONCURRENCY_OPTIONS}
                  value={String(draft.ytdlpConcurrency)}
                  disabled={disabled || !active}
                  onValueChange={(value) => onChange("ytdlpConcurrency", Number(value))}
                />
              </div>
              <label>
                下载代理
                <input
                  value={draft.ytdlpProxy}
                  onChange={(event) => onChange("ytdlpProxy", event.target.value)}
                  placeholder="留空直连"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              {LIMITS.map((limit) => {
                const { field, label, scale } = limit;
                const invalid = limits.invalid(limit);
                const integer = scale === 1;
                return (
                  <div key={field} className="tg-field">
                    <label htmlFor={field}>{label}</label>
                    <input
                      id={field}
                      type="text"
                      inputMode={integer ? "numeric" : "decimal"}
                      autoComplete="off"
                      value={limits.entries[field] ?? Number((draft[field] / scale).toFixed(3))}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? `${field}-error` : undefined}
                      onChange={(event) => {
                        const text = event.target.value;
                        limits.set(field, text);
                        const value = parseLimit(limit, text);
                        if (value !== null && value !== draft[field]) onChange(field, value);
                      }}
                      onBlur={() => limits.blur(limit)}
                    />
                    {invalid && (
                      <span id={`${field}-error`} className="admin-form__error">
                        {integer ? "请输入正整数" : "请输入有效数字"}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </fieldset>
      </SettingsSection>
    </div>
  );
}
