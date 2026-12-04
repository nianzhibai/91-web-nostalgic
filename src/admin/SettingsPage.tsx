import {
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Check,
  Clock3,
  Film,
  Loader2,
  Monitor,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
} from "lucide-react";
import { TelegramIcon } from "@/components/icons/TelegramIcon";
import { useSearchParams } from "react-router";
import { TelegramSettingsSection } from "./settings/TelegramSettingsSection";
import { FrontendSettingsSection } from "./settings/FrontendSettingsSection";
import "@/styles/frontend-settings.css";
import * as api from "./api";
import { useToast } from "@/components/ToastContext";
import { Select } from "@/components/Select";
import {
  ConfigSourceWorkspace,
  preloadConfigSourceEditor,
} from "./settings/ConfigSourceWorkspace";
import { useAdminFloatingActionSpace } from "./useAdminFloatingActionSpace";
import { useAdminRouteRevalidation } from "./AdminRouteCache";
import { SettingsRow, SettingsSection } from "./settings/SettingsSection";
import { GPUAccelerationSettings } from "./settings/GPUAccelerationSettings";
import {
  DEFAULT_DRAFT,
  MAX_GENERATION_CONCURRENCY,
  MAX_LOG_MAX_TOTAL_SIZE_MB,
  MIN_GENERATION_CONCURRENCY,
  MIN_LOG_MAX_TOTAL_SIZE_MB,
  applyVisualFields,
  changedVisualFields,
  isValidStartTime,
  isValidTimezone,
  parseConfig,
  type SettingsDraft,
  type VisualField,
} from "./settings/configYaml";
import { Tooltip } from "@/components/Tooltip";

type ConfigDiffModalModule = {
  default: typeof import("./settings/ConfigDiffModal").ConfigDiffModal;
};

let configDiffModalRequest: Promise<ConfigDiffModalModule> | undefined;

function loadConfigDiffModal(): Promise<ConfigDiffModalModule> {
  configDiffModalRequest ??= import("./settings/ConfigDiffModal")
    .then((module) => ({ default: module.ConfigDiffModal }))
    .catch((error: unknown) => {
      configDiffModalRequest = undefined;
      throw error;
    });
  return configDiffModalRequest;
}

const LazyConfigDiffModal = lazy(loadConfigDiffModal);

type LoadedConfig = {
  content: string;
  version: string;
  visual: SettingsDraft;
};

type PendingSave = {
  before: string;
  after: string;
  version: string;
};

type EditorTab = "visual" | "source";
type SectionID =
  | "config-automation"
  | "config-preview"
  | "config-telegram"
  | "config-frontend"
  | "config-other";

const NIGHTLY_TIMEZONE_OPTIONS = [
  { value: "Asia/Shanghai", label: "Shanghai" },
  { value: "Asia/Tokyo", label: "Tokyo" },
  { value: "Asia/Singapore", label: "Singapore" },
  { value: "Europe/London", label: "London" },
  { value: "America/New_York", label: "New York" },
  { value: "America/Los_Angeles", label: "Los Angeles" },
  { value: "Etc/UTC", label: "UTC" },
] as const;

function parseLogMaxTotalSizeInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (
    !Number.isInteger(value) ||
    value < MIN_LOG_MAX_TOTAL_SIZE_MB ||
    value > MAX_LOG_MAX_TOTAL_SIZE_MB
  ) {
    return null;
  }
  return value;
}

const GENERATION_CONCURRENCY_OPTIONS = Array.from(
  { length: MAX_GENERATION_CONCURRENCY - MIN_GENERATION_CONCURRENCY + 1 },
  (_, index) => {
    const value = String(MIN_GENERATION_CONCURRENCY + index);
    return { value, label: value };
  }
);
const CONFIG_FIELD_COUNT = Object.keys(DEFAULT_DRAFT).length;

