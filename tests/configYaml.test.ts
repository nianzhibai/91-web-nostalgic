import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_DRAFT,
  applyVisualFields,
  changedVisualFields,
  configDocument,
  parseConfig,
  type SettingsDraft,
  type VisualField,
} from "../src/admin/settings/configYaml";
import { buildConfigDiff } from "../src/admin/settings/configDiff";

const nightlyDisabled = new Set<VisualField>(["nightlyDisabled"]);
const nightlyStartTime = new Set<VisualField>(["nightlyStartTime"]);
const nightlyTimezone = new Set<VisualField>(["nightlyTimezone"]);
const generationConcurrency = new Set<VisualField>(["generationConcurrency"]);

test("global preview switch defaults on and rejects non-boolean YAML", () => {
  assert.equal(parseConfig("").draft.previewEnabled, true);
  assert.equal(parseConfig("preview: { enabled: false }").draft.previewEnabled, false);
  assert.throws(() => parseConfig('preview: { enabled: "false" }'), /preview.enabled/);
});

test("global preview switch round-trips through visual edits without changing other fields", () => {
  for (const source of [
    "# keep\npreview:\n  enabled: true # hot reload\n  width: 480\n",
    "preview: { width: 480 }\n",
    "preview:\n",
    "preview: null\n",
    "generation: { concurrency: 3 }\n",
  ]) {
    const before = parseConfig(source).draft;
    const draft = { ...before, previewEnabled: false };
    const fields = changedVisualFields(before, draft);
    assert.deepEqual([...fields], ["previewEnabled"]);
    const updated = applyVisualFields(source, draft, fields);
    assert.deepEqual(parseConfig(updated).draft, draft);
    assert.equal(
      configDocument(updated).getIn(["preview", "width"]),
      configDocument(source).getIn(["preview", "width"])
    );
    if (source.includes("# hot reload")) {
      assert.equal(updated, source.replace("enabled: true", "enabled: false"));
    }
  }
});

test("search directory matching defaults off and rejects non-boolean YAML", () => {
  assert.equal(DEFAULT_DRAFT.searchMatchDirectory, false);
  assert.equal(parseConfig("").draft.searchMatchDirectory, false);
  assert.equal(parseConfig("search: { match_directory: true }").draft.searchMatchDirectory, true);
  assert.throws(() => parseConfig('search: { match_directory: "true" }'), /search.match_directory/);
  assert.throws(() => parseConfig("search: true"), /search 必须是映射对象/);
});

test("search directory matching round-trips through visual edits without changing other fields", () => {
  for (const source of [
    "# keep\nsearch:\n  # hot reload\n  match_directory: false\n",
    "search: { match_directory: false }\n",
    "search:\n",
    "search: null\n",
    "preview: { enabled: true }\n",
    "",
  ]) {
    const before = parseConfig(source).draft;
    const draft = { ...before, searchMatchDirectory: true };
    const fields = changedVisualFields(before, draft);
    assert.deepEqual([...fields], ["searchMatchDirectory"]);
    const updated = applyVisualFields(source, draft, fields);
    assert.deepEqual(parseConfig(updated).draft, draft);
    assert.equal(configDocument(updated).getIn(["search", "match_directory"]), true);
    if (source.includes("# hot reload")) {
      assert.equal(updated, source.replace("match_directory: false", "match_directory: true"));
    }
  }
});

test("log max total size defaults to 30 MB and validates integer bounds", () => {
  assert.equal(DEFAULT_DRAFT.logMaxTotalSizeMB, 30);
  assert.equal(parseConfig("").draft.logMaxTotalSizeMB, 30);
  assert.equal(parseConfig("logging: { max_total_size_mb: 30 }").draft.logMaxTotalSizeMB, 30);
  assert.equal(parseConfig("logging: { max_total_size_mb: 256 }").draft.logMaxTotalSizeMB, 256);
  assert.equal(parseConfig("logging: { max_total_size_mb: 500 }").draft.logMaxTotalSizeMB, 500);
  assert.equal(parseConfig("logging: { max_total_size_mb: 0 }").draft.logMaxTotalSizeMB, 30);
  for (const invalid of [-1, 29, 501, 30.5, '"30"']) {
    assert.throws(
      () => parseConfig(`logging:\n  max_total_size_mb: ${invalid}\n`),
      /logging\.max_total_size_mb 必须是 30-500 之间的整数/
    );
  }
  assert.throws(() => parseConfig("logging: true\n"), /logging 必须是映射对象/);
  assert.throws(() => parseConfig("logging: []\n"), /logging 必须是映射对象/);
});

