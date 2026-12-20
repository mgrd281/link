import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { shortId, subkey, uuidOf, type BookingSecrets } from "./tokens";

/**
 * The success view's receipt (ADR 0110 §8): display only. It sits in the success view's address (`?receipt=`) so a
 * reload can show the booking's state and, for two minutes (`full_until`), the full e-mail address; after that the
 * address shows masked. It authorises nothing: no change, no correction, no manage page (those take the manage token,
 * which never enters an address), and it lapses an hour after the booking. Only the create answer hands one out; the
 * status lookup never does.
 *
 * Shape: `<id>.<expiry>.<full_until>.<mac>`, the booking id in 22 characters, both times as Unix seconds in base 36,
 * and the `receipt` subkey's HMAC over `id:expiry:full_until` (base64url). Checked under the current and the previous
 * secret, like every booking key.
 */

/** How long a receipt shows anything. */
export const RECEIPT_SECONDS = 60 * 60;
/** How long it shows the full address. */
export const RECEIPT_FULL_SECONDS = 2 * 60;

const RECEIPT = /^([A-Za-z0-9_-]{22})\.([0-9a-z]{1,9})\.([0-9a-z]{1,9})\.([A-Za-z0-9_-]{43})$/;

const receiptMac = (secret: string, id: string, expiry: number, fullUntil: number) =>
  createHmac("sha256", subkey(secret, "receipt")).update(`${id}:${expiry}:${fullUntil}`).digest("base64url");

/** The receipt of booking `id`, made at `now`. */
export function makeReceipt(secrets: BookingSecrets, id: string, now: Date = new Date()): string {
  const issued = Math.floor(now.getTime() / 1000);
  const expiry = issued + RECEIPT_SECONDS;
  const fullUntil = issued + RECEIPT_FULL_SECONDS;
  const lower = id.toLowerCase();
  return `${shortId(lower)}.${expiry.toString(36)}.${fullUntil.toString(36)}.${receiptMac(secrets.current, lower, expiry, fullUntil)}`;
}

export interface Receipt {
  /** The booking. */
  id: string;
  /** Whether the view may still show the full address. */
  full: boolean;
}

/** What a receipt lets the view show at `now`, or null for a forged, foreign or lapsed one. */
export function readReceipt(secrets: BookingSecrets, value: unknown, now: Date = new Date()): Receipt | null {
  if (typeof value !== "string") return null;
  const parts = RECEIPT.exec(value);
  if (!parts) return null;
  const [, short = "", expiryText = "", fullText = "", given = ""] = parts;
  const id = uuidOf(short);
  const expiry = Number.parseInt(expiryText, 36);
  const fullUntil = Number.parseInt(fullText, 36);
  if (id === null) return null;
  const want = Buffer.from(given);
  let signed = false;
  for (const secret of secrets.previous === null ? [secrets.current] : [secrets.current, secrets.previous]) {
    const made = Buffer.from(receiptMac(secret, id, expiry, fullUntil));
    signed = (made.length === want.length && timingSafeEqual(made, want)) || signed;
  }
  const seconds = now.getTime() / 1000;
  if (!signed || seconds >= expiry) return null;
  return { id, full: seconds < fullUntil };
}
