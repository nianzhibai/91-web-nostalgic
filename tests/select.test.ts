import { act, fireEvent, render, screen } from "./helpers/dom.ts";
import assert from "node:assert/strict";
import { createElement, useState } from "react";
import test from "node:test";
import { Select, type SelectOption } from "../src/components/Select.tsx";
import { Modal } from "../src/admin/Modal.tsx";

const OPTIONS: SelectOption[] = [
  { value: "", label: "全部来源" },
  { value: "drive-a", label: "网盘 A" },
  { value: "drive-b", label: "网盘 B", disabled: true },
];

function ControlledSelect({ initial = "", onChange }: { initial?: string; onChange?: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  return createElement(Select<string>, {
    "aria-label": "来源",
    value,
    options: OPTIONS,
    placeholder: "请选择",
    onValueChange: (next) => {
      setValue(next);
      onChange?.(next);
    },
  });
}

function openWithKeyboard(trigger: HTMLElement) {
  act(() => {
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
  });
}

test("an empty-string option is a selectable value, not the placeholder", () => {
  render(createElement(ControlledSelect));
  const trigger = screen.getByRole("combobox", { name: "来源" });
  assert.equal(trigger.textContent, "全部来源");
  assert.equal(trigger.hasAttribute("data-placeholder"), false);
});

test("a value missing from the options shows the placeholder", () => {
  render(createElement(ControlledSelect, { initial: "removed-drive" }));
  const trigger = screen.getByRole("combobox", { name: "来源" });
  assert.equal(trigger.textContent, "请选择");
  assert.equal(trigger.hasAttribute("data-placeholder"), true);
});

test("choosing an option reports the caller's value and updates the trigger", () => {
  const changes: string[] = [];
  render(createElement(ControlledSelect, { onChange: (value: string) => changes.push(value) }));
  const trigger = screen.getByRole("combobox", { name: "来源" });

  openWithKeyboard(trigger);
  const options = screen.getAllByRole("option");
  assert.deepEqual(options.map((option) => option.textContent), ["全部来源", "网盘 A", "网盘 B"]);
  assert.equal(options[2].getAttribute("aria-disabled"), "true");

  act(() => {
    fireEvent.keyDown(options[1], { key: "Enter" });
  });
  assert.deepEqual(changes, ["drive-a"]);
  assert.equal(trigger.textContent, "网盘 A");
  assert.equal(screen.queryByRole("listbox"), null);
});

test("Escape closes an open select without closing the dialog around it", () => {
  let closes = 0;
  render(
    createElement(
      Modal,
      { open: true, title: "编辑", onClose: () => closes++ },
      createElement(ControlledSelect)
    )
  );
  const trigger = screen.getByRole("combobox", { name: "来源" });

  openWithKeyboard(trigger);
  assert.ok(screen.getByRole("listbox"));
  act(() => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  });
  assert.equal(screen.queryByRole("listbox"), null);
  assert.equal(closes, 0);

  act(() => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  });
  assert.equal(closes, 1);
});
