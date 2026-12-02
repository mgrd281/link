/**
 * How long the welcome flow's default switch-on of manual publishing (ADR 0098) waits at most for link details still
 * on their way: a slow platform must not keep the account from starting.
 */
export const ENRICH_WAIT_MS = 5000;

/** Counts the link-detail fetches `enrich` has open, so a caller can wait until they are all in. */
export interface EnrichTracker {
  /** A fetch started. */
  start(): void;
  /** A fetch ended (with details or without). */
  done(): void;
  /** Resolves once no fetch is open (at once when none is), or after the limit, whichever comes first. Never rejects. */
  whenIdle(): Promise<void>;
}

export function enrichTracker(limitMs: number = ENRICH_WAIT_MS): EnrichTracker {
  let open = 0;
  const waiting = new Set<() => void>();
  const settle = () => {
    for (const resolve of [...waiting]) resolve();
  };
  return {
    start() {
      open += 1;
    },
    done() {
      open = Math.max(0, open - 1);
      if (open === 0) settle();
    },
    whenIdle() {
      if (open === 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          waiting.delete(finish);
          resolve();
        };
        const timer = setTimeout(finish, limitMs);
        waiting.add(finish);
      });
    },
  };
}
