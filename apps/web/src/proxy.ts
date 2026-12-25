import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";

import { createDomainLookup, type DomainAnswer } from "./features/custom-domains/lookup";
import { classifyHost, domainRoute, forwardUrl, hostConfig, hostRouting, linkyoPath, requestHost } from "./features/custom-domains/routing";
import { PREVIEW_ALIASES } from "./features/previews/aliases";
import { SITE_PATHNAMES } from "./i18n/pathnames";
import { routing } from "./i18n/routing";
import { CREATOR_VARY, creatorTarget, localizedCreatorPath } from "./lib/creator-language";
import { bookingRewrite, creatorRedirect, creatorRewrite, isBookingPath, isPreparedDocument } from "./lib/creator-path";
import { creatorOrigin } from "./lib/page-url";
import { plainPath } from "./lib/plain-path";
import { siteUrl } from "./lib/site-url";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, supabaseEnabled } from "./lib/supabase/config";

// The website's addresses in each language (i18n/pathnames.ts): "/en/features" shows the page in app/[locale]/funktionen.
const intl = createMiddleware({ ...routing, pathnames: SITE_PATHNAMES });

/*
 * Custom domains (ADR 0125, features/custom-domains/routing.ts): only while the feature is switched on (the Vercel
 * token and project for creators' own domains, LINKYO_SUBDOMAINS=on for subdomains, both with real accounts) does the
 * host matter: a host that is not this deployment's own is then a creator's domain (domain_page() says whose) or a
 * Linkyo subdomain, and only that creator's page answers there. Switched off (and in every demo build) the proxy
 * reads no host and answers every one as before. Each variable is read by its full name so Next inlines the public
 * ones at build; the server-only ones are read when the server starts.
 */
const HOSTS = hostConfig(
  {
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_CREATOR_DOMAIN: process.env.NEXT_PUBLIC_CREATOR_DOMAIN,
    VERCEL: process.env.VERCEL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
    VERCEL_URL: process.env.VERCEL_URL,
    VERCEL_BRANCH_URL: process.env.VERCEL_BRANCH_URL,
    VERCEL_API_TOKEN: process.env.VERCEL_API_TOKEN,
    VERCEL_PROJECT_ID: process.env.VERCEL_PROJECT_ID,
    VERCEL_API_BASE: process.env.VERCEL_API_BASE,
    LINKYO_APP_HOSTS: process.env.LINKYO_APP_HOSTS,
    LINKYO_SUBDOMAINS: process.env.LINKYO_SUBDOMAINS,
  },
  supabaseEnabled,
);
const ROUTE_BY_HOST = hostRouting(HOSTS);
const lookupDomain = HOSTS.domains ? createDomainLookup({ url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY }) : null;

/** A creator's host that answers nothing here: a bare 404 that names no page, no Linkyo route and no reason. */
const notFound = () => new NextResponse("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/** The page of `username` on their own host: served, or forwarded to its Linkyo address while they have no Pro (307). */
function onCreatorHost(request: NextRequest, username: string, action: "serve" | "forward"): NextResponse {
  const route = domainRoute(request.nextUrl.pathname, username);
  if (route.kind === "notFound") return notFound();
  if (route.kind === "site") return NextResponse.redirect(forwardUrl(siteUrl().origin, route.path, request.nextUrl.search), 307);
  const url = request.nextUrl.clone();
  if (route.kind === "redirect") {
    url.pathname = route.path;
    if (route.lang) url.searchParams.set("lang", route.lang);
    return NextResponse.redirect(url, 308);
  }
  if (action === "forward") return NextResponse.redirect(forwardUrl(creatorOrigin(), linkyoPath(route), request.nextUrl.search), 307);
  // The booking flow (ADR 0110 §1), "/termin" here: its own root, whose key holds the language `?lang=` names.
  if (route.kind === "booking") return NextResponse.rewrite(new URL(bookingRewrite(username, route.segment, request.nextUrl.search), request.url));
  // In the language the address names, else the visitor's, with the same internal keys and Vary as on linkyo.app (ADR 0124).
  const target = creatorTarget(route.path, route.language ?? null, request.headers.get("accept-language"));
  if (!target) return notFound();
  url.pathname = target.path;
  const response = NextResponse.rewrite(url);
  if (target.vary) response.headers.set("Vary", CREATOR_VARY);
  return response;
}

/** A host domain_page() is asked about; before the migration (`missing`) everything stays as it was. */
async function onCustomHost(request: NextRequest, host: string, lookup: (host: string) => Promise<DomainAnswer>): Promise<NextResponse> {
  let answer: DomainAnswer;
  try {
    answer = await lookup(host);
  } catch {
    return new NextResponse("Service unavailable", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "30" } });
  }
  if (answer.kind === "missing") return ownHost(request);
  if (answer.kind === "none") return notFound();
  return onCreatorHost(request, answer.username, answer.action);
}

