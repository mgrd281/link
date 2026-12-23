import { isUsernameFormat, RESERVED_USERNAMES } from "@linkyo/blocks/rules";

import { CREATOR_DOMAIN } from "@/lib/page-url";

import type { UsernameStatus } from "./types";

export const normalizeUsername = (username: string) => username.trim().toLowerCase();
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/**
 * What can be said about a username without asking the server: its format and the reserved names
 * (the database checks the same rules, see supabase/migrations). "ok" here can still be taken.
 */
export function localUsernameStatus(input: string): UsernameStatus {
  const username = normalizeUsername(input);
  if (!isUsernameFormat(username)) return "invalidUsername";
  if (RESERVED_USERNAMES.has(username)) return "reservedUsername";
  return "ok";
}

/** Until someone picks their address (in the welcome flow), a new page gets a neutral one. */
const PROVISIONAL = /^page-[a-z0-9]{6}$/;
export const isProvisionalUsername = (username: string) => PROVISIONAL.test(username);

/** A neutral, random address like "page-k3x9q2". Never derived from the email: that stays private. */
export function newProvisionalUsername(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `page-${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;
}

/** A name from an address, for a first guess: "mila-aurel" becomes "Mila Aurel". */
export function nameFromUsername(username: string): string {
  return username
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/** Letters that stay one letter when accents are taken off, written as people write them without a keyboard for them. */
const SPELLED: Readonly<Record<string, string>> = { ß: "ss", ø: "o", æ: "ae", œ: "oe", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i" };

/** A name as an address writes it, 30 characters at most: "Nora Müller" is "nora-muller" ("" when no letter from a to z and no digit is left). */
const addressWord = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[ßøæœłđðþı]/g, (letter) => SPELLED[letter] ?? "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/, "");

/** An address suggested from a name: "Mila Aurel" becomes "mila-aurel" ("" when nothing usable is left). */
export function suggestUsername(name: string): string {
  const slug = addressWord(name);
  return localUsernameStatus(slug) === "ok" ? slug : "";
}

/** One of our own page addresses, as people paste it: its first part is the name. */
const OUR_PAGE = new RegExp(`^(?:https?://)?(?:www\\.)?${CREATOR_DOMAIN.replaceAll(".", "\\.")}/([^/?#]*)`, "i");
/** Another site's address, or an e-mail address (it stays private: a public address is never made from one). */
const ELSEWHERE = /:\/\/|\S@\S|\S\.\S+\//;

/**
 * The address meant by what someone typed where the website asks for one (claim-form.tsx): a well-formed one stays as it
 * is, "https://linkyo.app/nora" and "@nora" lose what stands in front, and a name becomes an address ("Nora Müller":
 * "nora-muller"). "" when nothing can be made of it. The result can still be too short or reserved.
 */
export function addressFromTyped(typed: string): string {
  const text = (OUR_PAGE.exec(typed.trim())?.[1] ?? typed.trim()).replace(/^@/, "");
  if (isUsernameFormat(text.toLowerCase())) return text.toLowerCase();
  return ELSEWHERE.test(text) ? "" : addressWord(text);
}
