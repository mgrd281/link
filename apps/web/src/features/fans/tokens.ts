import "server-only";

import { createHash, randomBytes } from "node:crypto";

/**
 * The two links of a sign-up (ADR 0122). The confirmation link carries a random token (32 bytes, base64url); the
 * unsubscribe link's token is derived from it one way, so the page behind the confirmation link can show the
 * unsubscribe link too, while the unsubscribe link reveals nothing that confirms. The database keeps only the sha256
 * (hex) of each: a copy of the table opens no link. A new sign-up of the same address makes new links (the old ones
 * stop working).
 */

/** A token as the links carry it: 43 base64url characters. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const isFanToken = (value: unknown): value is string => typeof value === "string" && TOKEN.test(value);

/** sha256 as 64 hex digits: what `fan_subscribers` stores and the functions look up. */
export const tokenHash = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

/** The unsubscribe token that belongs to a confirmation token. */
export const unsubscribeToken = (confirmToken: string): string =>
  createHash("sha256").update(`linkyo-fan-unsubscribe\u0000${confirmToken}`, "utf8").digest("base64url");

export interface FanTokens {
  confirm: string;
  unsubscribe: string;
  confirmHash: string;
  unsubscribeHash: string;
}

/** A fresh pair of links for one sign-up. */
export function fanTokens(random: () => Buffer = () => randomBytes(32)): FanTokens {
  const confirm = random().toString("base64url");
  const unsubscribe = unsubscribeToken(confirm);
  return { confirm, unsubscribe, confirmHash: tokenHash(confirm), unsubscribeHash: tokenHash(unsubscribe) };
}
