import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readAdminSDKSource } from "./helpers/sdkSource.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render, within } from "./helpers/dom";
import { ToastProvider } from "../src/components/ToastContext";
import {
  SettingsRow,
  SettingsSection,
} from "../src/admin/settings/SettingsSection";
import { DEFAULT_DRAFT, parseConfig } from "../src/admin/settings/configYaml";

Object.defineProperty(globalThis, "Window", { configurable: true, value: window.Window });
window.scrollTo = () => {};
window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
window.Range.prototype.getBoundingClientRect = () => new window.DOMRect();
const { SettingsPage } = await import("../src/admin/SettingsPage");

async function openSettings(path: string) {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(ToastProvider, null, createElement(SettingsPage))
      )
    );
  });
  return view;
}

const appSource = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const layoutSource = readFileSync(
  new URL("../src/admin/AdminLayout.tsx", import.meta.url),
  "utf8"
);
const pageSource = readFileSync(
  new URL("../src/admin/SettingsPage.tsx", import.meta.url),
  "utf8"
);
const pageTitleSource = readFileSync(
  new URL("../src/admin/adminPageTitle.ts", import.meta.url),
  "utf8"
);
const sectionSource = readFileSync(
  new URL("../src/admin/settings/SettingsSection.tsx", import.meta.url),
  "utf8"
);
const configYamlSource = readFileSync(
  new URL("../src/admin/settings/configYaml.ts", import.meta.url),
  "utf8"
);
const sourceEditorSource = readFileSync(
  new URL("../src/admin/settings/ConfigSourceEditor.tsx", import.meta.url),
  "utf8"
);
const sourceWorkspaceSource = readFileSync(
  new URL("../src/admin/settings/ConfigSourceWorkspace.tsx", import.meta.url),
  "utf8"
);
const diffModalSource = readFileSync(
  new URL("../src/admin/settings/ConfigDiffModal.tsx", import.meta.url),
  "utf8"
);
// Wire shapes live in the generated contract; the admin module aliases them.
const apiSource = readAdminSDKSource();
const adminCss = readFileSync(
  new URL("../src/styles/admin.css", import.meta.url),
  "utf8"
);

test("configuration panel is a dedicated protected admin route", () => {
  assert.match(appSource, /const SettingsPage = lazy/);
  assert.match(appSource, /path="settings"[\s\S]*?<SettingsPage \/>/);
  assert.match(layoutSource, /\{ to: "\/admin\/settings", Icon: SlidersHorizontal \}/);
  assert.match(pageTitleSource, /\{ path: "\/admin\/settings", title: "配置面板" \}/);
});

test("configuration panel groups typed fields from the real YAML document", () => {
  assert.match(pageSource, /title="定时任务"/);
  assert.match(pageSource, /description="控制每日扫盘和库内视频维护"/);
  assert.match(pageSource, /label="启动时间"/);
  assert.match(pageSource, /label="时区配置"/);
  assert.doesNotMatch(pageSource, /label="时区配置"\s+description=/);
  assert.match(pageSource, /label="时区配置"[\s\S]*?layout="inline"/);
  assert.match(pageSource, /<Select[\s\S]*?id="nightly-timezone"[\s\S]*?className="admin-config-select admin-config-select--timezone"/);
  assert.match(pageSource, /label: draft\.nightlyTimezone \|\| "无效时区"/);
  assert.doesNotMatch(pageSource, /北京时间/);
  assert.match(
    pageSource,
    /\{\s*value:\s*"Asia\/Shanghai",\s*label:\s*"Shanghai"\s*\}[\s\S]*?\{\s*value:\s*"America\/New_York",\s*label:\s*"New York"\s*\}[\s\S]*?\{\s*value:\s*"America\/Los_Angeles",\s*label:\s*"Los Angeles"\s*\}[\s\S]*?\{\s*value:\s*"Etc\/UTC",\s*label:\s*"UTC"\s*\}/
  );
  assert.match(pageSource, /onValueChange=\{\(timezone\) => updateVisualField\("nightlyTimezone", timezone\)\}/);
  assert.doesNotMatch(pageSource, /24 小时制 · HH:mm/);
  assert.doesNotMatch(
    pageSource,
    /按服务器本地时区执行，每天最多自动触发一次；保存后无需重启。/
  );
  assert.match(pageSource, /<SettingsSection/);
  assert.match(pageSource, /<SettingsRow/);
  assert.match(pageSource, /type="time"/);
  assert.match(pageSource, /applyVisualFields/);
  assert.match(configYamlSource, /parseDocument/);
  assert.match(configYamlSource, /nightlyStartTimeEdits/);
  assert.match(configYamlSource, /\["nightlyTimezone", "nightly", "timezone"\]/);
  assert.match(configYamlSource, /nightlyTimezone: string/);
  assert.match(configYamlSource, /\["nightly", "timezone"\]/);
  assert.doesNotMatch(configYamlSource, /document\.toString/);
  assert.match(pageSource, /api\.getConfigYAML\(\)/);
  assert.match(pageSource, /api\.updateConfigYAML\(pendingSave\.after, pendingSave\.version\)/);
  assert.match(pageSource, /有未保存更改/);
  assert.match(apiSource, /If-Match/);
  assert.match(apiSource, /ConfigConflictError/);
  assert.match(apiSource, /nightlyTimezone: string/);
});

