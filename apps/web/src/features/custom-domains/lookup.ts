/**
 * Custom domains (ADR 0125): which page a creator's own host serves, as proxy.ts asks it. One call of
 * `domain_page(host)` through Supabase's REST interface with the publishable key (no client library in the proxy),
 * remembered for a minute per host, answers that name no page included, so a visitor's clicks cost one database read
 * a minute and a stream of made-up hosts cannot reach the database more often than once a minute each. The memory is
 * bounded: past `max` hosts the oldest is forgotten. A failed read is not remembered (the next request asks again).
 */

export type DomainAnswer =
  /** The host is a creator's: serve their page, or forward to linkyo.app/<username> (no Pro now). */
  | { kind: "page"; username: string; action: "serve" | "forward" }
  /** No active domain of a page that may be seen: 404. */
  | { kind: "none" }
  /** The database has no domain_page() yet (before the migration): the proxy treats the host as before. */
  | { kind: "missing" };

/** The read failed (no answer in time, a 5xx, an answer that is not one): the proxy answers 503. */
export class DomainLookupFailed extends Error {
  constructor(reason: string) {
    super(`domain_page failed: ${reason}`);
    this.name = "DomainLookupFailed";
  }
}

export interface DomainLookupOptions {
  /** NEXT_PUBLIC_SUPABASE_URL. */
  url: string;
  /** The publishable key: domain_page() is granted to anon. */
  key: string;
  fetch?: typeof fetch;
  /** How long an answer is remembered (60 s). */
  ttlMs?: number;
  /** How many hosts are remembered at most (1000). */
  max?: number;
  /** How long one read may take (2 s). */
  timeoutMs?: number;
  now?: () => number;
}

const USERNAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** PostgREST's "function not found", Postgres's "undefined function". */
const MISSING = new Set(["PGRST202", "42883"]);

/** One row of domain_page(), or none. */
function parseRows(body: unknown): DomainAnswer | null {
  if (!Array.isArray(body)) return null;
  const [row] = body as unknown[];
  if (row === undefined) return { kind: "none" };
  if (typeof row !== "object" || row === null) return null;
  const { username, action } = row as { username?: unknown; action?: unknown };
  if (typeof username !== "string" || !USERNAME.test(username) || (action !== "serve" && action !== "forward")) return null;
  return { kind: "page", username, action };
}

/** A lookup with its own memory: `(host) => answer`, throwing DomainLookupFailed. `host` is already normalised. */
export function createDomainLookup(options: DomainLookupOptions): (host: string) => Promise<DomainAnswer> {
  const { url, key, ttlMs = 60_000, max = 1000, timeoutMs = 2000 } = options;
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const remembered = new Map<string, { answer: DomainAnswer; until: number }>();
  const asking = new Map<string, Promise<DomainAnswer>>();
  const endpoint = `${url.replace(/\/+$/, "")}/rest/v1/rpc/domain_page`;

  const remember = (host: string, answer: DomainAnswer) => {
    remembered.delete(host);
    while (remembered.size >= max) {
      const oldest = remembered.keys().next().value;
      if (oldest === undefined) break;
      remembered.delete(oldest);
    }
    remembered.set(host, { answer, until: now() + ttlMs });
  };

  const read = async (host: string): Promise<DomainAnswer> => {
    let response: Response;
    try {
      response = await send(endpoint, {
        method: "POST",
        headers: { apikey: key, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ host }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new DomainLookupFailed("no answer");
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const code = typeof body === "object" && body !== null && "code" in body ? (body as { code?: unknown }).code : undefined;
      if (typeof code === "string" && MISSING.has(code)) return { kind: "missing" };
      throw new DomainLookupFailed(`status ${String(response.status)}`);
    }
    const answer = parseRows(body);
    if (!answer) throw new DomainLookupFailed("unexpected answer");
    return answer;
  };

  return async (host: string) => {
    const known = remembered.get(host);
    if (known && known.until > now()) return known.answer;
    const pending = asking.get(host);
    if (pending) return pending;
    const next = read(host)
      .then((answer) => {
        remember(host, answer);
        return answer;
      })
      .finally(() => asking.delete(host));
    asking.set(host, next);
    return next;
  };
}
