/*
 * Reading a page's name out of what somebody typed. A file of its own, without zod: the public report form, its server and
 * the team console's booking lookup read an address the same way.
 */

/** A page address in the database's shape: lower-case letters, digits and dashes. */
const PAGE = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** An address typed without https:// ("linkyo.app/mila"). */
export const BARE_ADDRESS = /^[^\s/]+\.[^\s/]+\//;

/** Paths of the website that are no creator page (a report form never names them as the page). */
const NOT_A_PAGE = new Set(["de", "en", "ar", "u", "p"]);

/**
 * The page a visitor means, from what they typed or the footer's link carried: a name ("mila",
 * "@mila"), an address ("linkyo.app/mila", "https://linkyo.app/mila/hafenlicht") or the internal path
 * ("/u/mila"). Answers the page's name in lower case, or null when none can be read.
 */
export function pageFromInput(input: string): string | null {
  const text = input.trim().replace(/^@/, "");
  if (text === "") return null;
  let path = text;
  if (/^https?:\/\//i.test(text) || BARE_ADDRESS.test(text)) {
    try {
      path = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).pathname;
    } catch {
      return null;
    }
  }
  const parts = path.split("/").filter(Boolean);
  // "/u/mila/…" (internal) and "/de/p/…" (examples are not creator pages: no page).
  while (parts.length > 0 && NOT_A_PAGE.has((parts[0] ?? "").toLowerCase())) {
    if ((parts[0] ?? "").toLowerCase() === "p") return null;
    parts.shift();
  }
  let name = (parts[0] ?? "").toLowerCase();
  try {
    name = decodeURIComponent(name);
  } catch {
    return null;
  }
  return PAGE.test(name) ? name : null;
}