test("media generation exposes one unified global concurrency control", () => {
  assert.match(pageSource, /id: "config-preview"/);
  assert.match(pageSource, /title="媒体生成"/);
  assert.match(pageSource, /label="生成并发"/);
  assert.ok(configYamlSource.includes("generationConcurrency: number"));
  assert.doesNotMatch(configYamlSource, /thumbnailConcurrency|previewConcurrency|fingerprintConcurrency/);
  assert.doesNotMatch(pageSource, /封面并发|预览并发|视频指纹并发|单盘预览并发|封面与预览总并发|PREVIEW_CONCURRENCY_OPTIONS/);
  assert.match(pageSource, /<Select[\s\S]*?id="generationConcurrency"[\s\S]*?options=\{GENERATION_CONCURRENCY_OPTIONS\}/);
  assert.match(configYamlSource, /\["generationConcurrency", "generation", "concurrency"\]/);
  assert.match(adminCss, /\.admin-config-select--concurrency\s*\{[^}]*width:\s*72px;/s);
});

test("media generation uses one column on mobile and three columns on desktop", () => {
  const mediaSection = pageSource.slice(
    pageSource.indexOf('activeSection === "config-preview"'),
    pageSource.indexOf('<TelegramSettingsSection')
  );
  assert.match(mediaSection, /label="生成并发"[\s\S]*?label="预览视频"[\s\S]*?<GPUAccelerationSettings/);
  assert.match(
    adminCss,
    /#config-preview \.admin-config-section__body,\s*#config-other \.admin-config-section__body\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/s
  );
  assert.match(
    adminCss,
    /@media \(min-width: 769px\)[\s\S]*?#config-preview \.admin-config-section__body,\s*#config-other \.admin-config-section__body\s*\{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\);/s
  );
  assert.match(
    adminCss,
    /#config-preview \.admin-config-row,\s*#config-other \.admin-config-row\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;[^}]*justify-content:\s*space-between;/s
  );
});

test("nightly schedule enable switch inverts the disabled flag in the shared YAML save flow", () => {
  assert.equal(DEFAULT_DRAFT.nightlyDisabled, false);
  assert.equal(parseConfig("{}").draft.nightlyDisabled, false);
  assert.equal(parseConfig("nightly: { disabled: true }").draft.nightlyDisabled, true);
  assert.match(pageSource, /\n\s+label="定时任务"/);
  assert.doesNotMatch(pageSource, /停止定时任务|nightly-disabled-toggle/);
  assert.match(
    pageSource,
    /label="启动时间"[\s\S]*?label="时区配置"[\s\S]*?label="定时任务"/
  );
  assert.doesNotMatch(pageSource, /开启后不再自动执行每日任务/);
  assert.match(pageSource, /id="nightly-enabled-toggle"/);
  assert.match(pageSource, /aria-checked=\{!draft\.nightlyDisabled\}/);
  assert.match(pageSource, /toggle-switch \$\{!draft\.nightlyDisabled \? "is-on" : ""\}/);
  assert.match(pageSource, /aria-labelledby="nightly-enabled-label"/);
  assert.match(
    pageSource,
    /const scheduleControlsDisabled = controlsDisabled \|\| draft\.nightlyDisabled/
  );
  assert.match(
    pageSource,
    /id="nightly-start-time"[\s\S]*?disabled=\{scheduleControlsDisabled\}/
  );
  assert.match(
    pageSource,
    /id="nightly-timezone"[\s\S]*?disabled=\{scheduleControlsDisabled\}/
  );
  assert.match(
    pageSource,
    /updateVisualField\("nightlyDisabled", !draft\.nightlyDisabled\)/
  );
  assert.doesNotMatch(pageSource, /visualDirtyFields\.has\("nightlyDisabled"\)/);
  assert.match(configYamlSource, /nightlyDisabled: boolean/);
  assert.match(configYamlSource, /\["nightly", "disabled"\]/);
  assert.match(configYamlSource, /\["nightlyDisabled", "nightly", "disabled"\]/);
  assert.match(apiSource, /settings: Schemas\["configLiveSettings"\]/);
  assert.match(apiSource, /configLiveSettings: \{[^}]*nightlyDisabled: boolean/);
});

