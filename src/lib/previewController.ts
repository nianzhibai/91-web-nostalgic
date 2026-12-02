// Shared enabled policy. Individual cards own their playback independently.

type Listener = (enabled: boolean) => void;

// Do not activate previews until the server policy has been loaded.
let enabled = false;
let known = false;
const listeners = new Set<Listener>();

function notify() {
  listeners.forEach((fn) => fn(enabled));
}

export const previewController = {
  isEnabled(): boolean {
    return enabled;
  },

  /** Returns the confirmed server policy, or null when not yet loaded/known. */
  getPolicy(): boolean | null {
    return known ? enabled : null;
  },

  setEnabled(next: boolean) {
    if (known && enabled === next) return;
    enabled = next;
    known = true;
    notify();
  },

  resetPolicy() {
    if (!known && !enabled) return;
    enabled = false;
    known = false;
    notify();
  },

  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};
