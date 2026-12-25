import "./helpers/dom-environment";
import assert from "node:assert/strict";
import test from "node:test";
import { copyTextToClipboard } from "../src/lib/clipboard.ts";

test("denied clipboard permission falls back to selection and restores the previous focus", async (t) => {
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  const originalExecCommand = Object.getOwnPropertyDescriptor(document, "execCommand");
  const button = document.createElement("button");
  document.body.append(button);
  t.after(() => {
    button.remove();
    if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
    if (originalExecCommand) Object.defineProperty(document, "execCommand", originalExecCommand);
    else Reflect.deleteProperty(document, "execCommand");
  });
  button.focus();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async () => { throw new Error("Permission denied"); } },
  });
  let selected = "";
  document.execCommand = command => {
    const field = document.activeElement as HTMLTextAreaElement;
    selected = field.value.slice(field.selectionStart, field.selectionEnd);
    return command === "copy";
  };

  assert.equal(await copyTextToClipboard("runtime log"), true);
  assert.equal(selected, "runtime log");
  assert.equal(document.querySelector("textarea"), null);
  assert.ok(document.activeElement === button);
});
