import "./dom-environment";
import { afterEach } from "node:test";
import { act, cleanup, fireEvent } from "@testing-library/react/pure";

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  document.hidden = false;
  document.visibilityState = "visible";
  window.localStorage.clear();
  window.sessionStorage.clear();
});

export { act, fireEvent, render, screen, within } from "@testing-library/react/pure";

/** Opens a tooltip through keyboard focus and returns its text, or null when none opens. */
export async function readTooltip(trigger: HTMLElement) {
  await act(async () => { fireEvent.focusIn(trigger); });
  const text = document.querySelector('[role="tooltip"]')?.textContent ?? null;
  await act(async () => { fireEvent.focusOut(trigger); });
  return text;
}
