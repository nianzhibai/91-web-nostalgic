import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readAdminSDKSource } from "./helpers/sdkSource.ts";

const layoutSource = readFileSync(new URL("../src/admin/AdminLayout.tsx", import.meta.url), "utf8");
const globalActionsSource = readFileSync(
  new URL("../src/admin/AdminGlobalActions.tsx", import.meta.url),
  "utf8"
);
const appSource = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
// Wire shapes live in the generated contract; the admin module aliases them.
const apiSource = readAdminSDKSource();
const adminCss = readFileSync(new URL("../src/styles/admin.css", import.meta.url), "utf8");

test("home, theme, update, and logout are layout-level global actions", () => {
  assert.match(globalActionsSource, /role="toolbar"[\s\S]*?aria-label="后台全局操作"/);
  assert.match(globalActionsSource, /<Tooltip label="返回主站" side="bottom">\s*<Link[\s\S]*?to="\/"/);
  assert.match(globalActionsSource, /<Tooltip label="主题外观" side="bottom">/);
  assert.match(globalActionsSource, /<Tooltip label=\{checkingUpdate \? "正在检查更新" : "检查更新"\} side="bottom">/);
  assert.match(globalActionsSource, /aria-disabled=\{checkingUpdate \|\| undefined\}/);
  assert.match(globalActionsSource, /<Tooltip label=\{loggingOut \? "正在退出" : "退出登录"\} side="bottom">/);
  assert.match(globalActionsSource, /aria-disabled=\{loggingOut \|\| undefined\}/);
  assert.match(layoutSource, /<AdminGlobalActions[\s\S]*?checkingUpdate=\{checkingUpdate\}[\s\S]*?loggingOut=\{loggingOut\}/);
  assert.doesNotMatch(layoutSource, /返回主站|admin-nav__group--home/);
  assert.doesNotMatch(layoutSource, /to="\/admin\/theme"|admin-nav__action|admin-sidebar__mobile-panel/);
  assert.match(adminCss, /\.admin-global-actions\s*\{[^}]*position:\s*fixed;[^}]*backdrop-filter:\s*blur\(16px\)/s);
});

test("desktop theme popover fits exactly one row of theme options", () => {
  const options = globalActionsSource.match(/const THEME_OPTIONS[^=]*=\s*\[([\s\S]*?)\];/);
  assert.ok(options, "missing THEME_OPTIONS");
  const optionCount = options[1].match(/\bid:/g)?.length;
  // The first rules are the desktop ones; mobile overrides follow in media queries.
  const popover = adminCss.match(/\.admin-theme-popover\s*\{([^}]*)\}/)?.[1] ?? "";
  const grid = adminCss.match(/\.admin-theme-popover__grid\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.equal(optionCount, 2);
  assert.match(grid, new RegExp(`grid-template-columns\\s*:\\s*repeat\\(${optionCount},`));
  assert.match(popover, /width\s*:\s*min\(360px,/);
});

test("system navigation orders backup, logs, then settings", () => {
  assert.match(
    layoutSource,
    /label: "系统"[\s\S]*?to: "\/admin\/backup"[\s\S]*?to: "\/admin\/logs"[\s\S]*?to: "\/admin\/settings"/
  );
});

test("global theme picker persists the site-wide setting and rolls back failures", () => {
  assert.match(globalActionsSource, /api\s*\.getSettings\(\)/);
  assert.match(globalActionsSource, /setActiveTheme\(next\);\s*applyTheme\(next\);/);
  assert.match(globalActionsSource, /await api\.updateSettings\(\{ theme: next \}\)/);
  assert.match(globalActionsSource, /catch \(error\) \{\s*setActiveTheme\(previous\);\s*applyTheme\(previous\);/);
  assert.match(globalActionsSource, /role="menu"[\s\S]*?aria-label="选择全站主题"/);
  assert.match(globalActionsSource, /"dark"[\s\S]*?"light"/);
  assert.doesNotMatch(globalActionsSource, /<strong>全站主题<\/strong>/);
  assert.doesNotMatch(globalActionsSource, /所有访客将使用所选主题/);
  // The theme change is its own confirmation; only the rollback is announced.
  assert.doesNotMatch(globalActionsSource, /主题已更新/);
  assert.match(globalActionsSource, /show\(error instanceof Error \? error\.message : "保存失败", "error"\)/);
  assert.doesNotMatch(layoutSource, /已退出登录/);
});

test("legacy theme page route redirects to the admin landing page", () => {
  assert.doesNotMatch(appSource, /const ThemePage|import\("@\/admin\/ThemePage"\)/);
  assert.match(
    appSource,
    /<Route path="theme" element=\{<Navigate to="\/admin\/drives" replace \/>\} \/>/
  );
});

test("available updates open a release notes dialog", () => {
  assert.match(apiSource, /releaseNotes\?: string/);
  assert.match(layoutSource, /const \[availableUpdate, setAvailableUpdate\] = useState<api\.UpdateCheck \| null>\(null\)/);
  assert.match(layoutSource, /if \(result\.hasUpdate\) \{\s*setAvailableUpdate\(result\)/);
  assert.match(layoutSource, /className="admin-modal--release-notes"/);
  assert.match(layoutSource, /aria-label="Release Note"/);
  assert.match(layoutSource, /availableUpdate\.releaseNotes\?\.trim\(\) \|\| "该版本未提供 Release Note。"/);
  assert.match(layoutSource, /href=\{availableUpdate\.releaseUrl\}/);
  assert.doesNotMatch(layoutSource, /onClick=\{\(\) => setAvailableUpdate\(null\)\}>\s*关闭\s*<\/button>/);
  assert.match(adminCss, /\.admin-release-notes__content div\s*\{[^}]*white-space:\s*pre-wrap/s);
  assert.match(adminCss, /\.admin-modal--release-notes\s*\{[^}]*border:\s*0;[^}]*box-shadow:\s*none;/s);
  assert.match(adminCss, /\.admin-modal--release-notes \.admin-modal__header,[\s\S]*?\.admin-modal--release-notes \.admin-modal__footer\s*\{[^}]*border:\s*0;/);
  assert.doesNotMatch(layoutSource, /dangerouslySetInnerHTML/);
});
