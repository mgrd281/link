import "server-only";

import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * The word a browser gets with the code it asked for (`held` in the answer of /api/auth/code): that its request made the
 * sign-up of this e-mail address and gave it this page address. Somebody who mistyped the e-mail address goes back and puts
 * it right; with the word their next request may take the page address along, which the sign-up with the wrong one would
 * keep until it is deleted after 7 days. The form keeps it in memory and nothing is stored: it is an HMAC under a key made
 * from the server's own (as lib/server/shared-limit.ts), so nobody makes one for a sign-up that is not theirs. The salt
 * makes it another one every time, so that asking twice tells nobody whether a mailbox has an account.
 */
const SALT = 16;
const PROOF = 32;

function proof(salt: Buffer, email: string, username: string): Buffer {
  const key = Buffer.from(hkdfSync("sha256", process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", "", "linkyo-held-name", 32));
  return createHmac("sha256", key).update(salt).update(JSON.stringify([email, username])).digest();
}

export function heldWord(email: string, username: string): string {
  const salt = randomBytes(SALT);
  return Buffer.concat([salt, proof(salt, email, username)]).toString("base64url");
}

/** For a request that only sent another code: looks like the word and opens nothing, so the answer never tells the two apart. */
export const emptyWord = (): string => randomBytes(SALT + PROOF).toString("base64url");

export function holds(word: string, email: string, username: string): boolean {
  const given = Buffer.from(word, "base64url");
  return given.length === SALT + PROOF && timingSafeEqual(given.subarray(SALT), proof(given.subarray(0, SALT), email, username));
}