test("log max total size round-trips through visual edits without changing other fields", () => {
  for (const source of [
    "# keep\nlogging:\n  level: info\n  # hot reload\n  max_total_size_mb: 30 # MiB\n  retention_days: 14\n",
    "logging: { level: info, max_total_size_mb: 30 }\n",
    "logging: { max_total_size_mb: 0 }\n",
    "logging:\n",
    "logging: null\n",
    "preview: { enabled: true }\n",
    "",
  ]) {
    const before = parseConfig(source).draft;
    const draft = { ...before, logMaxTotalSizeMB: 128 };
    const fields = changedVisualFields(before, draft);
    assert.deepEqual([...fields], ["logMaxTotalSizeMB"]);
    const updated = applyVisualFields(source, draft, fields);
    assert.deepEqual(parseConfig(updated).draft, draft);
    assert.equal(configDocument(updated).getIn(["logging", "max_total_size_mb"]), 128);
    assert.equal(
      configDocument(updated).getIn(["logging", "retention_days"]),
      configDocument(source).getIn(["logging", "retention_days"])
    );
    if (source.includes("# hot reload")) {
      assert.equal(updated, source.replace("max_total_size_mb: 30", "max_total_size_mb: 128"));
    }
  }
});

function settingsDraft(overrides: Partial<SettingsDraft> = {}): SettingsDraft {
  return { ...DEFAULT_DRAFT, ...overrides };
}

function updateNightlyDisabled(source: string, value = true) {
  return applyVisualFields(
    source,
    settingsDraft({ nightlyDisabled: value }),
    nightlyDisabled
  );
}

function updateStartTime(source: string, value = "02:00") {
  return applyVisualFields(
    source,
    settingsDraft({ nightlyStartTime: value }),
    nightlyStartTime
  );
}


function updateTimezone(source: string, value = "Asia/Shanghai") {
  return applyVisualFields(
    source,
    settingsDraft({ nightlyTimezone: value }),
    nightlyTimezone
  );
}

function updateGenerationConcurrency(source: string, value = 3) {
  return applyVisualFields(
    source,
    settingsDraft({ generationConcurrency: value }),
    generationConcurrency
  );
}

test("visual config updates only the start_time scalar in the original YAML", () => {
  const source = [
    "scanner:",
    '  video_extensions: [".mp4", ".mkv", ".mov", ".webm", ".avi"]',
    "nightly:",
    "  # keep the schedule comment",
    "  start_time: 01:00 # hot reload",
    "preview:",
    '  ffmpeg_path: "ffmpeg"',
    "",
  ].join("\n");

  const updated = updateStartTime(source);
  assert.equal(
    updated,
    source.replace("start_time: 01:00", "start_time: 02:00")
  );

  const diff = buildConfigDiff(source, updated);
  assert.equal(diff.additions, 1);
  assert.equal(diff.deletions, 1);
  assert.deepEqual(
    diff.hunks.flatMap((hunk) => hunk.lines)
      .filter((line) => line.kind !== "context")
      .map((line) => line.content),
    ["  start_time: 01:00 # hot reload", "  start_time: 02:00 # hot reload"]
  );
});

test("visual config preserves scalar quoting and CRLF line endings", () => {
  assert.equal(
    updateStartTime('nightly:\n  start_time: "01:00" # keep\n'),
    'nightly:\n  start_time: "02:00" # keep\n'
  );
  assert.equal(
    updateStartTime("nightly:\n  start_time: '01:00'\n"),
    "nightly:\n  start_time: '02:00'\n"
  );
  assert.equal(
    updateStartTime("nightly:\r\n  enabled: true\r\ntail: ok\r\n"),
    "nightly:\r\n  enabled: true\r\n  start_time: 02:00\r\ntail: ok\r\n"
  );
});

test("visual config migrates cron_hour in place without reserializing neighbors", () => {
  assert.equal(
    updateStartTime(
      "nightly:\n  # legacy schedule\n  cron_hour: 1 # keep\n  enabled: true\n"
    ),
    "nightly:\n  # legacy schedule\n  start_time: 02:00 # keep\n  enabled: true\n"
  );

  assert.equal(
    updateStartTime(
      "nightly:\n  start_time: 01:00\n  cron_hour: 1\n  enabled: true\n"
    ),
    "nightly:\n  start_time: 02:00\n  enabled: true\n"
  );
});

