import assert from "node:assert/strict";
import test from "node:test";
import {
  deleteVideos,
  deleteVideoWithSources,
  planSourceDeletions,
} from "../src/admin/videoDeletion.ts";
import { isVideoDeleted } from "../src/lib/videoDeletions.ts";

type Call = { method: string; path: string; body?: unknown };
type Route = (call: Call) => Response | Promise<Response>;

const single = (fileName: string, groupRevision = `rev-${fileName}`) => ({
  sources: [{ driveId: "d1", fileId: fileName, fileName }],
  groupRevision,
  requiresConfirmation: false,
});

const multi = (groupRevision: string) => ({
  sources: [
    { driveId: "d1", fileId: "a", fileName: "a.mp4" },
    { driveId: "d2", fileId: "b", fileName: "b.mp4" },
  ],
  groupRevision,
  requiresConfirmation: true,
});

const scopeChanged = () =>
  Response.json({ code: "deletion_scope_changed", error: "scope changed" }, { status: 409 });

const deleted = (deletedSource = true) => Response.json({ ok: true, deletedSource });

function mockAPI(t: test.TestContext, route: Route) {
  const calls: Call[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  t.mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
    const call: Call = {
      method: init?.method ?? "GET",
      path: new URL(String(input), "http://local").pathname,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await Promise.resolve();
      return await route(call);
    } finally {
      inFlight--;
    }
  });
  return { calls, maxInFlight: () => maxInFlight };
}

const deletes = (calls: Call[]) => calls.filter((call) => call.method === "DELETE");

test("a single-file source deletion runs against the previewed revision", async (t) => {
  const api = mockAPI(t, ({ method }) => (method === "GET" ? Response.json(single("one.mp4", "rev-1")) : deleted()));

  const outcome = await deleteVideoWithSources("single-file");

  assert.deepEqual(outcome, { status: "deleted", deletedSource: true });
  assert.deepEqual(deletes(api.calls), [
    { method: "DELETE", path: "/admin/api/videos/single-file", body: { deleteSource: true, groupRevision: "rev-1" } },
  ]);
  assert.equal(isVideoDeleted("single-file"), true);
});

test("duplicate source files stop for a choice, then delete with that choice", async (t) => {
  const api = mockAPI(t, ({ method }) => (method === "GET" ? Response.json(multi("rev-2")) : deleted()));

  const first = await deleteVideoWithSources("multi-file");
  assert.equal(first.status, "choose");
  assert.equal(deletes(api.calls).length, 0);
  assert.equal(isVideoDeleted("multi-file"), false);

  if (first.status !== "choose") return;
  const second = await deleteVideoWithSources("multi-file", { preview: first.preview, includeDuplicates: true });
  assert.deepEqual(second, { status: "deleted", deletedSource: true });
  assert.deepEqual(deletes(api.calls)[0].body, {
    deleteSource: true,
    groupRevision: "rev-2",
    includeDuplicates: true,
  });
});

test("a changed scope deletes nothing and returns the fresh state", async (t) => {
  let freshPreview: object = multi("rev-new");
  mockAPI(t, ({ method }) => (method === "GET" ? Response.json(freshPreview) : scopeChanged()));

  const stale = multi("rev-old");
  const choose = await deleteVideoWithSources("changing", { preview: stale, includeDuplicates: false });
  assert.equal(choose.status, "choose");
  assert.equal(choose.status === "choose" && choose.scopeChanged, true);
  assert.equal(choose.status === "choose" && choose.preview.groupRevision, "rev-new");

  freshPreview = single("left.mp4");
  const reconfirm = await deleteVideoWithSources("changing", { preview: stale, includeDuplicates: false });
  assert.deepEqual(reconfirm, { status: "scope-changed" });
  assert.equal(isVideoDeleted("changing"), false);
});

test("batch source deletion never deletes a video whose scope is unknown and explains every failure", async (t) => {
  const api = mockAPI(t, ({ method, path }) => {
    const id = decodeURIComponent(path.split("/")[4]);
    if (method === "GET") {
      if (id === "batch-unreadable") return Response.json({ error: "preview broke" }, { status: 500 });
      if (id === "batch-multi") return Response.json(multi(`rev-${id}`));
      return Response.json(single(`${id}.mp4`));
    }
    if (id === "batch-changed") return scopeChanged();
    return deleted();
  });
  const ids = ["batch-ok", "batch-unreadable", "batch-changed", "batch-multi"];

  const plan = await planSourceDeletions(ids);
  assert.deepEqual([...plan.unreadable.keys()], ["batch-unreadable"]);

  const result = await deleteVideos(ids, { deleteSource: true, plan });

  assert.deepEqual([...result.deleted], ["batch-ok"]);
  assert.equal(result.deletedSources, 1);
  assert.deepEqual(
    result.failures.map((failure) => failure.id),
    ["batch-unreadable", "batch-changed", "batch-multi"]
  );
  assert.match(result.failures[0].reason, /无法读取源文件范围：preview broke/);
  assert.match(result.failures[1].reason, /源文件范围已变化/);
  assert.match(result.failures[2].reason, /需要先选择删除范围/);
  assert.deepEqual(
    deletes(api.calls).map((call) => call.path),
    ["/admin/api/videos/batch-ok", "/admin/api/videos/batch-changed"]
  );
  assert.equal(isVideoDeleted("batch-unreadable"), false);
  assert.equal(isVideoDeleted("batch-multi"), false);
});

test("batch deletion applies the duplicates choice only to multi-file videos, one request at a time", async (t) => {
  const api = mockAPI(t, ({ method, path }) => {
    const id = decodeURIComponent(path.split("/")[4]);
    if (method === "GET") return Response.json(id === "choice-multi" ? multi("rev-m") : single(`${id}.mp4`, "rev-s"));
    return deleted();
  });
  const ids = ["choice-single", "choice-multi"];

  const plan = await planSourceDeletions(ids);
  const result = await deleteVideos(ids, { deleteSource: true, plan, includeDuplicates: false });

  assert.equal(result.failures.length, 0);
  assert.deepEqual(
    deletes(api.calls).map((call) => call.body),
    [
      { deleteSource: true, groupRevision: "rev-s" },
      { deleteSource: true, groupRevision: "rev-m", includeDuplicates: false },
    ]
  );
  assert.equal(api.maxInFlight(), 1);
});

test("batch planning and deletion report monotonic progress across successes and failures", async (t) => {
  mockAPI(t, ({ method, path }) => {
    const id = decodeURIComponent(path.split("/")[4]);
    if (method === "GET") {
      if (id === "prog-unreadable") return Response.json({ error: "boom" }, { status: 500 });
      return Response.json(single(`${id}.mp4`));
    }
    if (id === "prog-changed") return scopeChanged();
    return deleted();
  });
  const ids = ["prog-ok", "prog-unreadable", "prog-changed"];
  const planSteps: Array<{ completed: number; total: number }> = [];
  const deleteSteps: Array<{ completed: number; total: number }> = [];

  const plan = await planSourceDeletions(ids, (step) => planSteps.push(step));
  await deleteVideos(ids, { deleteSource: true, plan }, (step) => deleteSteps.push(step));

  const expected = [
    { completed: 0, total: 3 },
    { completed: 1, total: 3 },
    { completed: 2, total: 3 },
    { completed: 3, total: 3 },
  ];
  assert.deepEqual(planSteps, expected);
  assert.deepEqual(deleteSteps, expected);
});
