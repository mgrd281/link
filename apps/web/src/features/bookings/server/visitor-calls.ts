import "server-only";

import { EMAIL } from "@/features/bookings/email-rule";
import type { Db } from "@/lib/supabase/server";

import { visitorBooking, type VisitorBooking } from "./create";
import type { VisitorCall } from "./guard";
import { bookingIpKey, emailKeys, emailKeysUnder } from "./keys";
import { sendInline } from "./outbox";
import { authoriseToken, isRefusal } from "./manage";
import { databaseRefusal, refusal, type Refusal } from "./respond";
import { manageToken } from "./tokens";

/**
 * The work behind the visitor routes `status`, `code`, `email` and `link` (ADR 0110 §4, §8–§10), as plain outcomes:
 * the JSON routes answer them as JSON, and the flow's server actions (B4's forms without JavaScript) render them. One
 * place for each database call, so a form and the island can never disagree.
 */

export interface BookingState {
  status: string;
  /** queued | accepted | failed, or null before any first send. */
  mail: string | null;
}

/** `booking_status` for this creator's booking with the idempotency `key` (the success view's question). */
export async function bookingStatus(client: Db, username: string, key: string, now: Date): Promise<BookingState | Refusal> {
  const { data, error } = await client.rpc("booking_status", { handle: username, request_key: key.toLowerCase() });
  if (error) return databaseRefusal(error, now);
  const found = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as { status?: unknown; mail?: unknown }) : null;
  if (found === null || typeof found.status !== "string") return refusal(404, "notFound");
  return { status: found.status, mail: typeof found.mail === "string" ? found.mail : null };
}

export type CodeAction = "confirm" | "resend" | "extend" | "release";

export interface CodeAnswer {
  accepted: boolean;
  booking: VisitorBooking;
  triesLeft?: number;
  answer?: string;
}

/** The code screen's actions on a `pending_code` hold, authorised by the manage token (`booking_code`). */
export async function holdCode(call: VisitorCall, token: string, action: CodeAction, code?: string): Promise<CodeAnswer | Refusal> {
  const booking = await authoriseToken(call, token);
  if (isRefusal(booking)) return booking;
  const { data, error } = await call.client.rpc("booking_code", {
    hold_id: booking.id,
    code_action: action,
    ...(code === undefined ? {} : { code: code.trim() }),
  });
  if (error) return databaseRefusal(error, call.now);
  sendInline(data);
  const row = data as { ok?: unknown; tries_left?: unknown; answer?: unknown; reference: string; status: string; starts_at: string; ends_at: string; expires_at: string | null };
  return {
    accepted: row.ok === true,
    booking: visitorBooking(row),
    ...(typeof row.tries_left === "number" ? { triesLeft: row.tries_left } : {}),
    ...(typeof row.answer === "string" ? { answer: row.answer } : {}),
  };
}

/** "Falsche Adresse? Korrigieren": the new address replaces the old and a new manage token comes back. */
export async function correctEmail(call: VisitorCall, token: string, address: string): Promise<{ booking: VisitorBooking; manageToken: string } | Refusal> {
  const booking = await authoriseToken(call, token);
  if (isRefusal(booking)) return booking;
  const { data: owner, error: lookup } = await call.client.from("bookings").select("profile_id").eq("id", booking.id).maybeSingle();
  if (lookup) return databaseRefusal(lookup, call.now);
  if (owner === null) return refusal(404, "notFound");
  const email = address.trim().toLowerCase();
  const keys = EMAIL.test(email) ? emailKeys(call.secrets, owner.profile_id, email) : null;
  if (keys === null) return refusal(400, "invalid", { field: "email" });
  const { data, error } = await call.client.rpc("booking_email_correct", {
    manage_id: booking.id,
    manage_version: booking.version,
    new_email: email,
    address_hmac: keys.account,
    global_hmac: keys.global,
  });
  if (error) return databaseRefusal(error, call.now);
  sendInline(data);
  const row = data as { id: string; token_version: number; reference: string; status: string; starts_at: string; ends_at: string; expires_at: string | null };
  return { booking: visitorBooking(row), manageToken: manageToken(call.secrets, row.id, row.token_version) };
}

/**
 * "Schon gebucht? Link erneut senden": the same answer whether or not the address has bookings with this creator. During
 * a rotation the previous secret's key is asked too; the IP key counts once.
 */
export async function resendLink(call: VisitorCall, username: string, email: string): Promise<{ ok: true } | Refusal> {
  const { data: profile, error: lookup } = await call.client.from("profiles").select("id").eq("username", username).maybeSingle();
  if (lookup) return databaseRefusal(lookup, call.now);
  if (profile === null) return { ok: true };
  const secrets = [call.secrets.current, ...(call.secrets.previous === null ? [] : [call.secrets.previous])];
  const ipKey = bookingIpKey(call.place.ip, call.now);
  for (const [index, secret] of secrets.entries()) {
    const keys = emailKeysUnder(secret, profile.id, email);
    if (keys === null) break;
    const { data, error } = await call.client.rpc("booking_link_resend", { handle: username, hmac: keys.account, ...(index === 0 && ipKey !== null ? { ip_key: ipKey } : {}) });
    if (error) return databaseRefusal(error, call.now);
    sendInline(data);
    if ((data as { sent?: unknown } | null)?.sent === true) break;
  }
  return { ok: true };
}
