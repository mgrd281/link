import "server-only";

import { createHash } from "node:crypto";

import { BOOKING_LIMITS } from "@/features/bookings/limits";
import type { Db } from "@/lib/supabase/server";

import type { VisitorCall } from "./guard";
import { bookingIpKey } from "./keys";
import { databaseRefusal, refusal, type Refusal } from "./respond";
import { manageCodeValid, manageTokenValid, tokenBooking } from "./tokens";

/**
 * Who may act on a booking (ADR 0110 §9): the holder of its manage token, or of its reference and manage code. Both are
 * verified, never looked up: the token names the booking's id and the route recomputes its mac from the id and the
 * booking's `token_version` under the current and the previous secret; the code form resolves the reference through
 * `booking_id_by_reference` and recomputes the 10-character code the same way. Nothing derived is stored.
 *
 * A wrong token or code is a generic 404 after the same work as a right one (an unknown id still computes and compares
 * a mac). Wrong tries are counted in `booking_limits` (scope `manage_code`): 5 wrong codes per reference and IP key in
 * an hour lock that reference for the hour (§10, `manageCodeTriesHour`), and 20 wrong tokens per IP key in an hour lock
 * the IP key's token tries. A lock answers 429 before anything is checked, so a right guess during it says nothing.
 * The machine itself (local runs) has no IP key and is never locked by IP.
 */

export interface Authorised {
  id: string;
  version: number;
}

/** Wrong tokens one IP key may send in an hour. */
export const TOKEN_FAILURES_HOUR = 20;
const HOUR_SECONDS = 60 * 60;
/** Compared when the token names no booking, so a wrong id costs what a right one does. */
const NOBODY = "00000000-0000-4000-8000-000000000000";

/** A counter key for booking_limits: a hash, so the table holds no reference in clear. */
const counterKey = (...parts: string[]) => createHash("sha256").update(parts.join("\u0000")).digest("hex");

/** Whether `key` reached `max` wrong tries within the hour. */
async function lockedOut(client: Db, key: string, max: number, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - HOUR_SECONDS * 1000).toISOString();
  const { count, error } = await client
    .from("booking_limits")
    .select("id", { count: "exact", head: true })
    .eq("scope", "manage_code")
    .eq("key", key)
    .gt("at", since);
  return !error && (count ?? 0) >= max;
}

/** Counts one wrong try. */
async function countFailure(client: Db, key: string, max: number): Promise<void> {
  // No account: the counter is the reference's or the IP key's (the generated types cannot say the argument may be null).
  const account = null as unknown as string;
  await client.rpc("booking_limit_take", { limit_scope: "manage_code", limit_key: key, account, max_count: max, window_seconds: HOUR_SECONDS });
}

const locked = (): Refusal => refusal(429, "limit", { reason: "manage", retryAfter: HOUR_SECONDS }, { "Retry-After": String(HOUR_SECONDS) });
const notFound = (): Refusal => refusal(404, "notFound");

/** The booking a manage token opens, or the refusal. */
export async function authoriseToken(call: VisitorCall, token: unknown): Promise<Authorised | Refusal> {
  const ipKey = bookingIpKey(call.place.ip, call.now);
  const ipCounter = ipKey === null ? null : counterKey("token", ipKey);
  if (ipCounter !== null && (await lockedOut(call.client, ipCounter, TOKEN_FAILURES_HOUR, call.now))) return locked();
  const named = tokenBooking(token);
  const id = named ?? NOBODY;
  const { data, error } = await call.client.rpc("booking_token_version", { manage_id: id });
  if (error) return databaseRefusal(error, call.now);
  const version = typeof data === "number" ? data : null;
  const valid = manageTokenValid(call.secrets, typeof token === "string" ? token : "", id, version ?? 0);
  if (valid && named !== null && version !== null) return { id, version };
  if (ipCounter !== null) await countFailure(call.client, ipCounter, TOKEN_FAILURES_HOUR);
  return notFound();
}

const REFERENCE = /^LY-?([0-9A-Z]{6})$/;

/** A typed reference as the database spells it (`LY-` and six Crockford characters), or null. */
export function normaliseReference(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 20) return null;
  const match = REFERENCE.exec(input.replace(/\s+/g, "").toUpperCase());
  const tail = match?.[1]?.replace(/[IL]/g, "1").replace(/O/g, "0");
  return tail !== undefined && /^[0-9A-HJKMNP-TV-Z]{6}$/.test(tail) ? `LY-${tail}` : null;
}

/** The booking a reference and its manage code open, or the refusal. */
export async function authoriseCode(call: VisitorCall, reference: unknown, code: unknown): Promise<Authorised | Refusal> {
  const ref = normaliseReference(reference);
  if (ref === null) return notFound();
  const counter = counterKey("code", ref, bookingIpKey(call.place.ip, call.now) ?? "local");
  if (await lockedOut(call.client, counter, BOOKING_LIMITS.manageCodeTriesHour, call.now)) return locked();
  const { data, error } = await call.client.rpc("booking_id_by_reference", { ref });
  if (error) return databaseRefusal(error, call.now);
  const found = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as { id?: unknown; token_version?: unknown }) : null;
  const id = typeof found?.id === "string" ? found.id : NOBODY;
  const version = typeof found?.token_version === "number" ? found.token_version : null;
  if (manageCodeValid(call.secrets, code, id, version ?? 0) && version !== null) return { id, version };
  await countFailure(call.client, counter, BOOKING_LIMITS.manageCodeTriesHour);
  return notFound();
}

/** The token if the body carries one, else the reference and code. */
export function authorise(call: VisitorCall, body: { token?: unknown; reference?: unknown; code?: unknown }): Promise<Authorised | Refusal> {
  return body.token !== undefined ? authoriseToken(call, body.token) : authoriseCode(call, body.reference, body.code);
}

export const isRefusal = (value: Authorised | Refusal): value is Refusal => "ok" in value;
