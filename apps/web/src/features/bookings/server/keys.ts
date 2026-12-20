import { createHmac, hkdfSync } from "node:crypto";

import { addressPart } from "@/lib/rate-limit";
import { ipHash } from "@/lib/server/ip-hash";

import { normaliseEmail } from "./normalise";
import { subkey, type BookingSecrets } from "./tokens";

/**
 * The IP key a booking counts under (ADR 0110 §10, EW10): the address's /64 for IPv6, the whole address for IPv4
 * (`addressPart`), hashed with the daily Berlin salt (`ipHash`). Every instance gives one network the same key all day
 * and a different one the next, and rotating addresses inside one /64 does not escape the limits. "booking" separates
 * it from the IP hashes other features keep. Null for no address and for the machine itself (local runs). The database
 * never sees an address: booking_create, booking_link_resend and booking_limit_take take this key.
 */
export function bookingIpKey(ip: string, now: Date = new Date()): string | null {
  const part = addressPart(ip);
  return part === null ? null : ipHash(`booking\u0000${part}`, now);
}

/** Both HMACs of one e-mail address: `account` for the per-account limits and the link resend, `global` for the cap. */
export interface EmailKeys {
  account: string;
  global: string;
}

const derive = (key: Buffer, info: string): Buffer => Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), info, 32));

/** The account's own subkey of the `email` subkey: its HMACs mean nothing at another account. */
const accountKey = (secret: string, profileId: string) => derive(subkey(secret, "email"), `account:${profileId.toLowerCase()}`);
const globalKey = (secret: string) => derive(subkey(secret, "email"), "global");
const hex = (key: Buffer, value: string) => createHmac("sha256", key).update(value).digest("hex");

/**
 * The e-mail keys of `address` at account `profileId` (ADR 0110 §10): the address normalised (normalise.ts), then an
 * HMAC under the account's subkey and one under the global subkey, 64 hex digits each, under the current secret. Null
 * when the address is no address. The account is its profile id, never the username, which can change.
 */
export function emailKeys(secrets: BookingSecrets, profileId: string, address: string): EmailKeys | null {
  return emailKeysUnder(secrets.current, profileId, address);
}

/** The same under one given secret (the link resend also asks under the previous secret during a rotation). */
export function emailKeysUnder(secret: string, profileId: string, address: string): EmailKeys | null {
  const normal = normaliseEmail(address);
  if (normal === null) return null;
  return { account: hex(accountKey(secret, profileId), normal), global: hex(globalKey(secret), normal) };
}
