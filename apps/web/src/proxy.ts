import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";

import { PREVIEW_ALIASES } from "./features/previews/aliases";
import { SITE_PATHNAMES } from "./i18n/pathnames";
import { routing } from "./i18n/routing";
import { creatorRedirect, creatorRewrite, isPreparedDocument } from "./lib/creator-path";
import { plainPath } from "./lib/plain-path";
import { supabaseEnabled } from "./lib/supabase/config";

// The website's addresses in each language (i18n/pathnames.ts): "/en/features" shows the page in app/[locale]/funktionen.
const intl = createMiddleware({ ...routing, pathnames: SITE_PATHNAMES });

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // One page, one spelling ("/de/%6Cogin" is "/de/login"): the header rules of next.config.ts compare the address as it
  // came. First, and for every address, so no way below answers another spelling with a page.
  const plain = plainPath(pathname);
  if (plain) {
    const url = request.nextUrl.clone();
    url.pathname = plain;
    return NextResponse.redirect(url, 308);
  }
  // A file: it is here only because its address holds an encoding (`matcher` below), which is fine as it is.
  if (pathname.includes(".")) return NextResponse.next();
  // Creator pages and the booking flow (ADR 0110 §2): each their own root layout in the page's (or the chosen)
  // language. next-intl stays out of the way (no language prefix, no cookie), so a visitor's browser gets nothing but
  // the page.
  if (pathname.startsWith("/u/") || pathname.startsWith("/b/")) return NextResponse.next();
  if (supabaseEnabled) {
    // "/Mila" → "/mila", then "/mila" is served by /u/mila while the address bar keeps "/mila".
    const lower = creatorRedirect(pathname);
    if (lower) {
      const url = request.nextUrl.clone();
      url.pathname = lower;
      return NextResponse.redirect(url, 308);
    }
    // The booking flow keeps the query (creatorRewrite writes it into the new address); creator pages need none.
    const creator = creatorRewrite(pathname, supabaseEnabled, request.nextUrl.search);
    if (creator) return NextResponse.rewrite(new URL(creator, request.url));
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
// a bare prefix it also skipped creator addresses that merely begin with it (linkyo.app/apiary). The second line takes the
// addresses with a dot and an encoding as well: a page's address may hold a dot, and its spelling is asked like any other.
export const config = {
  matcher: ["/((?!api(?:/|$)|_next(?:/|$)|_vercel(?:/|$)|.*\\..*).*)", "/((?!api(?:/|$)|_next(?:/|$)|_vercel(?:/|$)).*%.*)"],
};
