/*
 * A calendar's secret iCal address as the owner types it (ADR 0110 §13), read as `booking_calendar_add` reads it in the
 * database: the add sheet refuses a wrong one before it leaves the browser, and the demo keeps to the same rules. Pure;
 * nothing here stores or sends an address.
 */

/** The longest address the database takes. */
const MAX_ADDRESS = 2048;
/** The longest label. */
export const MAX_LABEL = 40;

const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const BLANK = /[\s\p{Cc}]/u;

/**
 * The address with https (webcal:// and webcals:// are the same address) and a lower-case host, or null: another
 * scheme, blanks inside, user info, a port, an IP address, a host without a dot, or more than 2048 characters.
 */
export function readCalendarAddress(typed: string): { address: string; host: string } | null {
  const scheme = /^(?:webcals?|https):\/\//i.exec(typed.trim());
  if (!scheme) return null;
  const rest = typed.trim().slice(scheme[0].length);
  if (BLANK.test(rest)) return null;
  const parts = /^([^/?#@:]+)(\/.*)?$/.exec(rest);
  if (!parts) return null;
  const host = (parts[1] ?? "").toLowerCase();
  if (/^[0-9.]+$/.test(host) || host.length > 253 || !HOST.test(host)) return null;
  const address = `https://${host}${parts[2] ?? ""}`;
  return address.length > MAX_ADDRESS ? null : { address, host };
}

const under = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** The name of a calendar the owner gave none: the service its host belongs to, else the host. */
export function calendarLabel(host: string): string {
  if (under(host, "google.com")) return "Google";
  if (["outlook.office365.com", "outlook.live.com", "outlook.office.com"].includes(host)) return "Outlook";
  if (under(host, "icloud.com")) return "iCloud";
  return host.slice(0, MAX_LABEL);
}

/** Whether what is typed so far leads to iCloud, whose shared calendars are public to whoever has the link. */
export function isIcloudAddress(typed: string): boolean {
  const host = /^(?:[a-z]+:\/\/)?([^/?#\s@:]+)/i.exec(typed.trim())?.[1];
  return host !== undefined && under(host.toLowerCase(), "icloud.com");
}

/**
 * A sentence that names "https://" or "webcal://" as it can be read: in Arabic the slashes would move to the scheme's
 * other side, so each scheme is an island of its own (LRI … PDI). For texts that go where no `<bdi>` can (an error).
 */
export function withSchemes(lang: string, text: string): string {
  return lang === "ar" ? text.replace(/(?:https|webcal):\/\//g, "\u2066$&\u2069") : text;
}
