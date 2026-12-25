import { isDocumentSegment, isMediaKitSegment, isProjectSlug, isUsernameFormat, MEDIA_KIT_ALIASES, MEDIA_KIT_SEGMENT, RESERVED_USERNAMES } from "@linkyo/blocks/rules";

import { routing, type Locale } from "@/i18n/routing";
import { isBookingSegment, type BookingSegment } from "@/lib/creator-path";

import { HOSTNAME_PATTERN, isUnder } from "./hostname";
import { domainsSwitchedOn } from "./switch";

/**
 * Custom domains (ADR 0125): which host a request is for, and what a creator's own host answers. Pure; proxy.ts reads
 * the request and acts on the answers.
 *
 * Only while the feature is switched on does a host matter at all (`hostRouting`): creators' own domains with
 * VERCEL_API_TOKEN and VERCEL_PROJECT_ID (the switch the server reads, `domainsSwitchedOn`), Linkyo subdomains with
 * LINKYO_SUBDOMAINS=on, both with real accounts. Switched off, the proxy answers every host as it did before custom
 * domains: the migration alone changes nothing.
 *
 * Switched on, a request reaches this deployment under one of
 * - its own hosts (the site's and its www/apex sibling, the creator domain's likewise, Vercel's deployment hosts and
 *   every `*.vercel.app`, LINKYO_APP_HOSTS, localhost, 127.0.0.1, ::1 and every bare IP address): everything as before;
 * - `<username>.<creator domain>` with LINKYO_SUBDOMAINS=on: that creator's page, without a database read;
 * - any other host, with the Vercel switch on: a creator's own domain if domain_page() knows it, else a 404.
 *
 * On a creator's host only their page answers: `/` (the page), `/<project>`, `/cv`, `/letter`, `/application`,
 * `/media-kit` and `/termin` (their booking flow, ADR 0110). The page's HTML is the same as on linkyo.app (one cached
 * copy), so its links say `/<username>/…`: here they lead on with a permanent redirect to the short form. The fan
 * list's result page (`/<locale>/fans/sent`, where a sign-up without JavaScript lands) and the page where a booking is
 * managed (`/<locale>/termin`) lead on to the site. Nothing else the proxy sees answers: no dashboard, no sign-in, no
 * marketing page, so a creator's domain never shows Linkyo's sign-in (phishing). The API is outside the proxy's matcher
 * and answers there as on linkyo.app (the fan list's form posts to it from the page): its routes act on a bearer token
 * or a secret, Linkyo's session cookies belong to Linkyo's own host, and a sign-in e-mail asked for on a creator's host
 * links to the site, never back to that host (`linkOrigin`; ADR 0125, decision 5a).
 */

type Env = Readonly<Record<string, string | undefined>>;

export interface HostConfig {
  /** The hosts that are this deployment's own (lowercase, without port). */
  own: ReadonlySet<string>;
  /** The creator domain's host without port ("linkyo.app"). */
  creatorHost: string;
  /** LINKYO_SUBDOMAINS=on: `<username>.<creatorHost>` serves that page. */
  subdomains: boolean;
  /** The Vercel switch is on (VERCEL_API_TOKEN and VERCEL_PROJECT_ID, `domainsSwitchedOn`): other hosts are creators' domains. */
  domains: boolean;
}

/** The host of an address or host name, lowercase, without scheme, port, path or trailing dot; "" when there is none. */
function hostPart(value: string | undefined): string {
  const raw = value?.trim() ?? "";
  if (raw === "") return "";
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}

/** This machine, whatever else is configured. */
const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

/** A host and its sibling: `www.` added to an apex, taken off a `www.` host. */
const withSibling = (host: string): string[] => (host.startsWith("www.") ? [host, host.slice(4)] : [host, `www.${host}`]);

/**
 * The deployment's own hosts and switches, from the variables that name them: NEXT_PUBLIC_SITE_URL, Vercel's own
 * (VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL, VERCEL_BRANCH_URL), NEXT_PUBLIC_CREATOR_DOMAIN ("linkyo.app" when unset)
 * and LINKYO_APP_HOSTS (a comma-separated list, for every further domain the Vercel project serves, such as an old
 * name that redirects), each with its www/apex sibling, and this machine. `accounts`: real accounts are on (a demo
 * build never routes by host).
 */
export function hostConfig(env: Env, accounts: boolean): HostConfig {
  const creatorHost = hostPart(env.NEXT_PUBLIC_CREATOR_DOMAIN) || "linkyo.app";
  const named = [
    hostPart(env.NEXT_PUBLIC_SITE_URL),
    hostPart(env.VERCEL_PROJECT_PRODUCTION_URL),
    hostPart(env.VERCEL_URL),
    hostPart(env.VERCEL_BRANCH_URL),
    creatorHost,
    ...(env.LINKYO_APP_HOSTS ?? "").split(",").map(hostPart),
  ].filter((host) => host !== "");
  const own = new Set([...named.flatMap(withSibling), ...LOCAL_HOSTS]);
  return { own, creatorHost, subdomains: accounts && env.LINKYO_SUBDOMAINS?.trim() === "on", domains: domainsSwitchedOn(env, accounts) };
}

