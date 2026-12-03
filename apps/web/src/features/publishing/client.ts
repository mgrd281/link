import type { PublishError, PublishResult } from "@/features/account/types";

/*
 * The browser side of POST /api/account/publish (ADR 0098). Imported only by supabase-store.ts (a lazy chunk), so the
 * demo build and the shell never load it.
 */

/** start: manual publishing on; publish: the saved page goes public; stop: manual publishing off. */
export type PublishAction = "start" | "publish" | "stop";

/** What postPublishing needs from its surroundings (the store's session and the browser's fetch; stubs in tests). */
export interface PublishingDeps {
  /** The signed-in user's access token, sent as `Authorization: Bearer …`; null when there is none. */
  token: () => Promise<string | null>;
  fetch?: typeof fetch;
}

/** The route's 409 answers that name a state the store acts on; any other 409 is a server error. */
const CONFLICTS: readonly PublishError[] = ["stale", "notManual", "notReady", "unavailable"];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const fail = (error: PublishError): PublishResult => ({ ok: false, error });

/** The answer's JSON, or null when it has none or it is not an object. */
const bodyOf = async (response: Response): Promise<Record<string, unknown> | null> => {
  const data: unknown = await response.json().catch(() => null);
  return isRecord(data) ? data : null;
};

/**
 * Posts one publishing action as the signed-in user and answers how it went. `expected` is the page's version
 * (`sites.updated_at`) as the store last saved it, sent back exactly as received (ADR 0088: an opaque string).
 *
 * - 200 `{ ok: true, publishedAt }` → ok (`publishedAt` null after "stop");
 * - 409 stale, notManual, notReady or unavailable → that error;
 * - 403 suspended → suspended; any other 403 (a blocked address) → serverError;
 * - 429 → tooManyRequests;
 * - 401, 404, 5xx, any other status, a network failure or a body that is not the route's → serverError;
 * - no token → unavailable, without a request.
 */
export async function postPublishing(body: { action: PublishAction; expected?: string }, deps: PublishingDeps): Promise<PublishResult> {
  try {
    const token = await deps.token();
    if (!token) return fail("unavailable");
    const send = deps.fetch ?? fetch;
    const response = await send("/api/account/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body.expected === undefined ? { action: body.action } : { action: body.action, expected: body.expected }),
    });
    if (response.status === 429) return fail("tooManyRequests");
    const data = await bodyOf(response);
    if (response.status === 200) {
      const publishedAt = data?.publishedAt;
      return data?.ok === true && (typeof publishedAt === "string" || publishedAt === null) ? { ok: true, publishedAt } : fail("serverError");
    }
    const error = data?.error;
    if (response.status === 409) return fail(CONFLICTS.find((known) => known === error) ?? "serverError");
    if (response.status === 403 && error === "suspended") return fail("suspended");
    return fail("serverError");
  } catch {
    return fail("serverError");
  }
}
