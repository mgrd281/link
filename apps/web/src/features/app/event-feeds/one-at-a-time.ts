/**
 * Runs one task at a time: a call while the last task has not settled is ignored, and the next call after it settles
 * runs again. The panel's "Jetzt aktualisieren" and "Bestätigen" and the search's "Verbinden" each take one: a busy
 * button only sets `aria-busy` and stops the pointer, so Enter or Space on it (or a fast second tap) would otherwise
 * start a second request, and each one spends a call of the account's day at the provider (ADR 0104, Quota).
 *
 * A plain function rather than a hook, so it holds across renders when kept with `useState(oneAtATime)`, and so it is
 * tested without a renderer. Only the panel's lazy chunk imports it (ADR 0104, Budgets).
 */
export function oneAtATime(): (task: () => Promise<void>) => Promise<void> {
  let running = false;
  return async (task) => {
    if (running) return;
    running = true;
    try {
      await task();
    } finally {
      running = false;
    }
  };
}