test("nightly time and timezone share a responsive two-column row", () => {
  assert.match(
    pageSource,
    /<div className="admin-config-schedule-row">\s*<SettingsRow\s+label="启动时间"[\s\S]*?<\/SettingsRow>\s*<SettingsRow\s+label="时区配置"[\s\S]*?<\/SettingsRow>\s*<\/div>/
  );
  assert.match(
    adminCss,
    /\.admin-config-schedule-row\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 2fr\);/s
  );
  assert.match(
    adminCss,
    /@media \(max-width: 768px\)[\s\S]*?\.admin-config-schedule-row > \.admin-config-row\s*\{[^}]*flex-direction:\s*column;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-schedule-row \.admin-config-picker-field\s*\{[^}]*max-width:\s*100%;/s
  );
});

test("desktop schedule keeps three-column widths with its switch on the second row", () => {
  assert.match(
    adminCss,
    /@media \(min-width: 769px\)\s*\{\s*\.admin-config-schedule-row\s*\{[^}]*grid-column:\s*span 2;[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/s
  );
  assert.match(
    adminCss,
    /@media \(min-width: 769px\)[\s\S]*?#config-automation \.admin-config-section__body,\s*#config-preview \.admin-config-section__body,\s*#config-other \.admin-config-section__body\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\);/s
  );
  assert.match(
    adminCss,
    /@media \(min-width: 769px\)[\s\S]*?#config-automation \.admin-config-section__body > \.admin-config-row\s*\{[^}]*grid-column:\s*1;[^}]*grid-row:\s*2;/s
  );
});

test("configuration switches keep their labels without status text above them", () => {
  assert.doesNotMatch(pageSource, /admin-config-control__status|待开启|待关闭|已开启|已关闭|待恢复|待移除|已启用|已移除/);
  assert.doesNotMatch(adminCss, /admin-config-control__status/);
  for (const label of ["nightly-enabled-label", "preview-enabled-label"]) {
    assert.ok(pageSource.includes(`labelID="${label}"`));
    assert.ok(pageSource.includes(`aria-labelledby="${label}"`));
  }
});

test("configuration panel keeps the CPA workspace mounted while loading", () => {
  assert.doesNotMatch(pageSource, /AdminLoading/);
  assert.doesNotMatch(pageSource, /if \(loading\) return\s*</);
  assert.match(pageSource, /if \(!loading && \(loadError \|\| !loaded\)\)/);
  assert.match(pageSource, /aria-busy=\{loading\}/);
  assert.match(pageSource, /const controlsDisabled = loading \|\| preparing \|\| saving \|\| loaded === null/);
  assert.match(pageSource, /loading\s*\? "正在同步"/);
  assert.match(sourceWorkspaceSource, /<Suspense fallback=\{null\}>/);
  assert.doesNotMatch(
    `${pageSource}\n${sourceWorkspaceSource}`,
    /admin-config-source__loading|正在加载源码编辑器/
  );
  assert.doesNotMatch(adminCss, /\.admin-config-source__loading/);
});

test("configuration source workspace stays visible while CodeMirror loads", () => {
  assert.match(pageSource, /<ConfigSourceWorkspace[\s\S]*?value=\{workingYAML\}/);
  assert.match(
    sourceWorkspaceSource,
    /<div className="admin-config-source">[\s\S]*?<div className="admin-config-source__toolbar">[\s\S]*?<div className=\{`admin-config-source__editor[\s\S]*?<Suspense fallback=\{null\}>[\s\S]*?<LazyConfigSourceEditor/
  );
  assert.doesNotMatch(
    sourceEditorSource,
    /admin-config-source__toolbar|admin-config-source__editor/
  );
  assert.match(pageSource, /window\.requestIdleCallback\(preload, \{ timeout: 1_500 \}\)/);
  assert.match(pageSource, /preloadConfigSourceEditor\(\)\.catch/);
});

test("configuration diff code loads only while preparing a save", () => {
  assert.doesNotMatch(pageSource, /import \{ ConfigDiffModal \} from/);
  assert.match(pageSource, /import\("\.\/settings\/ConfigDiffModal"\)/);
  assert.match(pageSource, /const LazyConfigDiffModal = lazy\(loadConfigDiffModal\)/);
  assert.match(pageSource, /Promise\.all\(\[\s*api\.getConfigYAML\(\),\s*loadConfigDiffModal\(\)/s);
  assert.match(pageSource, /\{pendingSave && \([\s\S]*?<LazyConfigDiffModal/);
});

test("configuration panel follows the CLIProxy configuration workspace UI", () => {
  assert.match(pageTitleSource, /title: "配置面板"/);
  assert.match(pageSource, /const CONFIG_FIELD_COUNT = Object\.keys\(DEFAULT_DRAFT\)\.length/);
  assert.match(pageSource, /\{CONFIG_FIELD_COUNT\} 项常用配置/);
  assert.match(pageSource, /statusText="同步失败"/);
  assert.match(pageSource, /\? "正在同步"[\s\S]*?\? "配置有误"[\s\S]*?\? "正在保存"[\s\S]*?\? "有未保存更改"[\s\S]*?: "已同步"/);
  assert.match(pageSource, /可视化编辑/);
  assert.match(pageSource, /源码编辑/);
  assert.doesNotMatch(pageSource, /placeholder="搜索配置项\.\.\."/);
  assert.doesNotMatch(pageSource, /admin-config-search/);
  assert.match(pageSource, /admin-config-section-nav/);
  assert.match(
    sourceWorkspaceSource,
    /const loadConfigSourceEditor = \(\) => import\("\.\/ConfigSourceEditor"\)/
  );
  assert.match(sourceWorkspaceSource, /const LazyConfigSourceEditor = lazy\(loadConfigSourceEditor\)/);
  assert.match(sourceWorkspaceSource, /placeholder="搜索配置内容\.\.\."/);
  assert.match(sourceEditorSource, /<CodeMirror/);
  assert.match(sourceEditorSource, /yaml\(\)/);
  assert.match(pageSource, /ConfigDiffModal/);
  assert.match(pageSource, /差异已更新，请重新确认/);
  assert.match(diffModalSource, /buildConfigDiff/);
  assert.match(diffModalSource, /确认变更/);
  assert.match(diffModalSource, /@@ -\{hunk\.oldStart\}/);
  assert.match(diffModalSource, /is-addition/);
  assert.match(diffModalSource, /is-deletion/);
  assert.match(
    pageSource,
    /className="admin-config-mode-switch"\s+role="group"\s+aria-label="配置编辑模式"/
  );
  assert.match(
    pageSource,
    /<header className="admin-config-header">[\s\S]*?<ConfigPageMeta[\s\S]*?className="admin-config-mode-switch"/
  );
  assert.match(
    adminCss,
    /\.admin-config-mode-switch\s*\{[^}]*display:\s*inline-flex;[^}]*border-radius:\s*var\(--radius-pill\);[^}]*background:\s*var\(--bg-surface\);/s
  );
  assert.match(
    adminCss,
    /\.admin-config-mode-switch button\.is-active\s*\{[^}]*background:\s*var\(--bg-page\);[^}]*box-shadow:\s*var\(--shadow-sm\);/s
  );
  assert.match(
    adminCss,
    /\.admin-config-header\s*\{[^}]*justify-content:\s*space-between;[^}]*gap:\s*8px 16px;/s
  );
  assert.doesNotMatch(pageSource, /className="admin-config-tabs"/);
  assert.match(
    pageSource,
    /aria-pressed=\{activeTab === "visual"\}[\s\S]*?disabled=\{loading \|\| preparing \|\| saving \|\| Boolean\(sourceError\)\}/
  );
  assert.match(
    pageSource,
    /aria-pressed=\{activeTab === "source"\}[\s\S]*?disabled=\{loading \|\| preparing \|\| saving\}/
  );
  assert.doesNotMatch(layoutSource, /isSettingsPage|admin-main--settings/);
  assert.doesNotMatch(adminCss, /admin-main--settings|admin-config-content-width/);
  assert.doesNotMatch(
    adminCss,
    /\.admin-config-page\s*\{[^}]*(?:max-)?width\s*:/s
  );
  assert.doesNotMatch(
    adminCss,
    /\.admin-config-header\s*\{[^}]*(?:max-)?width\s*:/s
  );
  assert.match(
    adminCss,
    /\.admin-config-meta\s*\{[^}]*font-family:\s*ui-monospace[^}]*font-variant-numeric:\s*tabular-nums;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-meta::before\s*\{[^}]*content:\s*"▍";[^}]*color:\s*var\(--success\);/s
  );
  assert.match(
    adminCss,
    /\.admin-config-section-nav\s*\{[^}]*display:\s*flex;[^}]*overflow-x:\s*auto;[^}]*overflow-y:\s*hidden;[^}]*border-bottom:\s*1px solid var\(--border-default\)/s
  );
  assert.match(
    adminCss,
    /\.admin-config-section-nav button::after\s*\{[^}]*bottom:\s*0;[^}]*height:\s*2px;[^}]*background:\s*transparent;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-section-nav button\.is-active::after\s*\{[^}]*background:\s*var\(--text-strong\);/s
  );
  assert.doesNotMatch(adminCss, /\.admin-config-section-nav\s*\{[^}]*grid-template-columns:/s);
  assert.doesNotMatch(pageSource, /admin-config-section-nav__index/);
  assert.match(adminCss, /\.admin-config-sections\s*\{[^}]*display:\s*block/s);
  assert.match(
    adminCss,
    /\.admin-config-section\s*\{[^}]*border-radius:\s*8px;[^}]*background:\s*var\(--bg-surface\);/s
  );
  assert.match(
    adminCss,
    /\.admin-config-section__header\s*\{[^}]*background:\s*transparent;/s
  );
  assert.doesNotMatch(adminCss, /scroll-snap-type:\s*x mandatory/);
  assert.match(adminCss, /\.admin-config-diff-hunk__header/);
  assert.match(adminCss, /\.admin-config-diff-line\.is-addition/);
  assert.match(adminCss, /\.admin-config-diff-line\.is-deletion/);
  assert.match(
    adminCss,
    /\.admin-config-actions\s*\{[^}]*position:\s*fixed[^}]*width:\s*fit-content/s
  );
  assert.match(
    adminCss,
    /@media \(max-width: 768px\)[\s\S]*?\.admin-config-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/s
  );
  assert.match(
    adminCss,
    /\.admin-config-control--switch\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*align-items:\s*center;[^}]*gap:\s*4px;[^}]*min-width:\s*48px;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-row__copy label\s*\{[^}]*align-self:\s*flex-start;[^}]*width:\s*fit-content;[^}]*max-width:\s*100%;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-picker-field\s*\{[^}]*min-height:\s*38px;[^}]*border:\s*1px solid var\(--border-default\);/s
  );
  assert.match(
    adminCss,
    /\.admin-config-picker-field--time\s*\{[^}]*width:\s*72px;[^}]*padding:\s*0 9px;/s
  );
});

test("configuration YAML and save failures stay beside the editor and diff dialog", () => {
  // Parse errors live in the source editor's error area, not in toasts.
  assert.doesNotMatch(pageSource, /show\("config\.yaml 当前无效|show\("请先修正 YAML 错误/);
  assert.match(pageSource, /setSourceError\([^;]*\);\s*setActiveTab\("source"\);\s*return;/);
  assert.match(sourceWorkspaceSource, /\{error && <p className="admin-config-source__hint is-error">\{error\}<\/p>\}/);
  // A failed save keeps the diff open and reports there.
  assert.match(pageSource, /setSaveError\(error instanceof Error \? error\.message : "保存配置失败"\)/);
  assert.match(pageSource, /<LazyConfigDiffModal[\s\S]*?error=\{saveError\}/);
  assert.match(diffModalSource, /<Modal[\s\S]*?error=\{error\}/);
  assert.match(adminCss, /\.admin-config-select--timezone\s*\{[^}]*width:\s*160px;/s);
  assert.match(
    adminCss,
    /\.select-trigger\.admin-config-select\s*\{[^}]*min-height:\s*38px;[^}]*background:\s*var\(--bg-elevated\);/s
  );
  assert.match(
    adminCss,
    /\.admin-config-picker-field__value\s*\{[^}]*overflow:\s*hidden;[^}]*line-height:\s*1\.4;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-picker-field > input\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;[^}]*color-scheme:\s*dark;[^}]*opacity:\s*0;/s
  );
  assert.match(
    adminCss,
    /:root\[data-theme="light"\][\s\S]*?\.admin-config-picker-field > input[\s\S]*?color-scheme:\s*light;/s
  );
  assert.match(
    pageSource,
    /admin-config-picker-field__value--time[\s\S]*?draft\.nightlyStartTime \|\| "--:--"[\s\S]*?event\.currentTarget\.showPicker\(\)/
  );
  assert.doesNotMatch(adminCss, /calendar-picker-indicator/);
  assert.match(pageSource, /data-admin-floating-actions/);
});

test("configuration source editor uses one scrollable CodeMirror viewport", () => {
  assert.doesNotMatch(
    `${pageSource}\n${sourceWorkspaceSource}`,
    /<textarea|sourceGutterRef|admin-config-source__gutter/
  );
  assert.match(sourceEditorSource, /height="100%"/);
  assert.match(sourceEditorSource, /lineNumbers:\s*true/);
  assert.match(sourceEditorSource, /foldGutter:\s*true/);
  assert.match(
    adminCss,
    /\.admin-config-source__editor \.cm-scroller\s*\{[^}]*overflow:\s*auto;[^}]*overscroll-behavior:\s*contain;[^}]*touch-action:\s*pan-x pan-y;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-source__editor\s*\{[^}]*height:\s*clamp\(500px, 70vh, 1040px\);[^}]*overflow:\s*hidden;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-source\s*\{[^}]*padding-bottom:\s*var\(--space-8\);/s
  );
  assert.match(
    adminCss,
    /@media \(max-width: 768px\)[\s\S]*?\.admin-config-source\s*\{[^}]*padding-bottom:\s*var\(--space-6\);/s
  );
});

test("configuration section navigation directly renders the selected panel", () => {
  const markup = renderToStaticMarkup(
    createElement(
      SettingsSection,
      {
        id: "config-automation",
        index: "01",
        icon: null,
        title: "定时任务",
        description: "维护任务设置",
      },
      createElement("span", null, "setting")
    )
  );
  assert.match(
    markup,
    /<section id="config-automation" class="admin-config-section" role="tabpanel" aria-labelledby="config-automation-tab"/
  );
  assert.match(sectionSource, /role="tabpanel"/);
  assert.match(pageSource, /role="tablist"/);
  assert.match(pageSource, /aria-selected=\{activeSection === section\.id\}/);
  assert.match(pageSource, /onClick=\{\(\) => setActiveSection\(section\.id\)\}/);
  assert.match(pageSource, /activeSection === "config-automation"/);
  assert.match(pageSource, /activeSection === "config-preview"/);
  assert.doesNotMatch(pageSource, /activeSection === "config-dedupe"/);
  assert.doesNotMatch(pageSource, /scrollTo\(/);
  assert.doesNotMatch(pageSource, /handleSectionsScroll/);
});

test("compact configuration rows stay inline on mobile", () => {
  const markup = renderToStaticMarkup(
    createElement(
      SettingsRow,
      {
        label: "启动时间",
        layout: "inline",
      },
      createElement("span", null, "03:00")
    )
  );

  assert.match(markup, /class="admin-config-row admin-config-row--inline"/);
  assert.match(pageSource, /label="启动时间"[\s\S]*?layout="inline"/);
  assert.match(pageSource, /label="生成并发"[\s\S]*?layout="inline"/);
  assert.match(
    adminCss,
    /@media \(max-width: 768px\)[\s\S]*?\.admin-config-row--inline\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto;[^}]*align-items:\s*center;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-row--inline \.admin-config-control--picker\s*\{[^}]*justify-items:\s*end;/s
  );
  assert.match(
    adminCss,
    /\.admin-config-control--switch\s*\{[^}]*flex-direction:\s*column;[^}]*justify-content:\s*center;/s
  );
});
test("media settings expose the only global preview generation switch", () => {
  assert.match(pageSource, /id="preview-enabled-toggle"/);
  assert.match(pageSource, /aria-checked=\{draft\.previewEnabled\}/);
  assert.match(pageSource, /updateVisualField\("previewEnabled", !draft\.previewEnabled\)/);
});

test("other settings expose search directory matching and log max total size", () => {
  assert.match(pageSource, /id: "config-other"/);
  assert.match(pageSource, /activeSection === "config-other"/);
  assert.match(pageSource, /id="search-match-directory-toggle"/);
  assert.match(pageSource, /aria-checked=\{draft\.searchMatchDirectory\}/);
  assert.match(pageSource, /updateVisualField\("searchMatchDirectory", !draft\.searchMatchDirectory\)/);
  assert.match(configYamlSource, /\["searchMatchDirectory", "search", "match_directory"\]/);
  assert.match(pageSource, /htmlFor="log-max-total-size-mb"/);
  assert.match(pageSource, /id="log-max-total-size-mb"/);
  assert.match(pageSource, /admin-config-number-field/);
  assert.match(configYamlSource, /\["logMaxTotalSizeMB", "logging", "max_total_size_mb"\]/);
});

test("log max total size rejects invalid input in Chinese and blocks saving until resolved or reset", async (t) => {
  let configRequests = 0;
  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (String(input).endsWith("config.yaml")) {
      configRequests += 1;
      return new Response(
        "logging:\n  max_total_size_mb: 30\nsearch:\n  match_directory: false\n",
        { headers: { ETag: '"v1"' } }
      );
    }
    throw new Error(`Unexpected fetch: ${input}`);
  });

  const view = await openSettings("/admin/settings?section=other");
  const sizeInput = () => view.getByLabelText("日志大小上限") as HTMLInputElement;
  const saveButton = () => view.getByRole("button", { name: "预览并保存配置" }) as HTMLButtonElement;
  const resetButton = () => view.getByRole("button", { name: "还原更改" }) as HTMLButtonElement;
  const statusText = () =>
    view.container.querySelector(".admin-config-actions__status")?.textContent;

  // Dirty another setting first so an invalid number cannot be silently dropped on save.
  await act(async () => {
    fireEvent.click(view.getByRole("switch", { name: "搜索匹配目录" }));
  });
  assert.equal(statusText(), "有未保存更改");
  assert.equal(saveButton().disabled, false);

  await act(async () => {
    fireEvent.change(sizeInput(), { target: { value: "30.5" } });
    fireEvent.keyDown(sizeInput(), { key: "Enter" });
    fireEvent.submit(view.container.querySelector("#config-visual-form")!);
  });
  assert.ok(view.container.textContent?.includes("请输入 30-500 的整数"));
  assert.equal(statusText(), "配置有误");
  assert.equal(saveButton().disabled, true);
  assert.equal(configRequests, 1);
  assert.equal(sizeInput().value, "30.5");

  await act(async () => {
    fireEvent.change(sizeInput(), { target: { value: "501" } });
    fireEvent.blur(sizeInput());
    fireEvent.submit(view.container.querySelector("#config-visual-form")!);
  });
  assert.ok(view.container.textContent?.includes("请输入 30-500 的整数"));
  assert.equal(saveButton().disabled, true);
  assert.equal(configRequests, 1);

  await act(async () => {
    fireEvent.click(resetButton());
  });
  assert.equal(sizeInput().value, "30");
  assert.equal(statusText(), "已同步");
  assert.ok(!view.container.textContent?.includes("请输入 30-500 的整数"));

  // A rejected visual draft alone still allows reset and clears when switching to source mode.
  await act(async () => {
    fireEvent.change(sizeInput(), { target: { value: "abc" } });
    fireEvent.blur(sizeInput());
  });
  assert.equal(statusText(), "配置有误");
  assert.equal(resetButton().disabled, false);

  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "源码编辑" }));
  });
  assert.equal(statusText(), "已同步");

  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "可视化编辑" }));
  });
  assert.equal(sizeInput().value, "30");
  assert.equal(statusText(), "已同步");
});

test("preparing a config diff locks edits and mode switching without flashing saving", async (t) => {
  let resolvePrepare!: (response: Response) => void;
  let configRequests = 0;
  const initialYAML = "logging:\n  max_total_size_mb: 30\n";
  t.mock.method(globalThis, "fetch", (input: string) => {
    if (!String(input).endsWith("config.yaml")) {
      return Promise.reject(new Error(`Unexpected fetch: ${input}`));
    }
    configRequests += 1;
    if (configRequests === 1) {
      return Promise.resolve(new Response(initialYAML, { headers: { ETag: '"v1"' } }));
    }
    return new Promise<Response>((resolve) => {
      resolvePrepare = resolve;
    });
  });

  const view = await openSettings("/admin/settings?section=other");
  const sizeInput = () => view.getByLabelText("日志大小上限") as HTMLInputElement;
  const saveButton = () => view.getByRole("button", { name: "预览并保存配置" }) as HTMLButtonElement;
  const sourceMode = () => view.getByRole("button", { name: "源码编辑" }) as HTMLButtonElement;
  const statusTexts = () => [
    view.container.querySelector(".admin-config-meta__status")?.textContent,
    view.container.querySelector(".admin-config-actions__status")?.textContent,
  ];

  await act(async () => {
    fireEvent.change(sizeInput(), { target: { value: "128" } });
    fireEvent.blur(sizeInput());
  });
  assert.deepEqual(statusTexts(), ["有未保存更改", "有未保存更改"]);

  await act(async () => {
    fireEvent.click(saveButton());
  });
  assert.equal(configRequests, 2);
  assert.deepEqual(statusTexts(), ["有未保存更改", "有未保存更改"]);
  assert.equal(sizeInput().disabled, true);
  assert.equal(saveButton().disabled, true);
  assert.equal(sourceMode().disabled, true);

  await act(async () => {
    fireEvent.click(sourceMode());
  });
  assert.equal(view.container.querySelector("#config-source-form"), null);

  await act(async () => {
    resolvePrepare(new Response(initialYAML, { headers: { ETag: '"v1"' } }));
  });
  assert.ok(view.getByText("确认变更"));
  assert.ok(view.baseElement.textContent?.includes("max_total_size_mb: 128"));
});

test("yt-dlp settings accept decimal limits and block invalid or fractional entries until fixed or reset", async (t) => {
  const initialYAML =
    "telegram:\n  enabled: true\nytdlp:\n  enabled: true\n  max_file_size_bytes: 4294967296\n  max_duration: 14400\n  max_playlist_items: 10\n";
  let configRequests = 0;

  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (String(input).endsWith("config.yaml")) {
      configRequests += 1;
      return new Response(initialYAML, { headers: { ETag: '"v1"' } });
    }
    throw new Error(`Unexpected fetch: ${input}`);
  });

  const view = await openSettings("/admin/settings?section=telegram");
  const ytdlpSection = view.container.querySelector('[aria-labelledby="tg-ytdlp-title"]') as HTMLElement;
  assert.ok(ytdlpSection);
  const fileSizeInput = within(ytdlpSection).getByLabelText("文件上限（GiB）") as HTMLInputElement;
  const durationInput = within(ytdlpSection).getByLabelText("时长上限（分钟）") as HTMLInputElement;
  const playlistInput = within(ytdlpSection).getByLabelText("合集展开上限") as HTMLInputElement;
  const saveButton = () => view.getByRole("button", { name: "预览并保存配置" });
  const resetButton = () => view.getByRole("button", { name: "还原更改" });
  const statusText = () =>
    view.container.querySelector(".admin-config-actions__status")?.textContent;

  // Typing a decimal intermediate ("1.") stays editable and commits 1.5 cleanly.
  await act(async () => {
    fireEvent.focus(fileSizeInput);
    fireEvent.change(fileSizeInput, { target: { value: "1." } });
  });
  assert.equal(fileSizeInput.value, "1.");

  await act(async () => {
    fireEvent.change(fileSizeInput, { target: { value: "1.5" } });
    fireEvent.blur(fileSizeInput);
    fireEvent.focus(durationInput);
    fireEvent.change(durationInput, { target: { value: "1.5" } });
    fireEvent.blur(durationInput);
  });
  assert.equal(fileSizeInput.value, "1.5");
  assert.equal(durationInput.value, "1.5");
  assert.equal(statusText(), "有未保存更改");

  // Previewing the diff confirms rounded bytes and seconds are written to YAML.
  await act(async () => {
    fireEvent.click(saveButton());
  });
  assert.ok(document.body.textContent?.includes(`max_file_size_bytes: ${Math.round(1.5 * 1024 ** 3)}`));
  assert.ok(document.body.textContent?.includes("max_duration: 90"));
  await act(async () => {
    fireEvent.click(within(document.body).getByRole("button", { name: "返回修改" }));
  });

  // Fractional playlist limit is rejected in Chinese and blocks save until reset.
  const requestsBeforeInvalid = configRequests;
  await act(async () => {
    fireEvent.focus(playlistInput);
    fireEvent.change(playlistInput, { target: { value: "1.5" } });
    fireEvent.keyDown(playlistInput, { key: "Enter" });
    fireEvent.submit(view.container.querySelector("#config-visual-form")!);
  });
  assert.ok(ytdlpSection.textContent?.includes("请输入正整数"));
  assert.equal(statusText(), "配置有误");
  assert.equal(saveButton().hasAttribute("disabled"), true);
  assert.equal(configRequests, requestsBeforeInvalid);

  // Reset restores all values and clears the validation error.
  await act(async () => {
    fireEvent.click(resetButton());
  });
  const resetFileSizeInput = within(ytdlpSection).getByLabelText("文件上限（GiB）") as HTMLInputElement;
  const resetPlaylistInput = within(ytdlpSection).getByLabelText("合集展开上限") as HTMLInputElement;
  assert.equal(resetFileSizeInput.value, "4");
  assert.equal(resetPlaylistInput.value, "10");
  assert.equal(statusText(), "已同步");

  // Non-numeric text in a decimal limit field also blocks saving cleanly without writing NaN/null.
  await act(async () => {
    fireEvent.focus(resetFileSizeInput);
    fireEvent.change(resetFileSizeInput, { target: { value: "abc" } });
    fireEvent.blur(resetFileSizeInput);
  });
  assert.ok(ytdlpSection.textContent?.includes("请输入有效数字"));
  assert.equal(statusText(), "配置有误");
  assert.equal(saveButton().hasAttribute("disabled"), true);
  assert.equal(resetButton().hasAttribute("disabled"), false);
});

test("yt-dlp limit fields clamp out-of-range entries to the backend bounds", async (t) => {
  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (String(input).endsWith("config.yaml")) {
      return new Response("telegram:\n  enabled: true\nytdlp:\n  enabled: true\n", { headers: { ETag: '"v1"' } });
    }
    throw new Error(`Unexpected fetch: ${input}`);
  });

  const view = await openSettings("/admin/settings?section=telegram");
  const ytdlpSection = view.container.querySelector('[aria-labelledby="tg-ytdlp-title"]') as HTMLElement;
  const field = (label: string) => within(ytdlpSection).getByLabelText(label) as HTMLInputElement;
  async function enter(label: string, value: string) {
    const input = field(label);
    await act(async () => {
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    });
  }

  for (const name of ["启用 Telegram", "启用 yt-dlp", "使用原站封面"]) {
    const control = view.getByRole("switch", { name });
    assert.ok(control.closest(".admin-config-row--inline"));
    assert.equal(view.getByLabelText(name), control);
  }
  fireEvent.click(view.getByText("启用 yt-dlp"));
  fireEvent.click(view.getByRole("switch", { name: "使用原站封面" }));
  await enter("时长上限（分钟）", "0.5");
  assert.equal(field("时长上限（分钟）").value, "1");
  await enter("时长上限（分钟）", "2000");
  assert.equal(field("时长上限（分钟）").value, "1440");
  await enter("文件上限（GiB）", "0");
  assert.equal(field("文件上限（GiB）").value, "0.01");
  await enter("文件上限（GiB）", "20");
  assert.equal(field("文件上限（GiB）").value, "16");
  await enter("合集展开上限", "80");
  assert.equal(field("合集展开上限").value, "50");
  assert.equal(ytdlpSection.textContent?.includes("请输入"), false);

  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "预览并保存配置" }));
  });
  const diff = document.body.textContent ?? "";
  assert.ok(diff.includes("enabled: false"));
  assert.ok(diff.includes("use_source_thumbnail: false"));
  assert.ok(diff.includes("max_duration: 86400"));
  assert.ok(diff.includes(`max_file_size_bytes: ${16 * 1024 ** 3}`));
  assert.ok(diff.includes("max_playlist_items: 50"));
});
