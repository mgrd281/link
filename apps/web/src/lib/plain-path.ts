import { routing } from "../i18n/routing";

/** What the proxy leaves alone: the API, Next's own paths and Vercel's (`matcher` in src/proxy.ts). */
const NOT_OURS = /^\/(?:api|_next|_vercel)(?:\/|$)/;
const WITH_LANGUAGE = new RegExp(`^/(?:${routing.locales.join("|")})/`, "i");

/**
 * The plain spelling of an address's path, or null when it has it already: `/de/%6Cogin` is `/de/login`.
 *
 * A server reads letters, digits and `-._~` the same whether they are written as themselves or as `%xx`, and drops white
 * space on the way; the header rules of next.config.ts (among them the policies of ./csp-areas) compare the address as it
 * came. So one page may have one spelling only, and src/proxy.ts answers any other with a redirect to this one.
 *
 * - Those characters are decoded; encoded white space and control characters (`%00` to `%20`, `%7F`) are dropped. Every
 *   other encoding stays exactly as it is: Arabic, `%2F`, `%25`.
 * - An address without a `%` is never touched, and neither is the API, a file or an address that is not well formed. What
 *   has a dot is a file, but for a page with a language (`/de/admin/customers/x.y`): there the characters are decoded and
 *   nothing is dropped, since the one that drops white space, next-intl, never sees an address with a dot.
 * - The answer has nothing left to decode or drop, so it is never redirected again: plain-path.test.ts asks that of every
 *   address of the app and of random ones. It is always a path of this site, never "//host".
 */
export function plainPath(pathname: string): string | null {
  if (!pathname.includes("%") || /%(?![0-9a-f]{2})/i.test(pathname)) return null;
  const dotted = pathname.includes(".");
  const decoded = pathname.replace(/%([0-7][0-9a-f])/gi, (written, hex: string) => {
    const code = Number.parseInt(hex, 16);
    if (code <= 0x20 || code === 0x7f) return dotted ? written : "";
    const character = String.fromCharCode(code);
    return /[\w.~-]/.test(character) ? character : written;
  });
  if (decoded === pathname || (dotted && !WITH_LANGUAGE.test(decoded))) return null;
  // What was dropped may leave "//", "/./" or a slash at the end behind: written as the browser and Next would.
  const { pathname: resolved } = new URL(decoded.replace(/[\\/]+/g, "/"), "https://own.invalid");
  const plain = resolved.length > 1 ? resolved.replace(/\/$/, "") : resolved;
  return NOT_OURS.test(plain) ? null : plain;
}
