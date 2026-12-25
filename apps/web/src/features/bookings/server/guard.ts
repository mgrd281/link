import "server-only";

import { isBlocked } from "@/features/account/server/auth";
import { fromOwnPage } from "@/features/analytics/filter";
import { bookingsEnabled } from "@/lib/flags";
import { addressKey, MINUTE, rateLimit, type RateLimit } from "@/lib/rate-limit";
import { requestPlace, type RequestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";
import { supabaseEnabled } from "@/lib/supabase/config";
import { serviceSupabase, type Db } from "@/lib/supabase/server";

import { absent, answer, refuse, refusal, type Refusal } from "./respond";
import { bookingSecrets, type BookingSecrets } from "./tokens";

/**
 * What every visitor route checks before its own work (ADR 0110 §10, "Other checks"), in this order:
 *
 * 1. Off until live: without real accounts or without the flag the route does not exist (404, no body).
 * 2. A POST must come from one of our own pages (`Sec-Fetch-Site`, `Origin`, as `/api/collect`): 403 `forbidden`.
 * 3. The burst brake per client address and instance (lib/rate-limit.ts; the machine itself is never limited): 429
 *    `rateLimited` with `Retry-After`. The real limits are the database's (§10).
 * 4. The booking secret must be set (the build guard makes sure of it in a real build): else 503 `unavailable`.
 * 5. The blocked-IP list (`isBlocked`): 403 `forbidden`. Not for `revoke`: a contract may be withdrawn from by everybody
 *    who made one, so a blocked address reaches that form too.
 * 6. A body of at most 4 KB (413 `tooLarge`), JSON or a form (400 `invalid` otherwise).
 */

/** The routes' burst brakes per client address (§10: 20 slot reads a minute, 10 booking POSTs in 10 minutes). */
export const ROUTE_LIMITS = {
  create: { max: 10, windowMs: 10 * MINUTE },
  slots: { max: 20, windowMs: MINUTE },
  /** The success view asks for up to 30 seconds. */
  status: { max: 60, windowMs: MINUTE },
  code: { max: 20, windowMs: 10 * MINUTE },
  link: { max: 10, windowMs: 10 * MINUTE },
  email: { max: 10, windowMs: 10 * MINUTE },
  manage: { max: 30, windowMs: 10 * MINUTE },
  /** "Vertrag widerrufen" (§ 356a BGB), for a form that comes with neither a personal link nor a booking number (`unbraked`). */
  revoke: { max: 20, windowMs: 10 * MINUTE },
  ics: { max: 20, windowMs: 10 * MINUTE },
  /** The calendar feed (§13): a calendar service reads many creators' feeds from few addresses. */
  feed: { max: 30, windowMs: MINUTE },
} as const;

export type BookingRoute = keyof typeof ROUTE_LIMITS;

const brakes = new Map<BookingRoute, RateLimit>();
function brakeOf(route: BookingRoute): RateLimit {
  let brake = brakes.get(route);
  if (!brake) {
    brake = rateLimit({ name: `bookings-${route}`, ...ROUTE_LIMITS[route] });
    brakes.set(route, brake);
  }
  return brake;
}

/** Forgets every burst count (tests). */
export function resetBrakes(): void {
  for (const brake of brakes.values()) brake.reset();
}

/** A visitor POST may be larger than this nowhere (§10). */
export const MAX_BODY = 4096;

/** Whether the booking routes exist in this build: real accounts and the flag. */
export const bookingRoutesOn = (): boolean => supabaseEnabled && bookingsEnabled;

/** The host the page was served from (the platform's forwarded host first). */
const hostOf = (request: Request) => request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;

export interface VisitorCall {
  place: RequestPlace;
  client: Db;
  secrets: BookingSecrets;
  now: Date;
}

export interface VisitorPost extends VisitorCall {
  body: unknown;
}

/** Step 3: the refusal of an address that used up its share of a route, or null. */
function braked(place: RequestPlace, route: BookingRoute): Refusal | null {
  const brake = brakeOf(route).take(addressKey(place.ip));
  return brake.ok ? null : refusal(429, "rateLimited", undefined, { "Retry-After": String(brake.retryAfter) });
}

/**
 * Step 3 alone, for the calendar feed: a calendar app reads it, not a page of ours, and its token is a random one kept
 * hashed in the database, so neither the origin nor the booking secret says anything about it. Null: go on.
 */
export function feedBrake(request: Request): Response | null {
  const refused = braked(requestPlace(request.headers), "feed");
  return refused === null ? null : refuse(refused);
}

/** Steps 3 and 4 on a request's headers: the call's parts, or the refusal that ends it. */
function checkCall(headers: Headers, route: BookingRoute, unbraked = false): VisitorCall | Refusal {
  const place = requestPlace(headers);
  const refused = unbraked ? null : braked(place, route);
  if (refused !== null) return refused;
  const secrets = bookingSecrets();
  if (secrets === null) {
    console.error("bookings: BOOKING_TOKEN_SECRET is not set (or shorter than 32 bytes)");
    return refusal(503, "unavailable");
  }
  return { place, client: serviceSupabase(), secrets, now: new Date() };
}

const isCallRefusal = (call: VisitorCall | Refusal): call is Refusal => "ok" in call;

/** Steps 1, 3 and 4 for any visitor request (GET included). */
export function visitorCall(request: Request, route: BookingRoute): VisitorCall | Response {
  if (!bookingRoutesOn()) return absent();
  const call = checkCall(request.headers, route);
  return isCallRefusal(call) ? refuse(call) : call;
}

/** A form body (the no-JavaScript forms) as a plain object of its first values. */
function formObject(raw: string): Record<string, string> {
  const body: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(raw)) if (!(key in body)) body[key] = value;
  return body;
}

