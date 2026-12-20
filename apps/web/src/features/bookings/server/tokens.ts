import "server-only";

import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * The visitor's keys to a booking (ADR 0110 §8–§10), all derived from one secret and never stored.
 *
 * `BOOKING_TOKEN_SECRET` (at least 32 bytes) gives one subkey per purpose by HKDF-SHA256: `manage` (the manage link's
 * token), `code` (the 10-character manage code in every e-mail), `receipt` (receipt.ts), `form` (the signed form start)
 * and `email` (keys.ts's address HMACs). Nothing derived from them is written to the database: a token carries the
 * booking's id and a mac over `id:token_version`, so the route finds the booking by id, reads its `token_version`
 * (`booking_token_version`) and recomputes the mac. A rotation therefore changes nothing stored: while
 * `BOOKING_TOKEN_SECRET_PREVIOUS` is set (the 30 days after a rotation, docs/SUPABASE_SETUP.md), a token or code made
 * under the old secret verifies too; every e-mail written after the rotation carries one under the new secret.
 * Raising `token_version` revokes every token and code of that booking at once.
 *
 * Every check compares in constant time, under the current and (when set) the previous secret, both always computed.
 */

export const TOKEN_PURPOSES = ["manage", "code", "receipt", "form", "email"] as const;
export type TokenPurpose = (typeof TOKEN_PURPOSES)[number];

/** The secrets' shortest length in bytes (the build guard refuses a shorter one, features/bookings/build-guard.ts). */
export const MIN_SECRET_BYTES = 32;

export interface BookingSecrets {
  current: string;
  /** Set only during a rotation's 30 days; never equal to `current`. */
  previous: string | null;
}

const long = (value: string | undefined): value is string => value !== undefined && Buffer.byteLength(value, "utf8") >= MIN_SECRET_BYTES;

/**
 * The booking secrets of this deployment, or null when `BOOKING_TOKEN_SECRET` is missing or shorter than 32 bytes (the
 * routes then answer 503 `unavailable`; a build with real accounts and the flag on never gets that far). A previous
 * secret that is too short or equal to the current one is ignored.
 */
export function bookingSecrets(env: Readonly<Record<string, string | undefined>> = process.env): BookingSecrets | null {
  const current = env.BOOKING_TOKEN_SECRET;
  if (!long(current)) return null;
  const previous = env.BOOKING_TOKEN_SECRET_PREVIOUS;
  return { current, previous: long(previous) && previous !== current ? previous : null };
}

const subkeys = new Map<string, Buffer>();

/** The purpose's subkey of `secret` (HKDF-SHA256, no salt, info `linkyo/bookings/<purpose>`, 32 bytes), memoised. */
export function subkey(secret: string, purpose: TokenPurpose): Buffer {
  const memo = `${purpose}\u0000${secret}`;
  const known = subkeys.get(memo);
  if (known) return known;
  const key = Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), `linkyo/bookings/${purpose}`, 32));
  if (subkeys.size > 32) subkeys.clear();
  subkeys.set(memo, key);
  return key;
}

const mac = (key: Buffer, message: string): Buffer => createHmac("sha256", key).update(message).digest();

/** The secrets to check against, current first. */
const both = (secrets: BookingSecrets): string[] => (secrets.previous === null ? [secrets.current] : [secrets.current, secrets.previous]);

