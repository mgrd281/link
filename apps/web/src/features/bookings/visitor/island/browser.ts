/** A store that never changes: with `useSyncExternalStore`, the server's value while hydrating, the browser's after. */
export const noop = () => () => undefined;

/** The browser's zone, or null where it cannot say. */
export const browserZone = (): string | null => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
};
