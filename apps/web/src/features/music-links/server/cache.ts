import "server-only";

/**
 * A small memory of store answers on this server instance (ADR 0123), so the same release pasted again,
 * or by a second creator, does not ask the stores again: Deezer allows only a few requests per second
 * from one address and Apple about twenty a minute. Only answers are kept (a release, a match, or
 * "the store has none"), never who asked; failures are not kept, so the next try asks again. Entries
 * expire (a day for a store's own id or code, less for searches and "none", since a release goes live
 * store by store) and the oldest go first once the memory is full. Lost on every restart or deploy.
 */
interface Entry {
  until: number;
  value: unknown;
}

const MAX_ENTRIES = 2000;
const entries = new Map<string, Entry>();
const pending = new Map<string, Promise<unknown>>();

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/**
 * The remembered answer for `key`, or `load()`'s, kept for `ttl(value)` ms (0: not kept). Two lookups of
 * the same key at once share one request.
 */
export async function remember<T>(key: string, ttl: (value: T) => number, load: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  const hit = entries.get(key);
  if (hit && hit.until > now()) return hit.value as T;
  if (hit) entries.delete(key);
  const running = pending.get(key);
  if (running) return running as Promise<T>;
  const loading = load().then((value) => {
    const keep = ttl(value);
    if (keep > 0) {
      if (entries.size >= MAX_ENTRIES) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      entries.set(key, { until: now() + keep, value });
    }
    return value;
  });
  pending.set(key, loading);
  try {
    return await loading;
  } finally {
    pending.delete(key);
  }
}

/** Code and id answers a day; searches six hours; "none" half an hour (the release may go live there soon). */
export const keepFound = (found: unknown): number => (found === null ? 30 * MINUTE_MS : DAY_MS);
export const keepSearch = (found: unknown): number => (found === null ? 30 * MINUTE_MS : 6 * HOUR_MS);

/** Tests: start with an empty memory. */
export function forgetMusicAnswers(): void {
  entries.clear();
  pending.clear();
}

export function musicAnswerCount(): number {
  return entries.size;
}