/** Whether the proxy looks at the host at all: only while custom domains or subdomains are switched on. */
export const hostRouting = (config: HostConfig): boolean => config.domains || config.subdomains;

/**
 * The host a request names, as it is compared: lowercase, without port and trailing dot. An IPv6 address keeps its
 * brackets. "" when the request names none.
 */
export function requestHost(header: string | null | undefined): string {
  const value = (header ?? "").trim().toLowerCase();
  if (value.startsWith("[")) return value.slice(0, value.indexOf("]") + 1);
  // An IPv6 address without brackets (not a valid Host header, but some clients send one): as the bracketed form.
  if ((value.match(/:/g)?.length ?? 0) > 1) return `[${value}]`;
  return value.replace(/:\d*$/, "").replace(/\.$/, "");
}

export type HostKind = { kind: "own" } | { kind: "subdomain"; username: string } | { kind: "custom"; host: string } | { kind: "unknown" };

/** A name that could be someone's page: a valid address that is not a product route. */
const isCreatorName = (name: string): boolean => isUsernameFormat(name) && !RESERVED_USERNAMES.has(name);

/**
 * What a request's host is, while host routing is on (`hostRouting`). Own hosts first (no host at all, as some health
 * checks send, counts as own: everything stays as it was). A creator subdomain only with LINKYO_SUBDOMAINS=on (also
 * under `localhost`, which browsers resolve for every name: `mila.localhost:3100` locally); any other name under the
 * creator domain is unknown (it cannot be a creator's own domain: the database refuses Linkyo's names). Any other host
 * is a creator's own domain only with the Vercel switch on (a host that breaks the hostname rules is unknown without a
 * database read); with it off, such a host stays as it was.
 */
export function classifyHost(host: string, config: HostConfig): HostKind {
  if (host === "" || host.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || config.own.has(host)) return { kind: "own" };
  if (host !== config.creatorHost && isUnder(host, config.creatorHost)) {
    const label = host.slice(0, -(config.creatorHost.length + 1));
    if (config.subdomains && !label.includes(".") && isCreatorName(label)) return { kind: "subdomain", username: label };
    // Any other name under localhost stays the developer's own (a phone on the LAN, a second dev server).
    return config.creatorHost === "localhost" ? { kind: "own" } : { kind: "unknown" };
  }
  if (isUnder(host, "localhost") || host.endsWith(".vercel.app") || !config.domains) return { kind: "own" };
  return HOSTNAME_PATTERN.test(host) && host.length <= 253 ? { kind: "custom", host } : { kind: "unknown" };
}

export type DomainRoute =
  /** `language`: the address names one of the page's languages (ADR 0124); without it the visitor's picks. */
  | { kind: "rewrite"; path: string; language?: Locale }
  /** `lang`: the booking flow's language, which goes into the query (ADR 0110 §2). */
  | { kind: "redirect"; path: string; lang?: Locale }
  /** The booking flow (ADR 0110 §1): `path` as on linkyo.app ("/mila/termin"), its language in the query. */
  | { kind: "booking"; path: string; segment: BookingSegment }
  | { kind: "site"; path: string }
  | { kind: "notFound" };

/** Where a fan's sign-up without JavaScript lands (ADR 0122: the form's 303 is relative): a page of the site. */
const FAN_RESULT = /^\/(?:de|en|ar)\/fans\/sent\/?$/;
/** Where a visitor manages a booking (ADR 0110 §9; its token is in the fragment, which a redirect keeps): a page of the site. */
const BOOKING_MANAGE = /^\/(?:de|en|ar)\/termin\/?$/;

/** The site's languages, which a page can be shown in (ADR 0124): "/en" leads the rest of a path on a host. */
const LANGUAGES: readonly string[] = routing.locales;
const isLanguage = (segment: string): segment is Locale => LANGUAGES.includes(segment);

/** What may follow the page on its host: a project's address, one of its PDFs (cv, letter, application) or its media kit. */
const isPagePart = (segment: string): boolean => isProjectSlug(segment) || isDocumentSegment(segment) || isMediaKitSegment(segment);

/** "/hafenlicht" of a page: its one address on the creator's host, lowercase, the media kit's words led to "/media-kit". */
function partRoute(segment: string, username: string): DomainRoute {
  const lower = segment.toLowerCase();
  if (isBookingSegment(lower)) return lower === segment ? { kind: "booking", path: `/${username}/${lower}`, segment: lower } : { kind: "redirect", path: `/${lower}` };
  if (MEDIA_KIT_ALIASES.has(lower)) return { kind: "redirect", path: `/${MEDIA_KIT_SEGMENT}` };
  if (!isPagePart(lower)) return { kind: "notFound" };
  return lower === segment ? { kind: "rewrite", path: `/u/${username}/${lower}` } : { kind: "redirect", path: `/${lower}` };
}