export default function proxy(request: NextRequest): NextResponse | Promise<NextResponse> {
  // One page, one spelling ("/de/%6Cogin" is "/de/login"): the header rules of next.config.ts compare the address as it
  // came. First, and for every address on every host, so no way below answers another spelling with a page.
  const plain = plainPath(request.nextUrl.pathname);
  if (plain) {
    const url = request.nextUrl.clone();
    url.pathname = plain;
    return NextResponse.redirect(url, 308);
  }
  // A file: it is here only because its address holds an encoding (`matcher` below), which is fine as it is.
  if (request.nextUrl.pathname.includes(".")) return NextResponse.next();
  if (ROUTE_BY_HOST) {
    const host = classifyHost(requestHost(request.headers.get("host") ?? request.nextUrl.host), HOSTS);
    if (host.kind === "unknown") return notFound();
    if (host.kind === "subdomain") return onCreatorHost(request, host.username, "serve");
    if (host.kind === "custom" && lookupDomain) return onCustomHost(request, host.host, lookupDomain);
  }
  return ownHost(request);
}

/** Linkyo's own hosts, and every host while custom domains are off: everything as before custom domains. */
function ownHost(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  // Creator pages and the booking flow (ADR 0110 §2): each their own root layout in the page's (or the chosen)
  // language. next-intl stays out of the way (no language prefix, no cookie), so a visitor's browser gets nothing but
  // the page.
  if (pathname.startsWith("/u/") || pathname.startsWith("/b/")) return NextResponse.next();
  if (supabaseEnabled) {
    // A page in one of its languages, "/en/mila", is "/mila" read with that language (ADR 0124).
    const localized = localizedCreatorPath(pathname);
    const path = localized?.path ?? pathname;
    // "/Mila" → "/mila", then "/mila" is served by /u/mila while the address bar keeps "/mila".
    const lower = creatorRedirect(path);
    if (lower) {
      const url = request.nextUrl.clone();
      url.pathname = localized ? `/${localized.language}${lower}` : lower;
      return NextResponse.redirect(url, 308);
    }
    // The booking flow keeps the query (creatorRewrite writes it into the new address); creator pages need none.
    const creator = creatorRewrite(path, supabaseEnabled, request.nextUrl.search);
    if (creator && isBookingPath(creator)) {
      if (!localized) return NextResponse.rewrite(new URL(creator, request.url));
      // A language of the flow is in its query, never before the name (ADR 0110 §2): "/en/mila/termin" leads to
      // "/mila/termin?lang=en", its one address.
      const url = request.nextUrl.clone();
      url.pathname = path;
      url.searchParams.set("lang", localized.language);
      return NextResponse.redirect(url, 308);
    }
    const target = creator ? creatorTarget(creator, localized?.language ?? null, request.headers.get("accept-language")) : null;
    if (target) {
      const response = NextResponse.rewrite(new URL(target.path, request.url));
      if (target.vary) response.headers.set("Vary", CREATOR_VARY);
      return response;
    }
  }
  // Earlier preview links: a permanent redirect to the short one, before the (static) route is reached.
  const match = /^\/(de|en|ar)\/p\/([a-z0-9-]+)\/?$/.exec(pathname);
  const alias = match ? PREVIEW_ALIASES[match[2] ?? ""] : undefined;
  if (match && alias) {
    const url = request.nextUrl.clone();
    url.pathname = `/${match[1] ?? routing.defaultLocale}/p/${alias}`;
    return NextResponse.redirect(url, 308);
  }
  const response = intl(request);
  // next-intl names every localized address in all three languages (a Link header of hreflang
  // alternates). A prepared page's PDF is an attachment in one language, so its answer names none.
  const alternates = response.headers.get("link");
  if (isPreparedDocument(pathname)) response.headers.delete("link");
  else if (alternates) response.headers.set("link", germanDefault(alternates));
  return response;
}

/**
 * "x-default" in that header: next-intl gives the address without a language ("/hilfe", a redirect by the browser's
 * language), the page itself and the sitemap give the German one (`localeAlternates`, lib/seo.ts). Search engines get one
 * answer, the page's.
 */
function germanDefault(alternates: string): string {
  const at = (code: string) => new RegExp(`<[^>]*>(?=; rel="alternate"; hreflang="${code}")`);
  const own = at(routing.defaultLocale).exec(alternates)?.[0];
  return own ? alternates.replace(at("x-default"), () => own) : alternates;
}

// Everything but the API, Next's own paths and files. Each skipped name ends at a path boundary: as
// a bare prefix it also skipped creator addresses that merely begin with it (linkyo.app/apiary). The API stays outside
// on a creator's own domain too: it answers there as on linkyo.app (ADR 0125, decision 5a). The second line takes the
// addresses with a dot and an encoding as well: a page's address may hold a dot, and its spelling is asked like any other.
export const config = {
  matcher: ["/((?!api(?:/|$)|_next(?:/|$)|_vercel(?:/|$)|.*\\..*).*)", "/((?!api(?:/|$)|_next(?:/|$)|_vercel(?:/|$)).*%.*)"],
};