test("visual config inserts missing fields within block and flow mappings", () => {
  assert.equal(
    updateStartTime("nightly:\n  enabled: true\npreview: true\n"),
    "nightly:\n  enabled: true\n  start_time: 02:00\npreview: true\n"
  );
  assert.equal(
    updateStartTime("nightly: { enabled: true }\ntail: ok\n"),
    "nightly: { enabled: true, start_time: 02:00 }\ntail: ok\n"
  );
  assert.equal(
    updateStartTime("head: ok\n"),
    "head: ok\nnightly:\n  start_time: 02:00\n"
  );
});

test("visual config keeps YAML valid for an empty time input without touching other fields", () => {
  const source = 'video_extensions: [".mp4", ".mkv"]\nnightly:\n  start_time: 01:00\n';
  const updated = updateStartTime(source, "");

  assert.equal(
    updated,
    'video_extensions: [".mp4", ".mkv"]\nnightly:\n  start_time: ""\n'
  );
  assert.doesNotThrow(() => configDocument(updated));
});

test("visual config returns the exact source when no visual field is dirty", () => {
  const source = 'video_extensions: [".mp4", ".mkv"]\n';
  assert.equal(
    applyVisualFields(
      source,
      settingsDraft({ nightlyStartTime: "02:00" }),
      new Set()
    ),
    source
  );
});

test("visual config reads and validates the explicit nightly timezone", () => {
  assert.equal(parseConfig("{}\n").draft.nightlyTimezone, "Asia/Shanghai");
  assert.equal(
    parseConfig("nightly:\n  timezone: Asia/Shanghai\n").draft.nightlyTimezone,
    "Asia/Shanghai"
  );
  assert.throws(
    () => parseConfig("nightly:\n  timezone: Local\n"),
    /nightly\.timezone 必须是有效的 IANA 时区名/
  );
  assert.throws(
    () => parseConfig("nightly:\n  timezone: Mars\/Olympus\n"),
    /nightly\.timezone 必须是有效的 IANA 时区名/
  );
});

test("visual config edits only the timezone scalar and preserves YAML style", () => {
  assert.equal(
    updateTimezone('nightly:\n  timezone: "Etc/UTC" # keep\n'),
    'nightly:\n  timezone: "Asia/Shanghai" # keep\n'
  );
  assert.equal(
    updateTimezone("nightly: { start_time: 01:00 }\ntail: ok\n"),
    "nightly: { start_time: 01:00, timezone: Asia/Shanghai }\ntail: ok\n"
  );
  assert.equal(
    updateTimezone("head: ok\n"),
    "head: ok\nnightly:\n  timezone: Asia/Shanghai\n"
  );
});

test("visual config reads and validates the nightly stop switch", () => {
  assert.equal(parseConfig("{}\n").draft.nightlyDisabled, false);
  assert.equal(
    parseConfig("nightly:\n  disabled: true\n").draft.nightlyDisabled,
    true
  );
  assert.equal(
    parseConfig("nightly:\n  disabled: false\n").draft.nightlyDisabled,
    false
  );
  assert.throws(
    () => parseConfig('nightly:\n  disabled: "true"\n'),
    /nightly\.disabled 必须是布尔值/
  );
});

test("visual config updates only the nightly disabled boolean", () => {
  const source = [
    "nightly:",
    "  # keep the schedule comment",
    "  disabled: false # hot reload",
    "  start_time: 01:00",
    "future:",
    "  keep: yes",
    "",
  ].join("\n");
  assert.equal(
    updateNightlyDisabled(source),
    source.replace("disabled: false", "disabled: true")
  );
});

test("visual config inserts nightly disabled into block, flow, and empty mappings", () => {
  assert.equal(
    updateNightlyDisabled("nightly:\n  start_time: 01:00\ntail: ok\n"),
    "nightly:\n  start_time: 01:00\n  disabled: true\ntail: ok\n"
  );
  assert.equal(
    updateNightlyDisabled("nightly: { start_time: 01:00 }\ntail: ok\n"),
    "nightly: { start_time: 01:00, disabled: true }\ntail: ok\n"
  );
  assert.equal(
    updateNightlyDisabled("nightly:\ntail: ok\n"),
    "nightly:\n  disabled: true\ntail: ok\n"
  );
  assert.equal(
    updateNightlyDisabled("head: ok\n"),
    "head: ok\nnightly:\n  disabled: true\n"
  );
});

