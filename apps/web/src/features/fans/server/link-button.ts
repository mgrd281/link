import "server-only";

import { addressKey, type RateLimit } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";

import { FAN_MAX_BODY } from "../limits";
import { isFanLocale } from "../states";

import { actOnLink, type LinkKind } from "./links";
import { bodyFields, crossSite, seeOther } from "./route-kit";

/** The longest wait a page names, in minutes (the limit's window is an hour). */
const MAX_WAIT_MINUTES = 60;

/** Whole minutes to wait from a limit's `retryAfter` (seconds): at least 1, at most an hour. */
export const waitMinutes = (retryAfter: number): number => Math.min(MAX_WAIT_MINUTES, Math.max(1, Math.ceil(retryAfter / 60)));

/**
 * A link's page: its kind, in its language, with its token, and after too many tries the minutes to wait
 * (`wait`, read by the page, `pageWait`).
 */
export function linkPagePath(kind: LinkKind, language: string, token: unknown, wait?: number): string {
  const query = new URLSearchParams();
  if (typeof token === "string" && token !== "") query.set("t", token);
  if (wait !== undefined) query.set("wait", String(wait));
  const search = query.toString();
  return `/${language}/fans/${kind}${search ? `?${search}` : ""}`;
}

/** The minutes a page was asked to name (`?wait=`), or null: only whole numbers from 1 to an hour. */
export function pageWait(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,2}$/.test(value)) return null;
  const minutes = Number(value);
  return minutes >= 1 && minutes <= MAX_WAIT_MINUTES ? minutes : null;
}

/**
 * The POST behind a link page's button (`/api/fans/confirm`, `/api/fans/unsubscribe`): a plain form post (no
 * JavaScript, no sign-in) that acts on the link and leads back to its page, which then says what happened.
 * - Another site's post: 403, nothing done.
 * - Too many tries from one client address (`limit`, ADR 0090): nothing done, and the answer is still the calm page,
 *   in the language the form asked for, saying how many minutes to wait; the button stays, so trying again is one
 *   click. The form is read first for that (it is small: FAN_MAX_BODY), never the database.
 * - Otherwise `actOnLink`, then the page in the language of the address's row (the form's when the link is unknown).
 */
export function linkButton(kind: LinkKind, limit: RateLimit): (request: Request) => Promise<Response> {
  return async (request) => {
    if (crossSite(request)) return new Response(null, { status: 403 });
    const verdict = limit.take(addressKey(requestPlace(request.headers).ip));
    const read = bodyFields((await readBody(request, FAN_MAX_BODY)) ?? "", true);
    const token = read("t");
    const asked = read("locale");
    const language = isFanLocale(asked) ? asked : "de";
    if (!verdict.ok) return seeOther(linkPagePath(kind, language, token, waitMinutes(verdict.retryAfter)));
    const { locale } = await actOnLink(kind, token);
    return seeOther(linkPagePath(kind, locale ?? language, token));
  };
}
