import { registerHooks } from "node:module";
import { act, fireEvent, readTooltip, render, screen } from "./helpers/dom.ts";
import assert from "node:assert/strict";
import { createElement } from "react";
import test from "node:test";
import { ToastProvider } from "../src/components/ToastContext.tsx";
import { TooltipProvider } from "../src/components/Tooltip.tsx";
import type { AdminDrive } from "../src/admin/api.ts";
import { previewController } from "../src/lib/previewController.ts";

registerHooks({
  load(url, context, nextLoad) {
    if (new URL(url).pathname.endsWith(".png")) {
      return { format: "module", source: 'export default "";', shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { DriveGenerationPanel } = await import("../src/admin/drive/DriveComponents.tsx");

function makeDrive(overrides: Partial<AdminDrive> = {}): AdminDrive {
  return {
    id: "drive-1",
    kind: "p115",
    name: "115 网盘",
    rootId: "0",
    status: "ok",
    hasCredential: true,
    skipDirIds: [],
    generationParallelism: 0,
    thumbnailReadyCount: 10,
    thumbnailPendingCount: 1,
    thumbnailFailedCount: 0,
    thumbnailDurationPendingCount: 0,
    teaserReadyCount: 8,
    teaserPendingCount: 3,
    teaserFailedCount: 0,
    fingerprintReadyCount: 11,
    fingerprintPendingCount: 0,
    fingerprintFailedCount: 0,
    scanGenerationStatus: { state: "idle", queueLength: 0 },
    thumbnailGenerationStatus: { state: "idle", queueLength: 0 },
    previewGenerationStatus: { state: "idle", queueLength: 0 },
    fingerprintGenerationStatus: { state: "idle", queueLength: 0 },
    ...overrides,
  };
}

async function renderPanel(drive: AdminDrive, onGenerationUpdated = () => {}) {
  let rendered!: ReturnType<typeof render>;
  await act(async () => {
    rendered = render(
      createElement(
        TooltipProvider,
        null,
        createElement(
          ToastProvider,
          null,
          createElement(DriveGenerationPanel, {
            d: drive,
            onGenerationUpdated,
          })
        )
      )
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return rendered;
}

test("DriveGenerationPanel triggers unified drive generation and reports toast feedback", async (t) => {
  previewController.resetPolicy();
  const requests: Array<{ url: string; method?: string }> = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    requests.push({ url, method: init?.method });
    if (url === "/api/settings/preview") {
      return Response.json({ previewEnabled: true });
    }
    if (url === "/admin/api/drives/drive-1/generate") {
      return Response.json({ state: "started", message: "已触发资源生成" }, { status: 202 });
    }
    throw new Error(`unexpected request: ${url}`);
  });

  let updated = 0;
  const rendered = await renderPanel(makeDrive(), () => { updated += 1; });

  const trigger = screen.getByRole("button", { name: "生成资源" });
  assert.equal(screen.queryByRole("button", { name: "生成封面" }), null);
  assert.equal(screen.queryByRole("button", { name: "生成预览" }), null);
  assert.equal(screen.queryByRole("button", { name: "生成指纹" }), null);

  await act(async () => {
    fireEvent.click(trigger);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  assert.ok(
    requests.some((req) => req.url === "/admin/api/drives/drive-1/generate" && req.method === "POST")
  );
  assert.equal(updated, 1);
  assert.ok(screen.getByText("已触发资源生成"));
  rendered.unmount();
  previewController.resetPolicy();
});

test("DriveGenerationPanel marks idle preview column as disabled only when server confirms preview is off", async (t) => {
  previewController.resetPolicy();
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "/api/settings/preview") {
      return Response.json({ previewEnabled: false });
    }
    throw new Error(`unexpected request: ${url}`);
  });

  const rendered = await renderPanel(makeDrive());

  const disabledStatus = screen.getByText("已关闭");
  assert.equal(await readTooltip(disabledStatus), "预览视频生成已关闭");

  await act(async () => {
    rendered.rerender(
      createElement(
        TooltipProvider,
        null,
        createElement(
          ToastProvider,
          null,
          createElement(DriveGenerationPanel, {
            d: makeDrive({
              previewGenerationStatus: { state: "generating", queueLength: 2, currentTitle: "Sample Clip" },
            }),
            onGenerationUpdated: () => {},
          })
        )
      )
    );
  });
  assert.equal(screen.queryByText("已关闭"), null);
  assert.ok(screen.getByText("生成中"));
  rendered.unmount();
  previewController.resetPolicy();
});

test("DriveGenerationPanel does not mark preview column as disabled when settings fetch fails", async (t) => {
  previewController.resetPolicy();
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));

  const rendered = await renderPanel(makeDrive());

  assert.equal(screen.queryByText("已关闭"), null);
  assert.equal(screen.getAllByText("空闲").length, 4);
  rendered.unmount();
  previewController.resetPolicy();
});
