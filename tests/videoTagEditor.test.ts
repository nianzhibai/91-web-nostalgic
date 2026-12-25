import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState } from "react";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render, screen } from "./helpers/dom";
import { TagCloud } from "../src/components/TagCloud";
import { VideoInfoPanel } from "../src/components/VideoInfoPanel";
import { fetchTags, invalidateTagsCache, readCachedTags, updateVideoTags } from "../src/data/videos";
import { RouteActivityProvider } from "../src/lib/routeActivity";
import type { TagItem, VideoDetail } from "../src/types";

test("tag editor handles case differences consistently for selection, toggling, and creation", async () => {
  let savedTags: string[] | null = null;
  const videoWithLowercaseTag = {
    id: "v-2",
    title: "英文标签视频",
    tags: ["action"],
  } as unknown as VideoDetail;

  function Harness() {
    const [availableTags, setAvailableTags] = useState<TagItem[]>([
      { id: "1", label: "Action", count: 5 },
    ]);
    return createElement(VideoInfoPanel, {
      video: videoWithLowercaseTag,
      availableTags,
      async onCreateTag(label: string) {
        const canonical = label.toUpperCase();
        setAvailableTags((prev) => [...prev, { id: "2", label: canonical, count: 0 }]);
        return canonical;
      },
      async onTagsChange(tags: string[]) {
        savedTags = tags;
      },
    });
  }

  render(createElement(Harness));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "编辑标签" }));
  });

  // Existing tag "Action" matches video's "action" and unchecks cleanly without duplicating.
  const actionChip = screen.getByRole("button", { name: "Action" });
  assert.equal(actionChip.getAttribute("aria-pressed"), "true");
  await act(async () => {
    fireEvent.click(actionChip);
  });
  assert.equal(actionChip.getAttribute("aria-pressed"), "false");

  // Creating "sci-fi" when server returns "SCI-FI" floats and selects the canonical chip.
  const searchInput = screen.getByRole("textbox", { name: "搜索或新建标签" });
  await act(async () => {
    fireEvent.change(searchInput, { target: { value: "sci-fi" } });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
  });

  const created = screen.getByRole("button", { name: "SCI-FI" });
  assert.equal(created.getAttribute("aria-pressed"), "true");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
  });
  assert.deepEqual(savedTags, ["SCI-FI"]);
});

test("retained TagCloud refreshes after tag cache invalidation when route becomes active again", async (t) => {
  invalidateTagsCache();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let serverTags: TagItem[] = [{ id: "1", label: "动作", count: 5 }];
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify(serverTags), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    invalidateTagsCache();
  });

  const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));

  function Harness({ active }: { active: boolean }) {
    return createElement(
      MemoryRouter,
      null,
      createElement(
        RouteActivityProvider,
        { active },
        createElement(TagCloud, { linkBasePath: "/" })
      )
    );
  }

  const view = render(createElement(Harness, { active: true }));
  await act(async () => {
    await nextTick();
  });
  assert.equal(calls, 1);
  assert.ok(screen.getByRole("link", { name: "动作" }));
  assert.equal(screen.queryByRole("link", { name: "科幻" }), null);

  // Opening a video detail overlay retains HomePage in the background.
  view.rerender(createElement(Harness, { active: false }));
  serverTags = [
    { id: "1", label: "动作", count: 5 },
    { id: "2", label: "科幻", count: 1 },
  ];
  await act(async () => {
    invalidateTagsCache();
    await nextTick();
  });
  // Does not refetch while inactive and keeps existing tags mounted without flickering.
  assert.equal(calls, 1);
  assert.ok(screen.getByRole("link", { name: "动作" }));

  // Returning to HomePage activates the retained route and refreshes the tag cloud.
  await act(async () => {
    view.rerender(createElement(Harness, { active: true }));
    await nextTick();
  });
  assert.equal(calls, 2);
  assert.ok(screen.getByRole("link", { name: "动作" }));
  assert.ok(screen.getByRole("link", { name: "科幻" }));
});

test("a forced tag refresh supersedes a slower request and survives a later failure", async (t) => {
  invalidateTagsCache();
  t.after(invalidateTagsCache);
  const responses: Array<(response: Response) => void> = [];
  t.mock.method(globalThis, "fetch", () => new Promise<Response>(resolve => responses.push(resolve)));

  const stale = fetchTags();
  const fresh = fetchTags({ force: true });
  assert.equal(fetchTags({ force: true }), fresh);
  assert.equal(responses.length, 2);
  responses[1](Response.json([{ id: "new", label: "New", count: 1 }]));
  const tags = await fresh;
  responses[0](Response.json([]));
  await stale;
  assert.equal(readCachedTags(), tags);

  const failed = fetchTags({ force: true });
  responses[2](new Response("unavailable", { status: 400 }));
  await assert.rejects(failed);
  assert.equal(readCachedTags(), tags);
});

test("only a successful video tag change invalidates the tag cache", async (t) => {
  invalidateTagsCache();
  t.after(invalidateTagsCache);
  let accepted = false;
  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (input === "/api/tags") return Response.json([{ id: "tag", label: "Tag", count: 1 }]);
    return accepted ? Response.json({ id: "v1", tags: ["Tag"] }) : new Response(null, { status: 400 });
  });
  const tags = await fetchTags();
  await assert.rejects(updateVideoTags("v1", ["Tag"]));
  assert.equal(readCachedTags(), tags);
  accepted = true;
  await updateVideoTags("v1", ["Tag"]);
  assert.equal(readCachedTags(), null);
});