/** The page and its parts without a language: `segments` of the path, at most two. */
function plainRoute(segments: readonly string[], username: string): DomainRoute {
  if (segments.length === 0) return { kind: "rewrite", path: `/u/${username}` };
  const [first = "", second] = segments;
  if (segments.length > 2) return { kind: "notFound" };
  const own = first.toLowerCase() === username;
  if (second !== undefined) {
    if (!own) return { kind: "notFound" };
    const part = partRoute(second, username);
    return part.kind === "rewrite" || part.kind === "booking" ? { kind: "redirect", path: `/${second.toLowerCase()}` } : part;
  }
  if (own) return { kind: "redirect", path: "/" };
  return partRoute(first, username);
}

/**
 * The same route under a language's address (ADR 0124): "/en" before it. The PDFs are one document in the page's main
 * language with no language address, as on linkyo.app (`creatorTarget`): under a language they are not found.
 */
function inLanguage(route: DomainRoute, language: Locale): DomainRoute {
  if (route.kind !== "rewrite" && route.kind !== "redirect") return route;
  const part = route.path.split("/").at(-1) ?? "";
  // The flow's language is in its query, never before it: "/en/mila/termin" leads to "/termin?lang=en" (ADR 0110 §2).
  if (isBookingSegment(part)) return { kind: "redirect", path: `/${part}`, lang: language };
  if (isDocumentSegment(part)) return { kind: "notFound" };
  if (route.kind === "rewrite") return { ...route, language };
  return { kind: "redirect", path: route.path === "/" ? `/${language}` : `/${language}${route.path}` };
}

/**
 * What a path on `username`'s own host answers:
 * - `/` → the page (`/u/<username>`), `/<part>` → `/u/<username>/<part>` (rewrites: the address bar keeps the short
 *   form), in the visitor's language among the page's (the proxy adds their ranking, as on linkyo.app);
 * - `/<locale>` and `/<locale>/<part>` → the same in that language (ADR 0124: `language`, the proxy's `/u/<username>~<locale>…`;
 *   a language the page does not offer leads, from the route, to the plain address); the PDFs have no language address;
 * - `/<username>` → `/`, `/<username>/<part>` → `/<part>` (redirects: the page's own links, as on linkyo.app), capital
 *   letters and the media kit's other words as on linkyo.app; under a language likewise (`/en/<username>/<part>` →
 *   `/en/<part>`: the footer's language links);
 * - `/termin` → the booking flow (`booking`, ADR 0110 §1; `?lang=` names its language), `/<username>/termin` → `/termin`
 *   (the page's own booking links, and the flow's), `/<locale>/<username>/termin` → `/termin?lang=<locale>`;
 * - `/<locale>/fans/sent` and `/<locale>/termin` → the same address on the site (`site`: a fan's sign-up without
 *   JavaScript lands there; a visitor manages a booking there, with the token in the fragment);
 * - everything else is not found. A project whose address is the username itself cannot be reached on the host
 *   (`/<username>` is the page there); it still is on linkyo.app. No project is at a language's address: `de`, `en`
 *   and `ar` are reserved project addresses (RESERVED_PROJECT_SLUGS), and here the language comes first anyway.
 */
export function domainRoute(pathname: string, username: string): DomainRoute {
  if (FAN_RESULT.test(pathname) || BOOKING_MANAGE.test(pathname)) return { kind: "site", path: pathname };
  const segments = pathname.split("/").filter((segment) => segment !== "");
  const [first = ""] = segments;
  return isLanguage(first) ? inLanguage(plainRoute(segments.slice(1), username), first) : plainRoute(segments, username);
}

/**
 * A rewrite's address on linkyo.app, for forwarding (`forwardUrl`): its internal path with its language in front
 * ("/en/mila/hafenlicht"), or the internal path as it is.
 */
export const linkyoPath = (route: { path: string; language?: Locale }): string =>
  route.language ? `/${route.language}${route.path.replace(/^\/u(?=\/)/, "")}` : route.path;

/**
 * Where a request on a domain whose owner no longer has Pro goes (ADR 0125: forwarded, 307): the same part of the
 * page on its Linkyo address. `path` is a rewrite's internal path (`/u/mila/hafenlicht`), `origin` the creator
 * domain's ("https://linkyo.app"). A `site` route's path passes unchanged.
 */
export const forwardUrl = (origin: string, path: string, search: string): string => `${origin}${path.replace(/^\/u(?=\/)/, "")}${search}`;

/**
 * The origin a link in a sign-in e-mail names (ADR 0125, decision 5a): the request's own while it came to one of
 * Linkyo's own hosts (a preview or a local server keeps its links), the site's for any other host (a creator's domain or
 * subdomain: the API answers there too, and a link to it would carry a sign-in token to a host its creator controls).
 * Switched off, every host is answered as before: the request's own.
 */
export function linkOrigin(requestUrl: string, config: HostConfig, siteOrigin: string): string {
  const url = new URL(requestUrl);
  if (!hostRouting(config)) return url.origin;
  return classifyHost(requestHost(url.host), config).kind === "own" ? url.origin : siteOrigin;
}
