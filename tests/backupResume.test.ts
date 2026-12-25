import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import { act, render } from "./helpers/dom";
import { BackupPage } from "../src/admin/BackupPage";
import { AuthProvider } from "../src/admin/AuthContext";
import { ToastProvider } from "../src/components/ToastContext";

const resumeKey = "video-site-91-backup-upload-v1";
const hint = { id: "upload-1", fileName: "backup.zip", size: 1024, lastModified: 1 };

for (const { status, readOnly, kept } of [
  { status: 200, readOnly: true, kept: true },
  { status: 503, readOnly: false, kept: true },
  { status: 404, readOnly: false, kept: false },
]) {
  test(`checking a backup upload ${kept ? "keeps" : "clears"} its resume hint on HTTP ${status}`, async (t) => {
    localStorage.setItem(resumeKey, JSON.stringify(hint));
    const write = t.mock.method(window.Storage.prototype, "setItem");
    if (readOnly) {
      const deny = () => { throw new Error("Storage is read-only"); };
      write.mock.mockImplementation(deny);
      t.mock.method(window.Storage.prototype, "removeItem", deny);
    }

    let checked = false;
    t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
      switch (String(input)) {
        case "/api/auth/me":
          return Response.json({ authenticated: true, role: "admin" });
        case "/admin/api/backups":
          return Response.json({ backups: [] });
        case "/admin/api/backup-transfers":
        case "/admin/api/backup-receives":
          return Response.json([]);
        case "/admin/api/backup-uploads/upload-1":
          checked = true;
          return status === 200
            ? Response.json({ ...hint, state: "uploading", received: [], totalChunks: 1, chunkSize: 1024 })
            : Response.json({ error: "unavailable" }, { status });
        default:
          throw new Error(`Unexpected request: ${input}`);
      }
    });
    await act(async () => {
      render(createElement(MemoryRouter, null,
        createElement(AuthProvider, { children:
          createElement(ToastProvider, { children: createElement(BackupPage) }),
        }),
      ));
    });

    assert.equal(checked, true);
    assert.equal(write.mock.callCount(), 0);
    assert.equal(localStorage.getItem(resumeKey), kept ? JSON.stringify(hint) : null);
  });
}