test("visual config reads and validates unified generation concurrency", () => {
  assert.equal(parseConfig("{}\n").draft.generationConcurrency, 1);
  assert.equal(
    parseConfig("generation:\n  concurrency: 3\n").draft.generationConcurrency,
    3
  );
  assert.equal(
    parseConfig("generation:\n  concurrency: 5\n").draft.generationConcurrency,
    5
  );
  for (const invalid of [0, -1, 6, 1.5]) {
    assert.throws(
      () => parseConfig(`generation:\n  concurrency: ${invalid}\n`),
      /generation\.concurrency 必须是 1-5 之间的整数/
    );
  }
  assert.throws(
    () => parseConfig('generation:\n  concurrency: "3"\n'),
    /generation\.concurrency 必须是 1-5 之间的整数/
  );
  assert.throws(() => parseConfig("generation: true\n"), /generation 必须是映射对象/);
  assert.throws(() => parseConfig("generation: []\n"), /generation 必须是映射对象/);
});

test("visual config updates only generation concurrency and preserves YAML layout", () => {
  const source = [
    "generation:",
    "  # keep generation settings",
    "  concurrency: 1 # hot reload",
    "  use_gpu: false",
    "future:",
    "  keep: yes",
    "",
  ].join("\n");
  assert.equal(
    updateGenerationConcurrency(source),
    source.replace("concurrency: 1", "concurrency: 3")
  );
  assert.equal(
    updateGenerationConcurrency("generation: { use_gpu: false }\ntail: ok\n"),
    "generation: { use_gpu: false, concurrency: 3 }\ntail: ok\n"
  );
  assert.equal(
    updateGenerationConcurrency("head: ok\n"),
    "head: ok\ngeneration:\n  concurrency: 3\n"
  );
  assert.equal(
    updateGenerationConcurrency("generation:\r\n  concurrency: 1 # hot reload\r\n", 4),
    "generation:\r\n  concurrency: 4 # hot reload\r\n"
  );
  for (const empty of ["generation: null\n", "generation: # keep\n", "{ generation: {} }\n"]) {
    assert.equal(parseConfig(updateGenerationConcurrency(empty, 2)).draft.generationConcurrency, 2);
  }
});

test("visual config applies multiple missing YAML fields without overlapping edits", () => {
  const fields = new Set<VisualField>([
    "nightlyDisabled",
    "nightlyStartTime",
    "nightlyTimezone",
    "generationConcurrency",
  ]);
  assert.equal(
    applyVisualFields(
      "head: ok\n",
      settingsDraft({
        nightlyDisabled: true,
        nightlyStartTime: "03:30",
        generationConcurrency: 3,
      }),
      fields
    ),
    "head: ok\nnightly:\n  disabled: true\n  start_time: 03:30\n  timezone: Asia/Shanghai\ngeneration:\n  concurrency: 3\n"
  );
});

test("changed visual fields includes the nightly stop switch", () => {
  assert.deepEqual(
    changedVisualFields(
      settingsDraft(),
      settingsDraft({ nightlyDisabled: true })
    ),
    new Set<VisualField>(["nightlyDisabled"])
  );
});

test("changed visual fields includes the nightly timezone", () => {
  assert.deepEqual(
    changedVisualFields(
      settingsDraft({ nightlyTimezone: "Etc/UTC" }),
      settingsDraft()
    ),
    new Set<VisualField>(["nightlyTimezone"])
  );
});

test("changed visual fields includes generation concurrency", () => {
  assert.deepEqual(
    changedVisualFields(
      settingsDraft({ generationConcurrency: 1 }),
      settingsDraft({ generationConcurrency: 4 })
    ),
    new Set<VisualField>(["generationConcurrency"])
  );
});

test("retired per-step generation concurrency keys do not control generation.concurrency", () => {
  const source = "preview: { concurrency: 5 }\ngeneration: { thumbnail_concurrency: 2, preview_concurrency: 4, fingerprint_concurrency: 3 }\n";
  const draft = parseConfig(source).draft;
  assert.equal(draft.generationConcurrency, 1);
  const updated = updateGenerationConcurrency(source, 3);
  assert.equal(parseConfig(updated).draft.generationConcurrency, 3);
  assert.match(updated, /concurrency: 3/);
});
