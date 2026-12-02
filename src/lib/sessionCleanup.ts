const listeners = new Set<() => void>();

/**
 * Subscribes to account session boundary changes (logout, 401 expiry, or
 * fresh login) so account-scoped caches and bookmarks can be cleared cleanly.
 */
export function subscribeSessionCleanup(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifySessionCleanup() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // One subscriber failing must not prevent other caches from clearing.
    }
  }
}
