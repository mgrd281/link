import "server-only";

/**
 * One request to a store (ADR 0123): JSON only, a hard time limit, no redirects, no cookies and nothing
 * about the creator (no address, no forwarded IP, no referrer): only what the URL itself carries
 * (an id, a code, or a title and artist). Throws `StoreFailed` and nothing else, so a store that is
 * slow, down or over its quota simply finds nothing.
 */
export type Fetch = (input: URL | string, init: RequestInit) => Promise<Response>;

export type StoreProblem = "timeout" | "upstream" | "rateLimited" | "unauthorized" | "tooLarge";

export class StoreFailed extends Error {
  constructor(
    readonly store: string,
    readonly code: StoreProblem,
  ) {
    super(`${store}: ${code}`);
    this.name = "StoreFailed";
  }
}

/** One store call may take this long; the route gives each store a little more for its two or three calls. */
export const CALL_TIMEOUT_MS = 4_000;
/** A store answer bigger than this is refused (an album lookup with its songs is far below). */
const MAX_BYTES = 1_000_000;

export interface CallOptions {
  store: string;
  fetch: Fetch;
  signal: AbortSignal;
  method?: "GET" | "POST";
  headers?: Readonly<Record<string, string>>;
  body?: string;
  /**
   * Seconds Next's data cache may keep a 200 answer (shared by every instance), for keyless GETs whose errors
   * come as real HTTP errors (Apple, oEmbed). Without it the request is never cached (`no-store`).
   */
  revalidate?: number;
  timeoutMs?: number;
}

async function readCapped(response: Response, store: string): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES) {
    void response.body?.cancel().catch(() => undefined);
    throw new StoreFailed(store, "tooLarge");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      void reader.cancel().catch(() => undefined);
      throw new StoreFailed(store, "tooLarge");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** The parsed JSON body, or null for a 404 (the store does not know the id). */
export async function callJson(url: URL, options: CallOptions): Promise<unknown> {
  const { store } = options;
  const timer = AbortSignal.timeout(options.timeoutMs ?? CALL_TIMEOUT_MS);
  const gaveUp = () => timer.aborted || options.signal.aborted;
  let response: Response;
  try {
    response = await options.fetch(url, {
      method: options.method ?? "GET",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { Accept: "application/json", ...options.headers },
      ...(options.body === undefined ? {} : { body: options.body }),
      signal: AbortSignal.any([options.signal, timer]),
      ...(options.revalidate ? { next: { revalidate: options.revalidate } } : { cache: "no-store" as const }),
    });
  } catch {
    throw new StoreFailed(store, gaveUp() ? "timeout" : "upstream");
  }
  if (!response.ok) void response.body?.cancel().catch(() => undefined);
  if (response.status === 404) return null;
  if (response.status === 401 || response.status === 403) throw new StoreFailed(store, "unauthorized");
  if (response.status === 429) throw new StoreFailed(store, "rateLimited");
  if (!response.ok) throw new StoreFailed(store, "upstream");
  let text: string;
  try {
    text = await readCapped(response, store);
  } catch (error) {
    if (error instanceof StoreFailed) throw error;
    throw new StoreFailed(store, gaveUp() ? "timeout" : "upstream");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new StoreFailed(store, "upstream");
  }
}

/** A client-credentials token (Spotify, TIDAL), kept in memory until shortly before it ends. */
export function tokenKeeper(fetchToken: (signal: AbortSignal) => Promise<{ token: string; seconds: number }>, now: () => number = Date.now) {
  let kept: { token: string; until: number } | null = null;
  let running: Promise<string> | null = null;
  return {
    async get(signal: AbortSignal): Promise<string> {
      if (kept && kept.until > now()) return kept.token;
      running ??= fetchToken(signal)
        .then(({ token, seconds }) => {
          kept = { token, until: now() + Math.max(0, seconds - 60) * 1000 };
          return token;
        })
        .finally(() => {
          running = null;
        });
      return running;
    },
    forget(): void {
      kept = null;
    },
  };
}
