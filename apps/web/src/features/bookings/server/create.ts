import "server-only";

import { createHash } from "node:crypto";

import { USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN } from "@linkyo/blocks/rules";
import { createTranslator } from "next-intl";
import * as z from "zod";

import { EMAIL } from "@/features/bookings/email-rule";
import { canonicalZone } from "@/features/bookings/zones";
import type { Db } from "@/lib/supabase/server";

import { withNearest } from "./availability";
import { bookingIpKey, emailKeys } from "./keys";
import { normaliseEmail } from "./normalise";
import { sendInline } from "./outbox";
import { makeReceipt } from "./receipt";
import { databaseRefusal, isTimeRefusal, refusal, type Refusal } from "./respond";
import { formStartHuman, manageToken, type BookingSecrets } from "./tokens";

/**
 * A visitor's booking (ADR 0110 §5, §8, §10): the one create code behind `POST /api/bookings/<username>` (JSON, the
 * island) and B4's server action (the form without JavaScript). The body is checked and normalised here, the e-mail
 * keyed (keys.ts), the IP keyed (`bookingIpKey`), the form start read as a soft signal, and `booking_create` decides
 * everything else in one transaction: the gate, the option, the time, the limits and the status.
 *
 * - A honeypot that holds anything is refused before the database is asked (400 `invalid`).
 * - A missing, foreign or too fast form start never refuses: it asks `booking_create` to escalate, so the booking
 *   becomes a `pending_code` hold the e-mailed code confirms (§10).
 * - The request hash is the SHA-256 of the normalised booking fields (never the key, the form start or the honeypot),
 *   so a retry with the same key and the same fields answers the first booking, and the same key with other fields
 *   `key_reuse` (422).
 * - A paid appointment sends the digest of what the page showed (`agreed`), so nothing is booked that was not seen (409
 *   `changed`), and, where there is a right to withdraw, that the box for the early start is ticked (`early`). The words
 *   beside the box are read here, in the request's language: the browser never says what its visitor agreed to.
 * - The answer carries the booking's public state, the manage token (in the JSON body only, never in an address) and
 *   the display-only receipt. The first-send rows come back claimed by this request; until B5 nothing sends them and
 *   the lease lapses (plan B3 item 8).
 * - Nothing here logs the visitor's name, address, e-mail or any token.
 */

/** A booking POST's body is small: at most 4 KB (§10). */
export const BOOKING_BODY_MAX = 4096;
/** The honeypot's field name: hidden from people and assistive technology, never filled by autofill. */
export const HONEYPOT = "homepage";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = z.string().regex(GUID);

/** The JSON the island sends (B4's no-JavaScript form posts the same names). */
export const bookingBody = z.strictObject({
  optionId: id,
  serviceId: id.optional(),
  startsAt: z.string().max(40),
  name: z.string().max(400),
  email: z.string().max(400),
  phone: z.string().max(200).optional(),
  address: z.string().max(800).optional(),
  note: z.string().max(2000).optional(),
  locale: z.enum(["de", "en", "ar"]).optional(),
  timeZone: z.string().max(64).optional(),
  agreed: z.string().max(64).optional(),
  early: z.literal(true).optional(),
  idempotencyKey: id,
  formStart: z.string().max(80).optional(),
  [HONEYPOT]: z.string().max(400).optional(),
});
export type BookingBody = z.infer<typeof bookingBody>;

/** The fields a booking keeps, as booking_create checks them (its limits, ADR §3). */
export const FIELD_MAX = { name: 80, phone: 32, address: 200, note: 500 } as const;

// eslint-disable-next-line no-control-regex -- control characters are what is removed.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]+/g;
// eslint-disable-next-line no-control-regex -- the same, keeping line breaks.
const CONTROL_BUT_LINES = /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f]+/g;

const oneLine = (value: string | undefined) => (value ?? "").replace(CONTROL, " ").replace(/\s+/g, " ").trim();
const lines = (value: string | undefined) => (value ?? "").replace(/\r\n?/g, "\n").replace(CONTROL_BUT_LINES, " ").trim();

export interface BookingRequest {
  optionId: string;
  serviceId: string | null;
  /** ISO, whole minutes. */
  startsAt: string;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  note: string | null;
  locale: "de" | "en" | "ar";
  timeZone: string | null;
  /** A paid option: the offer's digest as the page was given it. */
  agreed: string | null;
  /** The box for the early start was ticked. */
  early: boolean;
  idempotencyKey: string;
  formStart: string | null;
}