const SECTION_META: Array<{
  id: SectionID;
  title: string;
  icon: (props: { size?: number }) => ReactNode;
}> = [
  {
    id: "config-automation",
    title: "定时任务",
    icon: Clock3,
  },
  {
    id: "config-preview",
    title: "媒体生成",
    icon: Film,
  },
  {
    id: "config-telegram",
    title: "Telegram",
    icon: TelegramIcon,
  },
  { id: "config-frontend", title: "前端配置", icon: Monitor },
  { id: "config-other", title: "其他配置", icon: Settings2 },
];

type ConfigPageMetaProps = {
  statusClass: string;
  statusText: string;
};

function ConfigPageMeta({ statusClass, statusText }: ConfigPageMetaProps) {
  return (
    <p className="admin-config-meta">
      <span>{CONFIG_FIELD_COUNT} 项常用配置</span>
      <span className="admin-config-meta__separator" aria-hidden="true">
        ·
      </span>
      <Tooltip label={statusText} overflowOnly>
        <span className={`admin-config-meta__status ${statusClass}`}>
          {statusText}
        </span>
      </Tooltip>
    </p>
  );
}

function SettingsNavigation({ activeSection, setActiveSection }: {
  activeSection: SectionID;
  setActiveSection: (section: SectionID) => void;
}) {
  const sectionNavRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = sectionNavRef.current;
    if (!nav) return;
    const keepSelectedTabVisible = () => {
      const selected = nav.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!selected) return;
      const navRect = nav.getBoundingClientRect();
      const tabRect = selected.getBoundingClientRect();
      if (tabRect.left < navRect.left) nav.scrollLeft += tabRect.left - navRect.left;
      else if (tabRect.right > navRect.right) nav.scrollLeft += tabRect.right - navRect.right;
    };
    keepSelectedTabVisible();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(keepSelectedTabVisible);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [activeSection]);

  return (
    <nav
      ref={sectionNavRef}
      className="admin-config-section-nav"
      role="tablist"
      aria-label="配置分组"
    >
      {SECTION_META.map((section) => {
        const Icon = section.icon;
        return (
          <button
            key={section.id}
            id={`${section.id}-tab`}
            type="button"
            role="tab"
            aria-selected={activeSection === section.id}
            aria-controls={section.id}
            className={activeSection === section.id ? "is-active" : ""}
            onClick={() => setActiveSection(section.id)}
          >
            <span className="admin-config-section-nav__icon" aria-hidden="true">
              <Icon size={15} />
            </span>
            <span className="admin-config-section-nav__label">{section.title}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function SettingsPage() {
  const floatingActionPageRef = useAdminFloatingActionSpace<HTMLDivElement>();
  const { show } = useToast();
  const [loaded, setLoaded] = useState<LoadedConfig | null>(null);
  const [draft, setDraft] = useState<SettingsDraft>(DEFAULT_DRAFT);
  const [workingYAML, setWorkingYAML] = useState("");
  const [sourceTouched, setSourceTouched] = useState(false);
  const [activeTab, setActiveTab] = useState<EditorTab>("visual");
  const [searchParams, setSearchParams] = useSearchParams();
  const activeSection = SECTION_META.find(
    ({ id }) => id === `config-${searchParams.get("section")}`
  )?.id ?? "config-automation";
  const telegramSelected = activeTab === "visual" && activeSection === "config-telegram";
  const [sourceError, setSourceError] = useState("");
  const [logMaxTotalSizeInput, setLogMaxTotalSizeInput] = useState<string | null>(null);
  const logMaxTotalSizeInputRef = useRef<string | null>(null);
  const [logMaxTotalSizeInvalid, setLogMaxTotalSizeInvalid] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const [saveError, setSaveError] = useState("");

  function resetLogMaxTotalSizeInput() {
    logMaxTotalSizeInputRef.current = null;
    setLogMaxTotalSizeInput(null);
    setLogMaxTotalSizeInvalid(false);
  }

  function handleLogMaxTotalSizeChange(raw: string) {
    logMaxTotalSizeInputRef.current = raw;
    setLogMaxTotalSizeInput(raw);
    const parsed = parseLogMaxTotalSizeInput(raw);
    if (parsed !== null) {
      setLogMaxTotalSizeInvalid(false);
      if (parsed !== draft.logMaxTotalSizeMB) {
        updateVisualField("logMaxTotalSizeMB", parsed);
      }
    } else if (raw.trim() === "") {
      setLogMaxTotalSizeInvalid(false);
    }
  }

  function commitLogMaxTotalSizeInput() {
    const current = logMaxTotalSizeInputRef.current;
    if (current === null) return true;
    if (current.trim() === "") {
      resetLogMaxTotalSizeInput();
      return true;
    }
    const parsed = parseLogMaxTotalSizeInput(current);
    if (parsed === null) {
      setLogMaxTotalSizeInvalid(true);
      return false;
    }
    resetLogMaxTotalSizeInput();
    if (parsed !== draft.logMaxTotalSizeMB) {
      updateVisualField("logMaxTotalSizeMB", parsed);
    }
    return true;
  }

  function setActiveSection(section: SectionID) {
    if (section !== "config-other") {
      resetLogMaxTotalSizeInput();
    }
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set("section", section.replace("config-", ""));
      return next;
    });
  }

  useEffect(() => {
    if (activeSection === "config-telegram") {
      setActiveTab("visual");
    }
  }, [activeSection]);

  const visualDirtyFields = useMemo(
    () => (loaded ? changedVisualFields(loaded.visual, draft) : new Set<VisualField>()),
    [draft, loaded]
  );
  const dirty =
    loaded !== null &&
    (sourceTouched ? workingYAML !== loaded.content : visualDirtyFields.size > 0);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const timeValid = isValidStartTime(draft.nightlyStartTime);
  const timezoneValid = isValidTimezone(draft.nightlyTimezone);
  const generationConcurrencyValid =
    Number.isInteger(draft.generationConcurrency) &&
    draft.generationConcurrency >= MIN_GENERATION_CONCURRENCY &&
    draft.generationConcurrency <= MAX_GENERATION_CONCURRENCY;
  const logMaxTotalSizeValid =
    !logMaxTotalSizeInvalid &&
    Number.isInteger(draft.logMaxTotalSizeMB) &&
    draft.logMaxTotalSizeMB >= MIN_LOG_MAX_TOTAL_SIZE_MB &&
    draft.logMaxTotalSizeMB <= MAX_LOG_MAX_TOTAL_SIZE_MB;
  const timezoneIsBuiltIn = NIGHTLY_TIMEZONE_OPTIONS.some(
    (option) => option.value === draft.nightlyTimezone
  );
  const controlsDisabled = loading || preparing || saving || loaded === null;
  const scheduleControlsDisabled = controlsDisabled || draft.nightlyDisabled;
  const hasConfigError =
    Boolean(sourceError) ||
    !timeValid ||
    !timezoneValid ||
    !generationConcurrencyValid ||
    !logMaxTotalSizeValid;
  const statusClass = loading || saving
    ? "is-busy"
    : hasConfigError
      ? "is-error"
      : dirty
        ? "is-dirty"
        : "is-saved";
  const statusText = loading
    ? "正在同步"
    : hasConfigError
      ? "配置有误"
      : saving
        ? "正在保存"
        : dirty
          ? "有未保存更改"
          : "已同步";

  async function load(silent = false) {
    if (!silent) {
      setLoading(true);
      setLoadError("");
    }
    try {
      const next = await api.getConfigYAML();
      if (silent && dirtyRef.current) return;
      if (silent && logMaxTotalSizeInputRef.current !== null) return;
      try {
        const parsed = parseConfig(next.content);
        const snapshot = { ...next, visual: parsed.draft };
        setLoaded(snapshot);
        setDraft(parsed.draft);
        setWorkingYAML(next.content);
        setSourceTouched(false);
        setSourceError("");
        resetLogMaxTotalSizeInput();
      } catch (parseError) {
        // Keep an externally damaged file editable. The runtime manager still
        // serves its last known-good snapshot while the source editor repairs
        // the bytes currently on disk.
        const message =
          parseError instanceof Error ? parseError.message : "config.yaml 格式无效";
        setLoaded({ ...next, visual: DEFAULT_DRAFT });
        setDraft(DEFAULT_DRAFT);
        setWorkingYAML(next.content);
        setSourceTouched(true);
        setSourceError(message);
        resetLogMaxTotalSizeInput();
        setActiveTab("source");
      }
      setPendingSave(null);
      setLoadError("");
    } catch (error) {
      if (!silent) setLoadError(error instanceof Error ? error.message : "加载配置失败");
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useAdminRouteRevalidation(() => {
    if (logMaxTotalSizeInputRef.current !== null) return;
    if (!dirty) void load(true);
  });

  useEffect(() => {
    if (loading) return;

    const preload = () => {
      void preloadConfigSourceEditor().catch(() => undefined);
    };
    if (typeof window.requestIdleCallback === "function") {
      const idleID = window.requestIdleCallback(preload, { timeout: 1_500 });
      return () => window.cancelIdleCallback(idleID);
    }

    const timeoutID = window.setTimeout(preload, 250);
    return () => window.clearTimeout(timeoutID);
  }, [loading]);

  useEffect(() => {
    if (!dirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [dirty]);

  function candidateForLatest(latest: api.ConfigYAMLDocument) {
    if (!loaded) throw new Error("配置尚未加载");
    if (sourceTouched) return workingYAML;
    return applyVisualFields(latest.content, draft, visualDirtyFields);
  }

  async function prepareSave(event: FormEvent) {
    event.preventDefault();
    if (!commitLogMaxTotalSizeInput()) return;
    if (
      !loaded ||
      !dirty ||
      !timeValid ||
      !timezoneValid ||
      !generationConcurrencyValid ||
      !logMaxTotalSizeValid ||
      sourceError ||
      preparing ||
      saving
    )
      return;
    try {
      parseConfig(workingYAML);
    } catch (error) {
      // The source editor is where a YAML error is shown and fixed.
      setSourceError(error instanceof Error ? error.message : "config.yaml 格式无效");
      setActiveTab("source");
      return;
    }

    setPreparing(true);
    try {
      const [latest] = await Promise.all([
        api.getConfigYAML(),
        loadConfigDiffModal(),
      ]);
      const candidate = candidateForLatest(latest);
      parseConfig(candidate);
      if (candidate === latest.content) {
        show("磁盘配置已经包含这些更改", "info");
        const visual = parseConfig(latest.content).draft;
        setLoaded({ ...latest, visual });
        setWorkingYAML(latest.content);
        setDraft(visual);
        setSourceTouched(false);
        resetLogMaxTotalSizeInput();
        return;
      }
      setSaveError("");
      setPendingSave({
        before: latest.content,
        after: candidate,
        version: latest.version,
      });
    } catch (error) {
      show(error instanceof Error ? error.message : "准备配置差异失败", "error");
    } finally {
      setPreparing(false);
    }
  }

  async function confirmSave() {
    if (!pendingSave || !loaded || preparing || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      // The preview can stay open for an arbitrary amount of time. Re-read
      // before committing so confirmation never authorizes a stale overwrite.
      const latest = await api.getConfigYAML();
      if (latest.version !== pendingSave.version) {
        const rebased = candidateForLatest(latest);
        parseConfig(rebased);
        setPendingSave({ before: latest.content, after: rebased, version: latest.version });
        show("config.yaml 又发生了变化，差异已更新，请重新确认", "info");
        return;
      }

      const response = await api.updateConfigYAML(pendingSave.after, pendingSave.version);
      const visual = parseConfig(pendingSave.after).draft;
      setLoaded({ content: pendingSave.after, version: response.version, visual });
      setWorkingYAML(pendingSave.after);
      setDraft(visual);
      setSourceTouched(false);
      setSourceError("");
      resetLogMaxTotalSizeInput();
      setPendingSave(null);
      // The status reads "已同步" once saved; only a pending restart needs saying.
      if (response.restartRequired) show("配置已保存，部分字段需重启服务后生效", "info");
    } catch (error) {
      if (error instanceof api.ConfigConflictError) {
        try {
          const latest = await api.getConfigYAML();
          const rebased = candidateForLatest(latest);
          setPendingSave({ before: latest.content, after: rebased, version: latest.version });
          show("保存前检测到并发修改，差异已更新，请重新确认", "info");
        } catch (refreshError) {
          setSaveError(refreshError instanceof Error ? refreshError.message : "刷新配置失败");
        }
      } else {
        setSaveError(error instanceof Error ? error.message : "保存配置失败");
      }
    } finally {
      setSaving(false);
    }
  }

  function resetDraft() {
    if (!loaded || preparing || saving) return;
    setWorkingYAML(loaded.content);
    resetLogMaxTotalSizeInput();
    try {
      const parsed = parseConfig(loaded.content);
      setDraft(parsed.draft);
      setSourceTouched(false);
      setSourceError("");
    } catch (error) {
      setDraft(DEFAULT_DRAFT);
      setSourceTouched(true);
      setSourceError(error instanceof Error ? error.message : "config.yaml 格式无效");
      setActiveTab("source");
    }
  }

  function handleTabChange(nextTab: EditorTab) {
    if (nextTab === activeTab || preparing || saving) return;
    if (nextTab === "source") {
      resetLogMaxTotalSizeInput();
    }
    if (nextTab === "visual") {
      try {
        const parsed = parseConfig(workingYAML);
        setDraft(parsed.draft);
        setSourceError("");
      } catch (error) {
        setSourceError(error instanceof Error ? error.message : "config.yaml 格式无效");
        return;
      }
    }
    setActiveTab(nextTab);
  }

  function handleSourceChange(value: string) {
    setWorkingYAML(value);
    setSourceTouched(true);
    try {
      const parsed = parseConfig(value);
      setDraft(parsed.draft);
      setSourceError("");
    } catch (error) {
      setSourceError(error instanceof Error ? error.message : "config.yaml 格式无效");
    }
  }

  function updateVisualField<Field extends VisualField>(field: Field, value: SettingsDraft[Field]) {
    const next = { ...draft, [field]: value };
    try {
      if (loaded && !sourceTouched && changedVisualFields(loaded.visual, next).size === 0) {
        setDraft(next);
        setWorkingYAML(loaded.content);
        setSourceError("");
        return;
      }
      const nextYAML = applyVisualFields(workingYAML, next, new Set<VisualField>([field]));
      setDraft(next);
      setWorkingYAML(nextYAML);
      setSourceError("");
    } catch (error) {
      show(error instanceof Error ? error.message : "更新配置失败", "error");
    }
  }

  if (!loading && (loadError || !loaded)) {
    return (
      <>
        <div ref={floatingActionPageRef} className="admin-page admin-config-page">
          <header className="admin-config-header admin-config-header--standalone">
            <ConfigPageMeta statusClass="is-error" statusText="同步失败" />
          </header>
          <SettingsNavigation activeSection={activeSection} setActiveSection={setActiveSection} />
          <div className="admin-config-page--error">
            <SlidersHorizontal size={26} aria-hidden="true" />
            <strong>配置加载失败</strong>
            <span>{loadError || "暂时无法读取 config.yaml"}</span>
            <button type="button" className="admin-btn is-primary" onClick={() => void load()}>
              重新加载
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div
        ref={floatingActionPageRef}
        className="admin-page admin-page--with-floating-actions admin-config-page"
        aria-busy={loading}
      >
        <header className="admin-config-header">
          <ConfigPageMeta statusClass={statusClass} statusText={statusText} />
          <div
            className="admin-config-mode-switch"
            role="group"
            aria-label="配置编辑模式"
          >
            {/* Invalid YAML has no visual form; the source editor shows why. */}
            <button
              type="button"
              aria-pressed={activeTab === "visual"}
              className={activeTab === "visual" ? "is-active" : ""}
              disabled={loading || preparing || saving || Boolean(sourceError)}
              onClick={() => handleTabChange("visual")}
            >
              可视化编辑
            </button>
            <button
              type="button"
              aria-pressed={activeTab === "source"}
              className={activeTab === "source" ? "is-active" : ""}
              disabled={loading || preparing || saving}
              onClick={() => handleTabChange("source")}
            >
              源码编辑
            </button>
          </div>
        </header>

        <SettingsNavigation activeSection={activeSection} setActiveSection={setActiveSection} />
        <div className="admin-config-visual" hidden={activeTab !== "visual"}>
          <div className="admin-config-sections">
            <form id="config-visual-form" onSubmit={prepareSave}>
              {activeSection === "config-automation" && (
                <SettingsSection
                  id="config-automation"
                  index="01"
                  icon={<Clock3 size={16} />}
                  title="定时任务"
                  description="控制每日扫盘和库内视频维护"
                >
                  <div className="admin-config-schedule-row">
                    <SettingsRow
                      label="启动时间"
                      htmlFor="nightly-start-time"
                      layout="inline"
                    >
                      <div className="admin-config-control admin-config-control--picker">
                        <div
                          className={`admin-config-picker-field admin-config-picker-field--time${
                            !timeValid ? " is-invalid" : ""
                          }${scheduleControlsDisabled ? " is-disabled" : ""}`}
                        >
                          <span
                            className="admin-config-picker-field__value admin-config-picker-field__value--time"
                            aria-hidden="true"
                          >
                            {draft.nightlyStartTime || "--:--"}
                          </span>
                          <input
                            id="nightly-start-time"
                            type="time"
                            step={60}
                            value={draft.nightlyStartTime}
                            disabled={scheduleControlsDisabled}
                            aria-invalid={!timeValid}
                            aria-describedby={!timeValid ? "nightly-start-time-hint" : undefined}
                            onClick={(event) => {
                              try {
                                event.currentTarget.showPicker();
                              } catch {
                                // The input's native click behavior remains the fallback.
                              }
                            }}
                            onChange={(event) =>
                              updateVisualField("nightlyStartTime", event.target.value)
                            }
                          />
                        </div>
                        {!timeValid && (
                          <span id="nightly-start-time-hint" className="is-error">
                            请选择有效时间
                          </span>
                        )}
                      </div>
                    </SettingsRow>
                    <SettingsRow
                      label="时区配置"
                      htmlFor="nightly-timezone"
                      layout="inline"
                    >
                      <div className="admin-config-control admin-config-control--picker">
                        <Select
                          id="nightly-timezone"
                          size="sm"
                          className="admin-config-select admin-config-select--timezone"
                          value={draft.nightlyTimezone}
                          disabled={scheduleControlsDisabled}
                          aria-invalid={!timezoneValid}
                          aria-describedby={!timezoneValid ? "nightly-timezone-hint" : undefined}
                          onValueChange={(timezone) => updateVisualField("nightlyTimezone", timezone)}
                          options={[
                            // Keep a timezone written in the YAML source visible and selectable.
                            ...(timezoneIsBuiltIn
                              ? []
                              : [{ value: draft.nightlyTimezone, label: draft.nightlyTimezone || "无效时区" }]),
                            ...NIGHTLY_TIMEZONE_OPTIONS,
                          ]}
                        />
                        {!timezoneValid && (
                          <span id="nightly-timezone-hint" className="is-error">
                            请输入有效的 IANA 时区名
                          </span>
                        )}
                      </div>
                    </SettingsRow>
                  </div>
                  <SettingsRow
                    label="定时任务"
                    labelID="nightly-enabled-label"
                    layout="inline"
                  >
                    <div className="admin-config-control admin-config-control--switch">
                      <button
                        id="nightly-enabled-toggle"
                        type="button"
                        className={`toggle-switch ${!draft.nightlyDisabled ? "is-on" : ""}`}
                        role="switch"
                        aria-checked={!draft.nightlyDisabled}
                        aria-labelledby="nightly-enabled-label"
                        disabled={controlsDisabled}
                        onClick={() =>
                          updateVisualField("nightlyDisabled", !draft.nightlyDisabled)
                        }
                      >
                        <span className="toggle-switch__dot" />
                      </button>
                    </div>
                  </SettingsRow>
                </SettingsSection>
              )}
              {activeSection === "config-preview" && (
                <SettingsSection
                  id="config-preview"
                  index="02"
                  icon={<Film size={16} />}
                  title="媒体生成"
                  description="控制视频资源生成并发"
                >
                  <SettingsRow
                    label="生成并发"
                    htmlFor="generationConcurrency"
                    layout="inline"
                  >
                    <div className="admin-config-control admin-config-control--picker">
                      <Select
                        id="generationConcurrency"
                        size="sm"
                        className="admin-config-select admin-config-select--concurrency"
                        value={String(draft.generationConcurrency)}
                        disabled={controlsDisabled}
                        aria-invalid={!generationConcurrencyValid}
                        placeholder={String(draft.generationConcurrency)}
                        onValueChange={(concurrency) =>
                          updateVisualField("generationConcurrency", Number(concurrency))
                        }
                        options={GENERATION_CONCURRENCY_OPTIONS}
                      />
                    </div>
                  </SettingsRow>
                  <SettingsRow
                    label="预览视频"
                    labelID="preview-enabled-label"
                    layout="inline"
                  >
                    <div className="admin-config-control admin-config-control--switch">
                      <button
                        id="preview-enabled-toggle"
                        type="button"
                        className={`toggle-switch ${draft.previewEnabled ? "is-on" : ""}`}
                        role="switch"
                        aria-checked={draft.previewEnabled}
                        aria-labelledby="preview-enabled-label"
                        disabled={controlsDisabled}
                        onClick={() =>
                          updateVisualField("previewEnabled", !draft.previewEnabled)
                        }
                      >
                        <span className="toggle-switch__dot" />
                      </button>
                    </div>
                  </SettingsRow>
                  <GPUAccelerationSettings
                    enabled={draft.useGPU}
                    disabled={controlsDisabled}
                    onChange={(enabled) => updateVisualField("useGPU", enabled)}
                  />
                </SettingsSection>
              )}
              {activeSection === "config-frontend" && (
                <FrontendSettingsSection />
              )}
              <TelegramSettingsSection active={telegramSelected} disabled={controlsDisabled} draft={draft} onChange={updateVisualField} />
              {activeSection === "config-other" && (
                <SettingsSection
                  id="config-other"
                  index="05"
                  icon={<Settings2 size={16} />}
                  title="其他配置"
                  description="其他全局配置"
                >
                  <SettingsRow
                    label="搜索匹配目录"
                    labelID="search-match-directory-label"
                    layout="inline"
                  >
                    <div className="admin-config-control admin-config-control--switch">
                      <button
                        id="search-match-directory-toggle"
                        type="button"
                        className={`toggle-switch ${draft.searchMatchDirectory ? "is-on" : ""}`}
                        role="switch"
                        aria-checked={draft.searchMatchDirectory}
                        aria-labelledby="search-match-directory-label"
                        disabled={controlsDisabled}
                        onClick={() =>
                          updateVisualField("searchMatchDirectory", !draft.searchMatchDirectory)
                        }
                      >
                        <span className="toggle-switch__dot" />
                      </button>
                    </div>
                  </SettingsRow>
                  <SettingsRow
                    label="日志大小上限"
                    htmlFor="log-max-total-size-mb"
                    layout="inline"
                  >
                    <div className="admin-config-control admin-config-control--picker">
                      <div
                        className={`admin-config-number-field${
                          !logMaxTotalSizeValid ? " is-invalid" : ""
                        }${controlsDisabled ? " is-disabled" : ""}`}
                      >
                        <input
                          id="log-max-total-size-mb"
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          spellCheck={false}
                          value={logMaxTotalSizeInput ?? String(draft.logMaxTotalSizeMB)}
                          disabled={controlsDisabled}
                          aria-invalid={!logMaxTotalSizeValid}
                          aria-describedby={!logMaxTotalSizeValid ? "log-max-total-size-mb-hint" : undefined}
                          onChange={(event) => handleLogMaxTotalSizeChange(event.target.value)}
                          onBlur={() => {
                            commitLogMaxTotalSizeInput();
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" && !commitLogMaxTotalSizeInput()) {
                              event.preventDefault();
                            }
                          }}
                        />
                        <span className="admin-config-number-field__unit" aria-hidden="true">
                          MB
                        </span>
                      </div>
                      {!logMaxTotalSizeValid && (
                        <span id="log-max-total-size-mb-hint" className="is-error">
                          请输入 {MIN_LOG_MAX_TOTAL_SIZE_MB}-{MAX_LOG_MAX_TOTAL_SIZE_MB} 的整数
                        </span>
                      )}
                    </div>
                  </SettingsRow>
                </SettingsSection>
              )}
            </form>
          </div>
        </div>
        {activeTab === "source" && (
          <form id="config-source-form" onSubmit={prepareSave}>
            <ConfigSourceWorkspace
              value={workingYAML}
              error={sourceError}
              disabled={controlsDisabled}
              onChange={handleSourceChange}
            />
          </form>
        )}

        <div
          className="admin-config-actions"
          data-admin-floating-actions
          role="status"
          aria-live="polite"
        >
          <span className={`admin-config-actions__status ${statusClass}`}>{statusText}</span>
          <Tooltip label="还原更改">
            <button
              type="button"
              className="admin-config-actions__button"
              onClick={resetDraft}
              disabled={controlsDisabled || (!dirty && !logMaxTotalSizeInvalid)}
              aria-label="还原更改"
            >
              <RefreshCw size={16} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="预览并保存配置">
            <button
              type="submit"
              className="admin-config-actions__button"
              disabled={
                controlsDisabled ||
                !dirty ||
                !timeValid ||
                !timezoneValid ||
                !generationConcurrencyValid ||
                !logMaxTotalSizeValid ||
                Boolean(sourceError)
              }
              form={activeTab === "source" ? "config-source-form" : "config-visual-form"}
              aria-label="预览并保存配置"
            >
              {preparing || saving ? (
                <Loader2 size={16} className="admin-spin" aria-hidden="true" />
              ) : (
                <Check size={16} aria-hidden="true" />
              )}
              {dirty && <span className="admin-config-actions__dirty-dot" aria-hidden="true" />}
            </button>
          </Tooltip>
        </div>
      </div>

      {pendingSave && (
        <Suspense fallback={null}>
          <LazyConfigDiffModal
            open
            before={pendingSave.before}
            after={pendingSave.after}
            saving={saving}
            error={saveError}
            onClose={() => {
              setPendingSave(null);
              setSaveError("");
            }}
            onConfirm={() => void confirmSave()}
          />
        </Suspense>
      )}
    </>
  );
}
