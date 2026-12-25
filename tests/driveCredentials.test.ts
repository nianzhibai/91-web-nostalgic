import assert from "node:assert/strict";
import test from "node:test";

import {
  changedCredentialValues,
  driveCredentialsForForm,
  driveCredentialError,
} from "../src/admin/drive/credentials.ts";
import {
  ONEDRIVE_AUTH_MODE_CUSTOM_APP,
  ONEDRIVE_AUTH_MODE_OPENLIST_API,
} from "../src/admin/drive/onedriveAuth.ts";

test("Google Drive web account selection accepts an index and can reset to the default", () => {
  for (const isNew of [true, false]) {
    for (const index of ["", "0", "3", " 3 "]) {
      assert.equal(driveCredentialError("googledrive", { playback_auth_user: index }, isNew), null);
    }
    for (const index of ["-1", "1.5", "account", "4294967296", "3\r\nX-Other: value"]) {
      const error = driveCredentialError("googledrive", { playback_auth_user: index }, isNew);
      assert.equal(error?.field, "playback_auth_user");
    }
  }
});

test("onedrive edit forms infer auth mode for existing records", () => {
  assert.equal(
    driveCredentialsForForm("onedrive", { refresh_token: "refresh" }).auth_mode,
    ONEDRIVE_AUTH_MODE_OPENLIST_API
  );
  assert.equal(
    driveCredentialsForForm("onedrive", {
      client_id: "custom-client-id",
      client_secret: "custom-client-secret",
      refresh_token: "refresh",
    }).auth_mode,
    ONEDRIVE_AUTH_MODE_CUSTOM_APP
  );
});

test("onedrive rejects an incomplete custom app on create and edit", () => {
  const app = { auth_mode: ONEDRIVE_AUTH_MODE_CUSTOM_APP, refresh_token: "refresh" };
  for (const isNew of [true, false]) {
    const noSecret = driveCredentialError("onedrive", { ...app, client_id: "id" }, isNew);
    const noId = driveCredentialError("onedrive", { ...app, client_secret: "secret" }, isNew);
    assert.equal(noSecret?.field, "client_secret");
    assert.equal(noId?.field, "client_id");
  }
});

test("credential edit payload contains only changed editable values", () => {
  const initial = {
    username: "old-user",
    password: "old-password",
    refresh_token: "old-refresh",
    access_token: "runtime-access",
    captcha_token: "runtime-captcha",
    device_id: "runtime-device",
  };
  const current = {
    ...initial,
    username: "new-user",
    access_token: "newer-runtime-access",
  };

  assert.deepEqual(
    changedCredentialValues(current, initial, [
      "refresh_token",
      "username",
      "password",
    ]),
    { username: "new-user" }
  );
});
