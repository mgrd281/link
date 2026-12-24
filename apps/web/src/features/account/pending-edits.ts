/**
 * Changes that have not reached the store yet: the dashboard's editor writes a change a moment after
 * the last one (its autosave delay). Whoever needs everything saved now asks these to hand their
 * change over first: the stores before signing out and when the tab goes away, the iPhone app before
 * it changes the page itself. Its own module, so both stores can ask without importing the app's store.
 */
const pendingEdits = new Set<() => unknown>();

/**
 * How long whoever asks waits for an editor that saves by itself (the team's prepared pages). Signing out gives up sooner,
 * after 5 s (`STORED_LIMIT` in ./supabase-store.ts).
 */
const PATIENCE = 10_000;

/**
 * The editor registers how to hand over its waiting change; the answer unregisters it. One that saves the change by
 * itself answers a promise, which ends when it is stored.
 */
export function registerPendingEdits(handOver: () => unknown): () => void {
  pendingEdits.add(handOver);
  return () => {
    pendingEdits.delete(handOver);
  };
}

/** Every waiting change goes to the store now (it saves them with its next save). Ends when the others are stored too, or have had their time. */
export async function handOverPendingEdits(): Promise<void> {
  const under = [...pendingEdits].map((handOver) => {
    try {
      return handOver();
    } catch {
      // One editor that cannot hand over (it is unmounting) never stops the save that asked.
      return undefined;
    }
  });
  if (under.some((one) => one instanceof Promise)) await Promise.race([Promise.allSettled(under), new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
}
