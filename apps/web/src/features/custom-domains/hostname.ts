/**
 * Custom domains (ADR 0125): what a creator may type as their domain, and the one form it is stored in. Pure, so the
 * pane checks a typed domain as the creator types it, and the server checks it again before it reaches the database
 * (whose `domain_hostname_ok` holds the same rules: hostname-sql.test.ts keeps the two lists the same).
 *
 * The stored form: lowercase ASCII (an internationalised name in its punycode form, "bücher.de" → "xn--bcher-kva.de"),
 * no scheme, no trailing dot, no port, no path, at least two labels, a top-level label that starts with a letter.
 */

/** The hostname rules as one pattern (domain_hostname_ok's). */
export const HOSTNAME_PATTERN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** The longest hostname DNS allows. */
export const MAX_HOSTNAME = 253;

/**
 * Hosts nobody may connect, nor any name below them: Linkyo's own, and the platforms Linkyo runs on (a Vercel or
 * Supabase host belongs to someone else's project). Mirrors the migration's list.
 */
export const BLOCKED_SUFFIXES: readonly string[] = ["linkyo.app", "vercel.app", "vercel.com", "vercel.sh", "vercel-dns.com", "now.sh", "supabase.co", "supabase.com", "supabase.in"];

/**
 * Top-level names that never reach the public DNS (special-use and private names): a domain there can never be
 * verified. Mirrors the migration's list. `.test` and `.example` stay allowed: they cannot be verified in production
 * either, and the end-to-end suite uses them with its stand-in DNS.
 */
export const RESERVED_TLDS: readonly string[] = ["localhost", "local", "localdomain", "internal", "intranet", "invalid", "onion", "arpa", "home", "lan", "corp"];

/** Why a typed domain cannot be connected; the pane says each in plain words (`app.domain.problems.*`). */
export type HostnameProblem = "empty" | "format" | "ip" | "port" | "path" | "linkyo" | "reserved" | "long";

export type HostnameCheck = { ok: true; host: string } | { ok: false; problem: HostnameProblem };

/** Whether `host` is `suffix` or a name below it. */
export const isUnder = (host: string, suffix: string): boolean => host === suffix || host.endsWith(`.${suffix}`);

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * The stored form of what a creator typed, or why it cannot be connected. Takes what people paste: any case, a
 * leading `https://`, a trailing slash or dot, an internationalised name. `own` lists the hosts of this deployment
 * (the site's, the creator domain's, LINKYO_APP_HOSTS), refused like Linkyo's own; the server passes them, the pane
 * knows none and the server answers the same problem.
 */
export function normalizeHostname(input: string, own: readonly string[] = []): HostnameCheck {
  let value = input.trim();
  if (value === "") return { ok: false, problem: "empty" };
  value = value.replace(/^https?:\/\//i, "");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return { ok: false, problem: "format" };
  value = value.replace(/\/$/, "");
  if (/[/?#\\]/.test(value)) return { ok: false, problem: "path" };
  if (value.includes("@")) return { ok: false, problem: "format" };
  if (value.startsWith("[") || (value.match(/:/g)?.length ?? 0) > 1) return { ok: false, problem: "ip" };
  if (value.includes(":")) return { ok: false, problem: "port" };
  value = value.replace(/\.$/, "");
  let host: string;
  try {
    // The URL parser lowercases, turns an internationalised name into punycode and full-width dots into dots, and
    // reads every IPv4 spelling ("0x7f.1") as the address it is.
    host = new URL(`http://${value}`).hostname.replace(/\.$/, "");
  } catch {
    return { ok: false, problem: "format" };
  }
  if (IPV4.test(host)) return { ok: false, problem: "ip" };
  if (host.length > MAX_HOSTNAME) return { ok: false, problem: "long" };
  if (!HOSTNAME_PATTERN.test(host) || host.length < 4) return { ok: false, problem: "format" };
  if (BLOCKED_SUFFIXES.some((suffix) => isUnder(host, suffix))) return { ok: false, problem: "linkyo" };
  if (own.some((name) => name !== "" && isUnder(host, name.toLowerCase()))) return { ok: false, problem: "linkyo" };
  if (RESERVED_TLDS.some((tld) => host.endsWith(`.${tld}`))) return { ok: false, problem: "reserved" };
  return { ok: true, host };
}

/**
 * Second-level names under which a registrable domain has three labels ("mila.co.uk"). Only for the record the pane
 * suggests first (an A record for a domain's root, a CNAME below it): the check takes either form for any host, so a
 * name this list misses only shows the other record first.
 */
const SECOND_LEVEL = new Set(["co.uk", "org.uk", "me.uk", "ac.uk", "co.at", "or.at", "com.au", "net.au", "org.au", "co.nz", "com.br", "co.jp", "co.za", "com.tr", "com.mx", "com.ar", "co.il", "com.sa", "com.eg", "co.in", "com.cn", "com.tw", "co.kr"]);

/** Whether `host` is a domain's root ("mila-musik.de", "mila.co.uk"): its DNS cannot hold a CNAME, it takes an A record. */
export function isApex(host: string): boolean {
  const labels = host.split(".");
  if (labels.length <= 2) return true;
  return labels.length === 3 && SECOND_LEVEL.has(labels.slice(1).join("."));
}

/** The TXT record that proves the creator controls the domain's DNS: `_linkyo.<host>`. */
export const txtName = (host: string): string => `_linkyo.${host}`;
