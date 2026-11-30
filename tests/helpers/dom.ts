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
  const ownMatches = Object.getOwnPropertyDescriptor(trigger, "matches");
  const originalMatches = trigger.matches.bind(trigger);
  Object.defineProperty(trigger, "matches", {
    configurable: true,
    value: (selector: string) => selector === ":focus-visible" || originalMatches(selector),
  });
  try {
    await act(async () => { fireEvent.focusIn(trigger); });
    const text = document.querySelector('[role="tooltip"]')?.textContent ?? null;
    await act(async () => {
      fireEvent.focusOut(trigger);
      // Base UI closes on a timer after blur and unmounts the popup a frame
      // later; let both run so the next read starts from a closed tooltip.
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
    });
    return text;
  } finally {
    if (ownMatches) {
      Object.defineProperty(trigger, "matches", ownMatches);
    } else {
      delete (trigger as { matches?: Element["matches"] }).matches;
    }
  }
}