/** A username as a route segment names it, or null (then the route answers 404). */
export function routeUsername(value: string): string | null {
  const name = value.trim().toLowerCase();
  return name.length >= USERNAME_MIN && name.length <= USERNAME_MAX && USERNAME_PATTERN.test(name) ? name : null;
}

const invalid = (field: string): Refusal => refusal(400, "invalid", { field });

/** The body checked and normalised, or the refusal (400 `invalid` with the field; the honeypot without one). */
export function readBookingBody(raw: unknown): BookingRequest | Refusal {
  const parsed = bookingBody.safeParse(raw);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return invalid(typeof field === "string" ? field : "input");
  }
  const body = parsed.data;
  if ((body[HONEYPOT] ?? "").trim() !== "") return refusal(400, "invalid");
  const start = new Date(body.startsAt);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(body.startsAt) || Number.isNaN(start.getTime()) || start.getTime() % 60_000 !== 0) return invalid("startsAt");
  const name = oneLine(body.name);
  if (name === "" || name.length > FIELD_MAX.name) return invalid("name");
  const email = body.email.trim().toLowerCase();
  if (normaliseEmail(email) === null || !EMAIL.test(email)) return invalid("email");
  const phone = oneLine(body.phone);
  if (phone.length > FIELD_MAX.phone) return invalid("phone");
  const address = oneLine(body.address);
  if (address.length > FIELD_MAX.address) return invalid("address");
  const note = lines(body.note);
  if (note.length > FIELD_MAX.note) return invalid("note");
  return {
    optionId: body.optionId.toLowerCase(),
    serviceId: body.serviceId?.toLowerCase() ?? null,
    startsAt: start.toISOString(),
    name,
    email,
    phone: phone || null,
    address: address || null,
    note: note || null,
    locale: body.locale ?? "de",
    // The IANA primary name, or null for anything that is no zone here (EG15): Postgres knows legacy links
    // ("Europe/Kiev") and "Factory" as well, and compares names case-sensitively, so the route stores what it checked.
    timeZone: canonicalZone(body.timeZone),
    agreed: body.agreed ?? null,
    early: body.early === true,
    idempotencyKey: body.idempotencyKey.toLowerCase(),
    formStart: body.formStart ?? null,
  };
}

/** SHA-256 of the booking's own fields: what makes a retry with the same key the same request. */
export function requestHash(request: BookingRequest): string {
  const fields = [
    request.optionId,
    request.serviceId,
    request.startsAt,
    request.name,
    request.email,
    request.phone,
    request.address,
    request.note,
    request.locale,
    request.timeZone,
    // A free appointment has neither: its hash is the one it always had.
    ...(request.agreed !== null || request.early ? [request.agreed, request.early] : []),
  ];
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

/** What booking_create answers (`booking_answer`). */
interface BookingAnswer {
  id: string;
  reference: string;
  status: string;
  token_version: number;
  starts_at: string;
  ends_at: string;
  expires_at: string | null;
  sequence: number;
  claim: string | null;
  notifications: readonly { id: string; kind: string; recipient: string }[];
}

const isAnswer = (value: unknown): value is BookingAnswer =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as BookingAnswer).id === "string" &&
  typeof (value as BookingAnswer).reference === "string" &&
  typeof (value as BookingAnswer).token_version === "number";

/** The booking's state the visitor may see. */
export interface VisitorBooking {
  reference: string;
  status: string;
  startsAt: string;
  endsAt: string;
  expiresAt: string | null;
}

export const visitorBooking = (row: Pick<BookingAnswer, "reference" | "status" | "starts_at" | "ends_at" | "expires_at">): VisitorBooking => ({
  reference: row.reference,
  status: row.status,
  startsAt: new Date(row.starts_at).toISOString(),
  endsAt: new Date(row.ends_at).toISOString(),
  expiresAt: row.expires_at === null ? null : new Date(row.expires_at).toISOString(),
});

export interface Created {
  ok: true;
  /** 201 for a new booking, 200 for a retry that found the first one. */
  status: 200 | 201;
  booking: VisitorBooking;
  manageToken: string;
  receipt: string;
  /** This request's claim on the first-send rows (B5 sends them in `after()`); never sent to the browser. */
  claim: string | null;
  notifications: readonly string[];
}

