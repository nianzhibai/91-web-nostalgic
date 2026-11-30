import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildVideoSourceNameMap,
  LOCAL_UPLOAD_SOURCE_ID,
  mergedVideoSourceOptions,
  TELEGRAM_LOCAL_SOURCE_ID,
} from "../src/admin/videoSourceNames.ts";

const videosPageSource = readFileSync(
  new URL("../src/admin/VideosPage.tsx", import.meta.url),
  "utf8"
);
const mergedTabSource = readFileSync(
  new URL("../src/admin/MergedVideosTab.tsx", import.meta.url),
  "utf8"
);
const reviewsTabSource = readFileSync(
  new URL("../src/admin/DuplicateReviewsTab.tsx", import.meta.url),
  "utf8"
);
const apiSource = readFileSync(
  new URL("../src/admin/api.ts", import.meta.url),
  "utf8"
);

test("admin API exports merged videos and duplicate review methods", () => {
  for (const name of [
    "listMergedVideos",
    "getMergedVideo",
    "deleteMergedVideoSource",
    "listDuplicateReviews",
    "mergeDuplicateReview",
    "dismissDuplicateReview",
  ]) {
    assert.ok(apiSource.includes(name), `Expected ${name} to be exported from admin api`);
  }
});

test("video management navigation exposes duplicate review and merged views alongside blacklist", () => {
  assert.match(videosPageSource, /type VideoViewKey = "current" \| "blacklist" \| "merged" \| "reviews";/);
  assert.match(videosPageSource, /activeView === "merged"[\s\S]*?<MergedVideosTab/);
  assert.match(videosPageSource, /activeView === "reviews"[\s\S]*?<DuplicateReviewsTab/);
  assert.match(videosPageSource, /onOpenView\("reviews"\)/);
  assert.match(videosPageSource, /onOpenView\("merged"\)/);
  assert.match(videosPageSource, /<span>待复核<\/span>/);
  assert.match(videosPageSource, /<span>已合并<\/span>/);
});

test("merged videos tab supports state filtering, revision-checked source deletion and 409 conflicts", () => {
  assert.match(mergedTabSource, /api\.listMergedVideos\(/);
  assert.match(mergedTabSource, /api\.deleteMergedVideoSource\(target\.videoId, target\.sourceRevision\)/);
  assert.match(mergedTabSource, /item\.sourceState === "recorded" && !item\.sharedSource/);
  for (const code of [
    "source_revision_changed",
    "source_shared",
    "source_replaced",
    "source_unverified",
    "source_removal_in_progress",
  ]) {
    assert.ok(mergedTabSource.includes(`"${code}"`), `Expected 409 handler for ${code}`);
  }
  assert.match(mergedTabSource, /查看保留视频/);
});

test("duplicate reviews tab renders side-by-side comparisons and merge or dismiss actions", () => {
  assert.match(reviewsTabSource, /api\.listDuplicateReviews\(/);
  assert.match(reviewsTabSource, /api\.mergeDuplicateReview\(keep\.id, merge\.id\)/);
  assert.match(reviewsTabSource, /api\.dismissDuplicateReview\(review\.left\.id, review\.right\.id\)/);
  assert.match(reviewsTabSource, /evidence\.matchedWindows/);
  assert.match(reviewsTabSource, /evidence\.matchedFrames/);
  assert.match(reviewsTabSource, /evidence\.medianDistance/);
  assert.match(reviewsTabSource, /保留此视频并合并另一项/);
  assert.match(reviewsTabSource, /不是重复/);
});

test("video dialog failures stay in their dialog and vanished rows need no success toast", () => {
  assert.match(mergedTabSource, /setDeleteError\(error instanceof Error \? error\.message : "删除源文件失败"\)/);
  assert.match(mergedTabSource, /<ConfirmModal[\s\S]*?error=\{deleteError\}/);
  assert.match(mergedTabSource, /show\(mergedSourceDeleteConflictMessage\(error\), "info"\)/);
  assert.match(reviewsTabSource, /setMergeError\(error instanceof Error \? error\.message : "合并失败"\)/);
  assert.match(reviewsTabSource, /<ConfirmModal[\s\S]*?error=\{mergeError\}/);
  assert.doesNotMatch(reviewsTabSource, /show\(`已将|已标记为不是重复/);
  assert.match(videosPageSource, /setDeleteError\(e instanceof Error \? e\.message : "删除失败"\)/);
  assert.doesNotMatch(videosPageSource, /"已删除视频"|已删除视频，并清理源文件/);
});

test("merged videos label every merge reason the backend records", () => {
  for (const reason of [
    "content_hash",
    "sampled_sha256",
    "content_signature",
    "file_name_size",
    "content_frames",
    "title_duration_thumbnail",
  ]) {
    assert.ok(mergedTabSource.includes(`case "${reason}":`), `Expected a label for ${reason}`);
  }
  // Review merges keep their signature evidence; no "review" reason exists.
  assert.doesNotMatch(mergedTabSource, /case "(signature|review)":/);
  assert.match(mergedTabSource, /default:\s*return "依据未记录";/);
});

test("video source labels and merged filters include drives, crawlers, local uploads and telegram", () => {
  const drives = [
    { id: "d-quark", name: "夸克主力" },
    { id: LOCAL_UPLOAD_SOURCE_ID, name: "ignored-duplicate" },
  ] as Parameters<typeof mergedVideoSourceOptions>[0];
  const crawlers = [
    { id: "c-daily", name: "每日抓取" },
  ] as Parameters<typeof mergedVideoSourceOptions>[1];

  const names = buildVideoSourceNameMap(drives, crawlers);
  assert.equal(names.get("d-quark"), "夸克主力");
  assert.equal(names.get("c-daily"), "每日抓取");
  assert.equal(names.get(LOCAL_UPLOAD_SOURCE_ID), "本地存储");
  assert.equal(names.get(TELEGRAM_LOCAL_SOURCE_ID), "Telegram");

  assert.deepEqual(mergedVideoSourceOptions(drives, crawlers, false), [
    { value: "", label: "全部来源" },
    { value: "d-quark", label: "夸克主力" },
    { value: LOCAL_UPLOAD_SOURCE_ID, label: "本地存储" },
    { value: "c-daily", label: "每日抓取" },
  ]);
  assert.deepEqual(mergedVideoSourceOptions(drives, crawlers, true), [
    { value: "", label: "全部来源" },
    { value: "d-quark", label: "夸克主力" },
    { value: LOCAL_UPLOAD_SOURCE_ID, label: "本地存储" },
    { value: TELEGRAM_LOCAL_SOURCE_ID, label: "Telegram" },
    { value: "c-daily", label: "每日抓取" },
  ]);
  assert.match(videosPageSource, /<MergedVideosTab[\s\S]*?crawlers=\{crawlers\}/);
  assert.match(videosPageSource, /<DuplicateReviewsTab[\s\S]*?crawlers=\{crawlers\}/);
});
