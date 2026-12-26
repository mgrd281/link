import "server-only";

import { createHash } from "node:crypto";

import * as z from "zod";

import { BOOKING_LIMITS } from "@/features/bookings/limits";
import type { AvailabilityRows } from "@/features/bookings/slots";
import type { Json } from "@/lib/supabase/database.types";
import type { Db } from "@/lib/supabase/server";
import { missingInDatabase } from "@/lib/supabase/missing";
import { addDays } from "@/lib/time/zoned";

import { readAvailability, readDay, MAX_RANGE_DAYS } from "./availability";
import { CalendarDatabaseError, calendarEnv, readOneForOwner } from "./calendars";
import { emailKeys } from "./keys";
import { outboxEnv, sendClaimed as sendOutboxClaimed } from "./outbox";
import { BUSY_RETRY_SECONDS, limitWait, secondsToNextBerlinDay, sqlCode, type DatabaseError } from "./respond";
import type { BookingSecrets } from "./tokens";

/*
 * The owner's actions that send mail, and the read of a connected calendar (ADR 0110 §4, §13, §14; plan B6 item 2a, B7
 * item 4), behind `POST /api/bookings/owner`. The database functions are granted to the service role only
 * (20261220120000_booking_review.sql, 20261223100000_booking_calendars.sql) and take the account first: the route passes
 * the signed-in user's id, never one from the body. The address keys (the account's HMAC and the global one) are
 * computed here, never in the browser; the e-mails each call wrote come back unclaimed and are claimed by id
 * (`booking_notifications_claim_ids`) for `sendClaimed` in `after()`. Over the global cap a move, a cancellation or a
 * decision stands without its e-mail (`mailed: false`); a resend or a code is refused (`limit` with `email`), as is a
 * booking's fourth resend of a Berlin day (`resend`).
 */

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = z.string().regex(GUID);
const instant = z.string().max(40).refine((value) => !Number.isNaN(Date.parse(value)));
const locale = z.enum(["de", "en", "ar"]);

export const ownerBody = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("add"),
    optionId: id,
    startsAt: instant,
    name: z.string().max(400),
    email: z.string().max(400).optional(),
    phone: z.string().max(200).optional(),
    address: z.string().max(800).optional(),
    note: z.string().max(2000).optional(),
    locale: locale.optional(),
    override: z.boolean(),
    key: id,
  }),
  z.strictObject({ action: z.literal("move"), booking: id, startsAt: instant, optionId: id, key: id, override: z.boolean() }),
  z.strictObject({ action: z.literal("cancel"), booking: id, message: z.string().max(2000).nullable().optional() }),
  z.strictObject({ action: z.literal("decide"), booking: id, accept: z.boolean(), message: z.string().max(2000).nullable().optional() }),
  z.strictObject({ action: z.literal("resend"), notification: id }),
  z.strictObject({ action: z.literal("notifyEmail"), email: z.string().max(400) }),
  z.strictObject({ action: z.literal("times"), booking: id, fromDay: z.string().max(10), toDay: z.string().max(10) }),
  z.strictObject({ action: z.literal("calendarRead"), connection: id }),
]);
export type OwnerBody = z.infer<typeof ownerBody>;

/** A claimed e-mail as `booking_notifications_claim_ids` answers it. */
export interface ClaimedMail {
  id: string;
  claim: string;
  kind: string;
  recipient: string;
}

/** How long this request holds the e-mails it wrote before the outbox job may take them (B5 sends them in time). */
export const CLAIM_LEASE_SECONDS = 60;

export type OwnerOutcome =
  | { ok: true; status: 200; body: Record<string, unknown>; mails: string[] }
  | { ok: false; status: number; body: { ok: false; error: string; reason?: string; field?: string }; headers?: Record<string, string> };

const refused = (status: number, error: string, extra: { reason?: string; field?: string } = {}, headers?: Record<string, string>): OwnerOutcome => ({
  ok: false,
  status,
  body: { ok: false, error, ...extra },
  ...(headers ? { headers } : {}),
});

/** The wait a limit's refusal names: the owner's daily ones (resends, codes, the address's cap) end at Berlin midnight. */
export function ownerLimitWait(reason: string, now: Date = new Date()): number {
  return reason === "resend" || reason === "notify_code" ? secondsToNextBerlinDay(now) : limitWait(reason, now);
}