export interface CreateInput {
  client: Db;
  secrets: BookingSecrets;
  username: string;
  body: unknown;
  /** The client address (`requestPlace(headers).ip`). */
  ip: string;
  now?: Date | undefined;
}

/**
 * How long a repeated request (the same idempotency key and fields) still gets the manage token. The key exists for a
 * lost answer: the island retries within seconds, a reload without JavaScript re-posts within minutes. Later the key
 * alone hands out nothing but the booking's state (ADR 0110 §8: the receipt authorises nothing; review of B4 and B6).
 */
export const REPLAY_TOKEN_MINUTES = 15;

/** Whether the booking was made within REPLAY_TOKEN_MINUTES before `now` (false when it cannot be read). */
async function madeLately(client: Db, id: string, now: Date): Promise<boolean> {
  const { data } = await client.from("bookings").select("created_at").eq("id", id).maybeSingle();
  const made = data ? Date.parse(data.created_at) : Number.NaN;
  return now.getTime() - made <= REPLAY_TOKEN_MINUTES * 60_000;
}

/** The account's id by its username: the e-mail keys are per account, and a username can change. */
async function accountOf(client: Db, username: string): Promise<{ id: string } | null | Refusal> {
  const { data, error } = await client.from("profiles").select("id").eq("username", username).maybeSingle();
  if (error) return databaseRefusal(error);
  return data === null ? null : { id: data.id };
}

const MESSAGES = {
  de: () => import("@/messages/de.json"),
  en: () => import("@/messages/en.json"),
  ar: () => import("@/messages/ar.json"),
} as const;

/** The words beside the box for the early start, as step 3 draws them, with `{name}` left for the database to fill. */
export async function earlyText(locale: BookingRequest["locale"]): Promise<string> {
  const messages = (await MESSAGES[locale]()).default;
  return createTranslator({ locale, messages, namespace: "booking.flow.early" })("label", { name: "{name}" });
}

export async function createBooking({ client, secrets, username: segment, body, ip, now = new Date() }: CreateInput): Promise<Created | Refusal> {
  const username = routeUsername(segment);
  if (username === null) return refusal(404, "notFound");
  const request = readBookingBody(body);
  if ("ok" in request) return request;
  const account = await accountOf(client, username);
  if (account === null) return refusal(404, "notFound");
  if ("ok" in account) return account;
  const keys = emailKeys(secrets, account.id, request.email);
  if (keys === null) return invalid("email");

  const { data, error } = await client.rpc("booking_create", {
    input: {
      handle: username,
      option_id: request.optionId,
      ...(request.serviceId ? { service_id: request.serviceId } : {}),
      starts_at: request.startsAt,
      name: request.name,
      email: request.email,
      phone: request.phone,
      address: request.address,
      note: request.note,
      locale: request.locale,
      time_zone: request.timeZone,
      ...(request.agreed === null ? {} : { agreed: request.agreed }),
      ...(request.early ? { early_text: await earlyText(request.locale) } : {}),
      email_hmac: keys.account,
      global_hmac: keys.global,
      ip_key: bookingIpKey(ip, now),
      escalate: !formStartHuman(secrets, request.formStart, username, now),
      idempotency_key: request.idempotencyKey,
      request_hash: requestHash(request),
    },
  });
  if (error) {
    const outcome = databaseRefusal(error, now);
    return isTimeRefusal(outcome.error) ? withNearest(outcome, { client, username, optionId: request.optionId, start: new Date(request.startsAt), now }) : outcome;
  }
  if (!isAnswer(data)) return refusal(502, "failed");
  // A first answer always carries the token; a repeat only while the booking is new (a lost answer, not a found key).
  const token = data.claim !== null || (await madeLately(client, data.id, now));
  sendInline(data);
  return {
    ok: true,
    status: data.claim === null ? 200 : 201,
    booking: visitorBooking(data),
    manageToken: token ? manageToken(secrets, data.id, data.token_version) : "",
    receipt: makeReceipt(secrets, data.id, now),
    claim: data.claim,
    notifications: data.notifications.map((note) => note.id),
  };
}

/** The create answer as the island receives it: the claim and the notification ids stay on the server. */
export const createdBody = (created: Created) => ({ ok: true, booking: created.booking, manageToken: created.manageToken, receipt: created.receipt });
