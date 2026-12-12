import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render } from "./helpers/dom";
import { AuthProvider } from "../src/admin/AuthContext";
import { LoginPage } from "../src/admin/LoginPage";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, NEW_PASSWORD_PLACEHOLDER, validatePassword } from "../src/lib/passwordRules.ts";

test("password rule mirrors the backend policy and ignores empty input", () => {
  assert.equal(MIN_PASSWORD_LENGTH, 8);
  assert.equal(MAX_PASSWORD_LENGTH, 64);
  assert.equal(validatePassword(""), "");
  assert.equal(validatePassword("a".repeat(7)), "密码至少 8 位");
  assert.equal(validatePassword("a".repeat(8)), "");
  assert.equal(validatePassword("a".repeat(64)), "");
  assert.equal(validatePassword("a".repeat(65)), "密码过长");
  assert.equal(NEW_PASSWORD_PLACEHOLDER, "至少 8 位");
});

test("password length counts characters, and multi-byte input respects the bcrypt cap", () => {
  assert.equal(validatePassword("密".repeat(7)), "密码至少 8 位");
  assert.equal(validatePassword("密".repeat(8)), "");
  // Astral characters are one character each, not two UTF-16 units.
  assert.equal(validatePassword("😀".repeat(7)), "密码至少 8 位");
  assert.equal(validatePassword("密".repeat(24)), "");
  assert.equal(validatePassword("密".repeat(25)), "密码过长");
});

test("first-run setup enforces new passwords but login accepts older credentials", async (t) => {
  let required = true;
  const submitted: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    if (init.method === "POST") {
      submitted.push(path);
      return Response.json({ error: "test response" }, { status: 400 });
    }
    if (path === "/api/auth/me") return Response.json({ authenticated: false });
    if (path === "/api/auth/setup") return Response.json({ required });
    throw new Error(`Unexpected request: ${path}`);
  });
  for (required of [true, false]) {
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(LoginPage))));
    });
    const enter = (name: string, value: string) =>
      fireEvent.change(view.getByLabelText(name), { target: { value } });
    enter("用户名", "owner");
    enter("密码", "short7");
    if (required) enter("确认密码", "short7");
    const submit = view.container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    assert.equal(submit.disabled, required);
    if (required) {
      fireEvent.submit(submit.form!);
      assert.deepEqual(submitted, []);
      enter("密码", "abcdefgh");
      enter("确认密码", "abcdefgh");
    }
    await act(async () => { fireEvent.click(submit); });
    view.unmount();
  }
  assert.deepEqual(submitted, ["/api/auth/setup", "/api/auth/login"]);
});
