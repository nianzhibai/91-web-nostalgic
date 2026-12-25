import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import { act, fireEvent, render } from "./helpers/dom";
import { AuthProvider } from "../src/admin/AuthContext";
import { LoginPage } from "../src/admin/LoginPage";
import { validatePassword } from "../src/lib/passwordRules.ts";

test("password length counts characters, and multi-byte input respects the bcrypt cap", () => {
  assert.ok(validatePassword("密".repeat(7)));
  assert.equal(validatePassword("密".repeat(8)), "");
  // Astral characters are one character each, not two UTF-16 units.
  assert.ok(validatePassword("😀".repeat(7)));
  assert.equal(validatePassword("密".repeat(24)), "");
  assert.ok(validatePassword("密".repeat(25)));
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
