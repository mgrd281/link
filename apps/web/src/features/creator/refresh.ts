import type { Result } from "@/features/account/types";
import type { Heard } from "@/features/account/visitor-news";
import { accessToken } from "@/lib/supabase/access-token";

/** What `refreshPublicPage` needs from its surroundings (the browser's own in the app, stubs in tests). */
export interface RefreshDeps {
  token: () => Promise<string | null>;
  send: (path: string, init: RequestInit) => Promise<Response>;
}

const send: RefreshDeps["send"] = (path, init) => fetch(path, init);
const browserDeps: RefreshDeps = { token: accessToken, send };

/** A word nobody answers is given up after this long, so that the next one can go. */
export const TELL_LIMIT = 10_000;

/**
 * One word to the server that the signed-in account's public page has changed: it drops the copies it keeps
 * (/api/account/revalidate). The request has left when this returns, and outlives the page. Never rejects: `ok` once the
 * server has done it, `again` (ms) when it is past its limit and named a time.
 */
export async function tellServer(token: string, body: { previous?: string; late?: boolean }, post: RefreshDeps["send"] = send): Promise<Heard> {
  const given = new AbortController();
  const timer = setTimeout(() => given.abort(), TELL_LIMIT);
  try {
    const answer = await post("/api/account/revalidate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      keepalive: true,
      signal: given.signal,
    });
    const seconds = answer.status === 429 ? Number(answer.headers.get("Retry-After")) : 0;
    return { ok: answer.ok, ...(seconds > 0 ? { again: seconds * 1_000 } : {}) };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tells the server that the signed-in account's public page moved to a new address, so the cached
 * copies at the new and the previous address are dropped at once. The address itself is changed by the
 * account store, from the browser. Nothing to do in demo mode or signed out (no token); a failed call is
 * not an error for the person: the pages then refresh within their minute, as before. What the page holds
 * is told by the store itself, once it is saved (features/account/visitor-news.ts).
 */
export async function refreshPublicPage(previous: string, deps: RefreshDeps = browserDeps): Promise<boolean> {
  try {
    const token = await deps.token();
    return token !== null && (await tellServer(token, { previous }, deps.send)).ok;
  } catch {
    return false;
  }
}

/**
 * Changes the page's address and, when that worked, tells the server at once (the old address then
 * stops answering now, not after its cached page was shown once more). Every screen that changes an
 * address goes through here: Settings and the welcome flow. `change` is the account store's
 * `changeUsername`.
 */
export async function changeAddress(
  next: string,
  previous: string,
  change: (next: string) => Promise<Result>,
  refresh: (previous: string) => Promise<unknown> = refreshPublicPage,
): Promise<Result> {
  const result = await change(next);
  if (result.ok && previous !== "" && previous !== next) void refresh(previous);
  return result;
}
