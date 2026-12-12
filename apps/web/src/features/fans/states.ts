/**
 * The words a sign-up's answer and the links' pages are built from (ADR 0122). Pure: the routes, the result pages and
 * the form's island share them.
 */

export const FAN_LOCALES = ["de", "en", "ar"] as const;
export type FanLocale = (typeof FAN_LOCALES)[number];

export const isFanLocale = (value: unknown): value is FanLocale => typeof value === "string" && (FAN_LOCALES as readonly string[]).includes(value);

/**
 * What a visitor learns after signing up:
 * - sent: an e-mail is on its way (also for an address already waiting or listed, so nobody can test addresses);
 * - sample: an example or a preview, nothing was sent or kept;
 * - invalid: the address cannot be one;
 * - full / busy: the list is at its cap / the page took many sign-ups this hour;
 * - limited: too many tries from here, try later;
 * - unavailable: the page takes no sign-ups (switched off, gone, no complete legal notice);
 * - failed: something broke on our side.
 */
export const SIGN_UP_STATES = ["sent", "sample", "invalid", "full", "busy", "limited", "unavailable", "failed"] as const;
export type SignUpState = (typeof SIGN_UP_STATES)[number];

export const isSignUpState = (value: unknown): value is SignUpState => typeof value === "string" && (SIGN_UP_STATES as readonly string[]).includes(value);

/** A page's address as the form posts it (a username's shape, ADR 0011): lower case, digits and dashes. */
export const isPageHandle = (value: string): boolean => /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(value);

/** A block id the table accepts (`source_block`). */
export const isBlockId = (value: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(value);

/**
 * Where "Back to the page" leads from a result page: the creator page ("/mila") or an example ("/de/p/nizar"), always
 * a path on this site. Anything else (another host, a scheme, a dot segment) is no way back.
 */
export function backPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^\/(?:(?:de|en|ar)\/p\/)?[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(value) ? value : null;
}