/** Every step for a visitor POST: the call's parts and the parsed body, or the answer that ends it. */
export async function visitorPost(request: Request, route: BookingRoute): Promise<VisitorPost | Response> {
  if (!bookingRoutesOn()) return absent();
  if (!fromOwnPage(request.headers, hostOf(request))) return refuse(refusal(403, "forbidden"));
  const call = visitorCall(request, route);
  if (call instanceof Response) return call;
  if (await isBlocked(call.client, call.place)) return refuse(refusal(403, "forbidden"));
  const raw = await readBody(request, MAX_BODY);
  if (raw === null) return refuse(refusal(413, "tooLarge"));
  const type = request.headers.get("content-type") ?? "";
  if (type.startsWith("application/x-www-form-urlencoded")) return { ...call, body: formObject(raw) };
  try {
    return { ...call, body: JSON.parse(raw) as unknown };
  } catch {
    return refuse(refusal(400, "invalid", { field: "input" }));
  }
}

/** A GET to a POST-only route: 405 with `Allow: POST` (404 while the routes are off). */
export function postOnly(): Response {
  if (!bookingRoutesOn()) return absent();
  return answer({ ok: false, error: "method" }, 405, { Allow: "POST" });
}

/**
 * Every step for the flow's own server actions (B4's forms without JavaScript, `app/b/[key]`), on the action's
 * request headers and form: the same checks in the same order as `visitorPost`, answered as plain outcomes the page
 * renders. The form's own fields only (Next.js's `$ACTION…` fields are not the visitor's), at most 4 KB of them.
 * `unbraked`: without step 3, neither counted nor refused, for a post whose limits are the database's alone.
 */
export async function actionPost(headers: Headers, route: BookingRoute, form: FormData, { unbraked = false } = {}): Promise<VisitorPost | Refusal> {
  if (!bookingRoutesOn()) return refusal(404, "notFound");
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? "";
  if (!fromOwnPage(headers, host)) return refusal(403, "forbidden");
  const call = checkCall(headers, route, unbraked);
  if (isCallRefusal(call)) return call;
  if (route !== "revoke" && (await isBlocked(call.client, call.place))) return refusal(403, "forbidden");
  const body: Record<string, string> = {};
  let size = 0;
  for (const [name, value] of form) {
    if (typeof value !== "string" || name.startsWith("$ACTION")) continue;
    size += name.length + value.length + 2;
    if (!(name in body)) body[name] = value;
  }
  if (size > MAX_BODY) return refusal(413, "tooLarge");
  return { ...call, body };
}
