import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useState } from "react";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render, screen } from "./helpers/dom";
import { TagCloud } from "../src/components/TagCloud";
import { VideoInfoPanel } from "../src/components/VideoInfoPanel";
import { invalidateTagsCache } from "../src/data/videos";
import { RouteActivityProvider } from "../src/lib/routeActivity";
import type { TagItem, VideoDetail } from "../src/types";

const sampleVideo = {
  id: "v-1",
  title: "示例视频",
  tags: ["动作"],
} as unknown as VideoDetail;

test("tag editor refreshes on open, filters tags, and creates and selects a new tag inline", async () => {
  let openCalls = 0;
  let createdLabels: string[] = [];
  let savedTags: string[] | null = null;

  function Harness() {
    const [availableTags, setAvailableTags] = useState<TagItem[]>([
      { id: "1", label: "动作", count: 5 },
      { id: "2", label: "喜剧", count: 3 },
    ]);
    return createElement(VideoInfoPanel, {
      video: sampleVideo,
      availableTags,
      onOpenTagEditor() {
        openCalls += 1;
      },
      async onCreateTag(label: string) {
        createdLabels.push(label);
        setAvailableTags((prev) => [...prev, { id: "3", label, count: 0 }]);
        return label;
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
  assert.equal(openCalls, 1);

  const searchInput = screen.getByRole("textbox", { name: "搜索或新建标签" });

  // Existing tag match (case-insensitive) hides the inline create action.
  await act(async () => {
    fireEvent.change(searchInput, { target: { value: " 动作 " } });
  });
  assert.equal(screen.queryByRole("button", { name: "新建" }), null);
  assert.equal(screen.queryByRole("button", { name: "喜剧" }), null);
  assert.ok(screen.getByRole("button", { name: "动作" }));

  // Typing an unknown tag shows the create action; creating auto-selects it and floats it first.
  await act(async () => {
    fireEvent.change(searchInput, { target: { value: "科幻" } });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
  });
  assert.deepEqual(createdLabels, ["科幻"]);
  assert.equal((searchInput as HTMLInputElement).value, "");

  const chips = Array.from(document.querySelectorAll<HTMLButtonElement>(".vd-tag-editor__chip"));
  assert.equal(chips[0]?.textContent, "科幻");
  assert.equal(chips[0]?.getAttribute("aria-pressed"), "true");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
  });
  assert.deepEqual(savedTags, ["动作", "科幻"]);
});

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

  const chips = Array.from(document.querySelectorAll<HTMLButtonElement>(".vd-tag-editor__chip"));
  assert.equal(chips[0]?.textContent, "SCI-FI");
  assert.equal(chips[0]?.getAttribute("aria-pressed"), "true");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
  });
  assert.deepEqual(savedTags, ["SCI-FI"]);
});

test("tag editor keeps focus in the search input across consecutive tag creation", async () => {
  let resolveCreate!: (label: string) => void;

  function Harness() {
    const [availableTags, setAvailableTags] = useState<TagItem[]>([
      { id: "1", label: "动作", count: 5 },
    ]);
    return createElement(VideoInfoPanel, {
      video: sampleVideo,
      availableTags,
      onCreateTag(label: string) {
        return new Promise<string>((resolve) => {
          resolveCreate = (created) => {
            setAvailableTags((prev) => [...prev, { id: created, label: created, count: 0 }]);
            resolve(created);
          };
        }).then(() => label);
      },
      async onTagsChange() {},
    });
  }

  const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));

  render(createElement(Harness));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "编辑标签" }));
    await nextTick();
  });

  const searchInput = screen.getByRole("textbox", { name: "搜索或新建标签" }) as HTMLInputElement;
  searchInput.focus();
  await act(async () => {
    fireEvent.change(searchInput, { target: { value: "科幻" } });
  });
  await act(async () => {
    fireEvent.keyDown(searchInput, { key: "Enter" });
  });

  // While the request is pending the input stays focused but cannot be edited.
  assert.equal(searchInput.readOnly, true);
  assert.equal(searchInput.disabled, false);
  assert.strictEqual(document.activeElement, searchInput);

  await act(async () => {
    resolveCreate("科幻");
    await nextTick();
  });

  assert.equal(searchInput.readOnly, false);
  assert.equal(searchInput.value, "");
  assert.strictEqual(document.activeElement, searchInput);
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