/**
 * A database refusal of an owner action, as the route answers it (ADR 0110 §5's map from the owner's side): a time
 * that is taken (overlap and buffers, the only hard rules) is 409 `taken`; a request moved too close to its own
 * deadline is 409 `notice`; a state that changed meanwhile 409 `state`; an e-mail past its expiry 409 `too_late`; a
 * move that would change what was agreed for a paid booking 409 `agreed` (ADR 0143).
 */
export function ownerRefusal(error: DatabaseError, now: Date = new Date()): OwnerOutcome {
  if (error.code === "55P03" || error.code === "40P01") return refused(503, "busy_retry", {}, { "Retry-After": String(BUSY_RETRY_SECONDS) });
  if (missingInDatabase(error)) return refused(503, "unavailable");
  const code = sqlCode(error);
  switch (code) {
    case "taken":
    case "busy":
    case "closed":
    case "cap":
      return refused(409, "taken");
    case "notice":
    case "window":
      return refused(409, "notice");
    case "state":
    case "too_late":
    case "conflict":
    case "agreed":
      return refused(409, code);
    case "service":
    case "option":
      return refused(410, "option");
    case "notFound":
    case "notPublic":
      return refused(404, "notFound");
    case "forbidden":
      return refused(403, "forbidden");
    // An own entry without the contract for data processing or without the health answer "no" (§17): which of the two.
    case "agreement":
      return refused(409, "agreement", { reason: error.details === "health" ? "health" : "dpa" });
    case "key_reuse":
      return refused(422, "key_reuse");
    case "invalid":
    case "range":
      return refused(400, "invalid", error.details ? { field: error.details } : {});
    case "limit": {
      const reason = error.details ?? "";
      return refused(429, "limit", { reason }, { "Retry-After": String(ownerLimitWait(reason, now)) });
    }
    default:
      return refused(502, "failed");
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The e-mails an answer lists (`notifications: [{ id, kind, recipient }]`). */
export function mailsOf(answer: unknown): string[] {
  if (!isRecord(answer) || !Array.isArray(answer.notifications)) return [];
  return answer.notifications.flatMap((note) => (isRecord(note) && typeof note.id === "string" && GUID.test(note.id) ? [note.id] : []));
}

/** The SHA-256 of the fields that make a move or an entry (never the key): the same key with other fields is `key_reuse`. */
export function requestHash(fields: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

/** A trimmed text, or null for none or an empty one. */
const textOrNull = (value: string | undefined): string | null => {
  const text = value?.trim() ?? "";
  return text === "" ? null : text;
};

const answerOf = (data: unknown, keys: readonly string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  if (!isRecord(data)) return out;
  for (const key of keys) if (key in data) out[key] = data[key];
  return out;
};

/** What the dashboard may read of an answer: the booking's id, status and times, and the action's own outcome. */
const ANSWER_KEYS = ["id", "reference", "status", "starts_at", "ends_at", "expires_at", "saved", "warnings", "mailed", "decided", "expired", "revision"] as const;

/** The account's username (the availability read names the account by it). */
async function usernameOf(service: Db, account: string): Promise<string | null> {
  const { data } = await service.from("profiles").select("username").eq("id", account).maybeSingle();
  return typeof data?.username === "string" ? data.username : null;
}

/**
 * Runs one owner action for `account` with the service-role client. Answers the dashboard's body and the e-mails the
 * call wrote (to claim and send after the answer), or the refusal.
 */
export async function runOwnerAction(service: Db, account: string, body: OwnerBody, secrets: BookingSecrets, now: Date = new Date()): Promise<OwnerOutcome> {
  const done = (data: unknown): OwnerOutcome => ({ ok: true, status: 200, body: { ok: true, ...answerOf(data, ANSWER_KEYS) }, mails: mailsOf(data) });
  switch (body.action) {
    case "add": {
      const name = body.name.trim();
      if (name.length < 1 || name.length > 80) return refused(400, "invalid", { field: "name" });
      const email = body.email?.trim() ? body.email.trim() : null;
      const keys = email === null ? null : emailKeys(secrets, account, email);
      if (email !== null && keys === null) return refused(400, "invalid", { field: "email" });
      const input = {
        option_id: body.optionId,
        starts_at: new Date(body.startsAt).toISOString(),
        name,
        email: email === null ? null : email.toLowerCase(),
        email_hmac: keys?.account ?? null,
        global_hmac: keys?.global ?? null,
        phone: textOrNull(body.phone),
        address: textOrNull(body.address),
        note: textOrNull(body.note),
        locale: body.locale ?? null,
        override: body.override,
        idempotency_key: body.key,
        request_hash: requestHash([body.optionId, body.startsAt, name, email, body.phone ?? null, body.address ?? null, body.note ?? null, body.locale ?? null]),
      };
      const { data, error } = await service.rpc("booking_owner_add", { account, input: input as Json });
      return error ? ownerRefusal(error, now) : done(data);
    }
    case "move": {
      const { data, error } = await service.rpc("booking_owner_move", {
        account,
        booking: body.booking,
        move_to: new Date(body.startsAt).toISOString(),
        move_option: body.optionId,
        move_key: body.key,
        override: body.override,
        move_hash: requestHash([body.booking, body.startsAt, body.optionId]),
      });
      return error ? ownerRefusal(error, now) : done(data);
    }
    case "cancel": {
      const message = body.message?.trim() ? body.message.trim().slice(0, 500) : undefined;
      const { data, error } = await service.rpc("booking_owner_cancel", { account, booking: body.booking, ...(message ? { message } : {}) });
      return error ? ownerRefusal(error, now) : done(data);
    }
    case "decide": {
      const message = body.message?.trim() ? body.message.trim().slice(0, 500) : undefined;
      const { data, error } = await service.rpc("booking_owner_decide", { account, booking: body.booking, accept: body.accept, ...(message ? { message } : {}) });
      return error ? ownerRefusal(error, now) : done(data);
    }
    case "resend": {
      const { data, error } = await service.rpc("booking_owner_resend", { account, notification: body.notification });
      return error ? ownerRefusal(error, now) : done(data);
    }
    case "notifyEmail": {
      const keys = emailKeys(secrets, account, body.email);
      if (keys === null) return refused(400, "invalid", { field: "email" });
      const { data, error } = await service.rpc("booking_notify_email_start", { account, email: body.email.trim().toLowerCase(), global_hmac: keys.global });
      return error ? ownerRefusal(error, now) : done(data);
    }
    case "times": {
      const fromDay = readDay(body.fromDay);
      const toDay = readDay(body.toDay);
      if (fromDay === null || toDay === null || toDay < fromDay || addDays(fromDay, MAX_RANGE_DAYS - 1) < toDay) return refused(400, "invalid", { field: "range" });
      const username = await usernameOf(service, account);
      if (username === null) return refused(404, "notFound");
      const read = await readAvailability(service, username, fromDay, toDay, body.booking);
      if (read.kind === "error") return ownerRefusal(read.error, now);
      const rows: AvailabilityRows | null = read.kind === "rows" ? read.rows : null;
      return { ok: true, status: 200, body: { ok: true, rows }, mails: [] };
    }
    case "calendarRead": {
      let outcome: Awaited<ReturnType<typeof readOneForOwner>>;
      try {
        outcome = await readOneForOwner(calendarEnv(service), account, body.connection);
      } catch (error) {
        if (error instanceof CalendarDatabaseError) return ownerRefusal(error.database, now);
        throw error;
      }
      if (outcome === "forbidden") return refused(403, "forbidden");
      if (outcome === "notFound") return refused(404, "notFound");
      if (outcome === "tooSoon") return refused(429, "tooSoon", {}, { "Retry-After": String(BOOKING_LIMITS.calendarManualReadSeconds) });
      // The calendar's own state (`my_booking_calendars`) says whether it could be read.
      return { ok: true, status: 200, body: { ok: true }, mails: [] };
    }
  }
}

/** Claims the e-mails a call wrote, for this request alone (`booking_notifications_claim_ids`). */
export async function claimMails(service: Db, ids: readonly string[]): Promise<ClaimedMail[]> {
  if (ids.length === 0) return [];
  const { data, error } = await service.rpc("booking_notifications_claim_ids", { ids: [...ids], lease_seconds: CLAIM_LEASE_SECONDS });
  if (error) return [];
  return data.map((row) => ({ id: row.id, claim: row.claim, kind: row.kind, recipient: row.recipient }));
}

/**
 * Sends the claimed e-mails, after the answer has gone (`after()`), through the outbox (plan B5): each under its own
 * claim, marked with `booking_notification_done`. Answers how many were held. Nothing is logged but counts and codes:
 * never an address, a name or a code.
 */
export async function sendClaimed(mails: readonly ClaimedMail[]): Promise<number> {
  const states = await sendOutboxClaimed(outboxEnv(), mails);
  return Object.values(states).reduce((sum, count) => sum + count, 0);
}