/** Constant-time equality of two strings of the same alphabet; a length difference is no secret. */
function same(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

/** Whether `given` equals the value `make` derives under any of the secrets; every secret is always computed. */
function matchesAny(secrets: BookingSecrets, make: (secret: string) => string, given: string): boolean {
  let found = false;
  for (const secret of both(secrets)) found = same(make(secret), given) || found;
  return found;
}

// ── The booking id in 22 characters ─────────────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHORT_ID = /^[A-Za-z0-9_-]{22}$/;

/** A UUID's 16 bytes in base64url (22 characters), the id part of a token. */
export function shortId(uuid: string): string {
  const lower = uuid.toLowerCase();
  if (!UUID.test(lower)) throw new TypeError("not a UUID");
  return Buffer.from(lower.replaceAll("-", ""), "hex").toString("base64url");
}

/** The UUID of a token's id part, or null for anything that is not one exactly (no second spelling decodes). */
export function uuidOf(short: string): string | null {
  if (!SHORT_ID.test(short)) return null;
  const bytes = Buffer.from(short, "base64url");
  if (bytes.length !== 16 || bytes.toString("base64url") !== short) return null;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ── The manage token: <id>.<mac> ────────────────────────────────────────────────────────────

const TOKEN = /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;

const manageMac = (secret: string, id: string, version: number) => mac(subkey(secret, "manage"), `${id}:${version}`).toString("base64url");

/** The manage token of booking `id` at `version`, under the current secret: 22 + 1 + 43 characters. */
export function manageToken(secrets: BookingSecrets, id: string, version: number): string {
  return `${shortId(id)}.${manageMac(secrets.current, id.toLowerCase(), version)}`;
}

/** The booking a token names, from its shape alone (nothing verified yet), or null for anything else. */
export function tokenBooking(token: unknown): string | null {
  if (typeof token !== "string") return null;
  const parts = TOKEN.exec(token);
  return parts?.[1] === undefined ? null : uuidOf(parts[1]);
}

/**
 * Whether `token` is booking `id`'s at `version` under the current or the previous secret. A caller that found no
 * booking passes a version anyway (0) and gets false after the same work, so an unknown id answers in the same time.
 */
export function manageTokenValid(secrets: BookingSecrets, token: string, id: string, version: number): boolean {
  const parts = TOKEN.exec(token);
  const given = parts?.[2] ?? "";
  const named = parts?.[1] === undefined ? null : uuidOf(parts[1]);
  const valid = matchesAny(secrets, (secret) => manageMac(secret, id.toLowerCase(), version), given);
  return valid && named === id.toLowerCase();
}

// ── The manage code: 10 characters of Crockford base32 ──────────────────────────────────────

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const MANAGE_CODE_LENGTH = 10;

/** 50 bits of the `code` subkey's HMAC over `id:token_version`, as 10 Crockford base32 characters. */
function codeOf(secret: string, id: string, version: number): string {
  const digest = mac(subkey(secret, "code"), `${id}:${version}`);
  // The digest's first 50 bits, most significant first, five at a time.
  let bits = 0n;
  for (const byte of digest.subarray(0, 7)) bits = (bits << 8n) | BigInt(byte);
  bits >>= 6n;
  let code = "";
  for (let shift = (MANAGE_CODE_LENGTH - 1) * 5; shift >= 0; shift -= 5) code += CROCKFORD.charAt(Number((bits >> BigInt(shift)) & 31n));
  return code;
}

/** The manage code printed in every e-mail of booking `id` at `version`, under the current secret. */
export function manageCode(secrets: BookingSecrets, id: string, version: number): string {
  return codeOf(secrets.current, id.toLowerCase(), version);
}

/**
 * A typed manage code as the derivation spells it, or null: case, spaces and hyphens do not matter, and the letters
 * people confuse read as Crockford says (I and L as 1, O as 0). U is no Crockford character.
 */
export function normaliseManageCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 40) return null;
  const code = input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(code) ? code : null;
}

/** Whether `typed` is booking `id`'s manage code at `version` under the current or the previous secret. */
export function manageCodeValid(secrets: BookingSecrets, typed: unknown, id: string, version: number): boolean {
  const code = normaliseManageCode(typed) ?? "";
  return matchesAny(secrets, (secret) => codeOf(secret, id.toLowerCase(), version), code) && code !== "";
}

// ── The signed form start (§10: a soft signal) ──────────────────────────────────────────────

/** A form sent sooner than this after it was shown is too fast for a person: the booking needs the e-mailed code. */
export const FORM_START_MIN_MS = 3_000;
/** A form start older than this counts as missing (so one signed value is not good for ever). */
export const FORM_START_MAX_MS = 24 * 60 * 60 * 1000;

const formMac = (secret: string, username: string, issued: number) =>
  mac(subkey(secret, "form"), `form:${username.toLowerCase()}:${issued}`).toString("base64url");

/** The value the booking form carries in a hidden field: when it was shown, signed for this creator. */
export function formStart(secrets: BookingSecrets, username: string, now: Date = new Date()): string {
  const issued = now.getTime();
  return `${issued.toString(36)}.${formMac(secrets.current, username, issued)}`;
}

/**
 * Whether a booking form looks filled by a person: a valid form start for this creator, at least 3 seconds and at most
 * a day old. False for a missing, foreign, forged, too fast or stale one, which leads to `pending_code`, never to a
 * refusal (autofill users with one service are fast, and the e-mailed code lets them through).
 */
export function formStartHuman(secrets: BookingSecrets, value: unknown, username: string, now: Date = new Date()): boolean {
  if (typeof value !== "string" || value.length > 80) return false;
  const [issuedText = "", given = ""] = value.split(".");
  const issued = /^[0-9a-z]{1,11}$/.test(issuedText) ? Number.parseInt(issuedText, 36) : Number.NaN;
  if (!Number.isSafeInteger(issued)) return false;
  const signed = matchesAny(secrets, (secret) => formMac(secret, username, issued), given);
  const age = now.getTime() - issued;
  return signed && age >= FORM_START_MIN_MS && age <= FORM_START_MAX_MS;
}
