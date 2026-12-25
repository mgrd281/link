import "server-only";

import { BOOKING_LIMITS } from "@/features/bookings/limits";
import { missingInDatabase } from "@/lib/supabase/missing";
import { addDays, dayIn, startOfDayIn } from "@/lib/time/zoned";

/**
 * The visitor routes' answers (ADR 0110 §5's map, §8–§10). Every answer is JSON and `no-store`; a refusal is
 * `{ ok: false, error }` plus what the visitor's screen needs (the nearest free times, the field, the reason of a
 * limit), never anything from the database's message, never an address, a token or a name. Outcomes are plain data
 * first (`Refusal`), so B4's server action renders the same answers the JSON routes send.
 */

/** A PostgREST or Postgres error as supabase-js hands it over. */
export interface DatabaseError {
  code?: string | undefined;
  message?: string | undefined;
  details?: string | undefined;
}

export type BookingApiError =
  // The request itself.
  | "invalid"
  | "forbidden"
  | "tooLarge"
  | "rateLimited"
  | "notFound"
  // The time and the offer (§5).
  | "taken"
  | "busy"
  | "closed"
  | "cap"
  | "notice"
  | "window"
  | "service"
  | "option"
  /** What the page showed of a paid option is not the offer any more: nothing is booked, step 3 is drawn again. */
  | "changed"
  | "unavailable"
  | "limit"
  | "key_reuse"
  | "busy_retry"
  // The manage page (§9).
  | "state"
  | "cutoff"
  | "moves"
  | "once"
  | "too_late"
  | "failed";

export interface Refusal {
  ok: false;
  status: number;
  error: BookingApiError;
  extra?: Readonly<Record<string, unknown>> | undefined;
  headers?: Readonly<Record<string, string>> | undefined;
}

export const noStore = { "Cache-Control": "no-store" } as const;

export const answer = (body: object, status = 200, headers: Readonly<Record<string, string>> = {}) =>
  Response.json(body, { status, headers: { ...noStore, ...headers } });

export const refusal = (status: number, error: BookingApiError, extra?: Record<string, unknown>, headers?: Record<string, string>): Refusal => ({
  ok: false,
  status,
  error,
  ...(extra ? { extra } : {}),
  ...(headers ? { headers } : {}),
});

/** A refusal as the JSON routes send it. */
export const refuse = (outcome: Refusal) => answer({ ok: false, error: outcome.error, ...outcome.extra }, outcome.status, outcome.headers ?? {});

/** Off (no real accounts, the flag off): no such address, 404 with no body. */
export const absent = () => new Response(null, { status: 404, headers: noStore });

/** The answers whose time was refused: step 2 again with the three nearest free times (409). */
export const TIME_REFUSALS = ["taken", "busy", "closed", "cap", "notice", "window"] as const;
export type TimeRefusal = (typeof TIME_REFUSALS)[number];
export const isTimeRefusal = (code: string): code is TimeRefusal => (TIME_REFUSALS as readonly string[]).includes(code);

/** The waits a database lock answers with (ADR §4: `lock_timeout` 3 s): try again in 2 seconds with the same key. */
export const BUSY_RETRY_SECONDS = 2;
export const busyRetry = (): Refusal => refusal(503, "busy_retry", undefined, { "Retry-After": String(BUSY_RETRY_SECONDS) });

/** Whole seconds until the next Berlin midnight, when the per-day booking limits start again (at least 1). */
export function secondsToNextBerlinDay(now: Date = new Date()): number {
  const next = startOfDayIn("Europe/Berlin", addDays(dayIn("Europe/Berlin", now), 1));
  return Math.max(1, Math.ceil((next.getTime() - now.getTime()) / 1000));
}

/** How long a refused limit lasts: the global per-address cap until the Berlin day ends, holds about one hold's life. */
export function limitWait(reason: string, now: Date = new Date()): number {
  if (reason === "email") return secondsToNextBerlinDay(now);
  if (reason === "email_account") return 60 * 60;
  return BOOKING_LIMITS.holdCodeMinutes * 60;
}

/** The `linkyo:<code>` of a database refusal (P0001), or null. */
export function sqlCode(error: DatabaseError): string | null {
  if (error.code !== "P0001") return null;
  const match = /^linkyo:([a-z_A-Z]+)$/.exec(error.message ?? "");
  return match?.[1] ?? null;
}

/**
 * A database refusal on the visitor's side (ADR 0110 §5's map); time refusals come back without their nearest times,
 * which the caller adds (`withNearest`). 55P03 is a lock wait that ran out, 40P01 a transaction Postgres chose to end
 * in a deadlock (rolled back, nothing written): both are 503 `busy_retry` with `Retry-After: 2`.
 */
export function databaseRefusal(error: DatabaseError, now: Date = new Date()): Refusal {
  if (error.code === "55P03" || error.code === "40P01") return busyRetry();
  if (missingInDatabase(error)) return refusal(503, "unavailable");
  const code = sqlCode(error);
  if (code === null) return refusal(502, "failed");
  if (isTimeRefusal(code)) return refusal(409, code);
  switch (code) {
    case "service":
    case "option":
      return refusal(410, code);
    case "changed":
      return refusal(409, "changed");
    case "unavailable":
      return refusal(423, "unavailable");
    case "notPublic":
    case "notFound":
      return refusal(404, "notFound");
    case "limit": {
      const reason = error.details ?? "";
      const wait = limitWait(reason, now);
      return refusal(429, "limit", { reason, retryAfter: wait }, { "Retry-After": String(wait) });
    }
    case "key_reuse":
      return refusal(422, "key_reuse");
    case "invalid":
    case "range":
      return refusal(400, "invalid", error.details ? { field: error.details } : undefined);
    case "state":
    case "cutoff":
    case "moves":
    case "once":
    case "too_late":
      return refusal(409, code);
    default:
      return refusal(502, "failed");
  }
}

/**
 * Runs a route's work and answers 502 `failed` when it throws, logging the route and the error's name only (never its
 * message, which may hold a name or an address from the request).
 */
export async function failSafe(route: string, work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    console.error(`bookings: ${route} failed`, error instanceof Error ? error.name : "unknown");
    return refuse(refusal(502, "failed"));
  }
}
