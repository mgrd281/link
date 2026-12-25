import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { PROXIED_IMAGE_FOLDERS, PROXIED_IMAGE_HOSTS, STORAGE_MEDIA_PATH } from "./src/features/directions/shared/remote-images";
import { assertBookingsReady } from "./src/features/bookings/build-guard";
import { renamedExampleRedirects } from "./src/features/examples/renamed";
import { legalReady } from "./src/features/legal/company";
import { assertLiveReady } from "./src/features/legal/live-guard";
import { localizedSlugRedirects } from "./src/i18n/pathnames";
import { routing } from "./src/i18n/routing";
import { CSP_ENFORCED_HEADER, CSP_HEADER, CSP_REPORT_GROUP, CSP_REPORT_PATH, contentSecurityPolicy, cspHeaderName } from "./src/lib/csp";
import { areaSources, enforcedSources, isProductionBuild } from "./src/lib/csp-areas";
import { SUPABASE_URL, supabaseEnabled } from "./src/lib/supabase/config";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/**
 * The build guards, in one list: each throws when this build must not ship, and the build fails here.
 * Legal and mail-transport conditions extend `assertLiveReady`'s options; a feature's own variables get
 * a guard of its own (`features/<feature>/build-guard.ts`), appended below. Every variable a guard reads
 * that is not NEXT_PUBLIC_ is declared in turbo.json `tasks.build.env` (features/legal/build-env.test.ts).
 */
const BUILD_GUARDS: readonly (() => void)[] = [
  // A build that would take real money with placeholder legal texts, or without a transport that really
  // sends the contract e-mails, fails here; so does a launch build (LAUNCH=1) while the legal texts are
  // still drafts (features/legal/live-guard.ts).
  () => {
    assertLiveReady({
      payments: process.env.NEXT_PUBLIC_PAYMENTS,
      legalReady,
      reviewed: process.env.LEGAL_REVIEWED,
      emailTransport: process.env.EMAIL_TRANSPORT,
      launch: process.env.LAUNCH,
    });
  },
  // Bookings never go on over the demo deployment in production, and with real accounts they need a transport that
  // sends their e-mails ("capture" only off Vercel), the service-role key and the booking secrets
  // (features/bookings/build-guard.ts; it names what is missing, never a value).
  () => {
    assertBookingsReady({
      bookings: process.env.NEXT_PUBLIC_BOOKINGS,
      accounts: supabaseEnabled,
      emailTransport: process.env.EMAIL_TRANSPORT,
      vercel: process.env.VERCEL,
      vercelEnv: process.env.VERCEL_ENV,
      launch: process.env.LAUNCH,
      serviceKey: process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY,
      tokenSecret: process.env.BOOKING_TOKEN_SECRET,
      previousTokenSecret: process.env.BOOKING_TOKEN_SECRET_PREVIOUS,
      maintenanceSecret: process.env.MAINTENANCE_SECRET,
      ipSalt: process.env.AI_IP_SALT_SECRET,
      emailFrom: process.env.BOOKING_EMAIL_FROM,
      scw: { secretKey: process.env.SCW_SECRET_KEY, projectId: process.env.SCW_PROJECT_ID, region: process.env.SCW_REGION },
    });
  },
];
for (const guard of BUILD_GUARDS) guard();

// The Content-Security-Policy, report-only for now (src/lib/csp.ts says why each source is there).
// The same key on a later, more specific rule wins: example pages may be framed by our own gallery,
// and only checkout pages name Stripe's hosts.
// The project is named only with real accounts: a build with its address but no key is the demo and never talks to it.
const cspOptions = supabaseEnabled ? { supabaseUrl: SUPABASE_URL } : {};
const languages = `:locale(${routing.locales.join("|")})`;

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: CSP_HEADER, value: contentSecurityPolicy(cspOptions) },
  { key: "Reporting-Endpoints", value: `${CSP_REPORT_GROUP}="${CSP_REPORT_PATH}"` },
];

/**
 * The booking routes enforce their policy from day one (ADR 0110 §17, EW20): the flow on a creator's address and on
 * their own domain ("/termin", ADR 0125), the manage page, the example flows and the flow's root behind the proxy.
 * `connect-src 'self'` only, no frames either way, `base-uri 'none'` (lib/csp.ts). The site's report-only policy stays
 * beside it.
 */
const BOOKING_CSP_SOURCES: readonly string[] = ["/:username/termin", "/termin", `/${languages}/termin`, `/${languages}/p/:slug/termin`, "/b/:path*"];
const bookingPolicy = { enforce: true, connectSelfOnly: true } as const;
// The areas (lib/csp-areas.ts) have one policy, which also allows a creator's own clip (`ownClips` in lib/csp.ts): it
// reports on all of them and blocks as well on those that are switched on, in builds only.
const areaPolicy = contentSecurityPolicy({ ...cspOptions, ownClips: true });
const enforced = isProductionBuild() ? enforcedSources() : [];

const headers: Awaited<ReturnType<NonNullable<NextConfig["headers"]>>> = [
  { source: "/:path*", headers: securityHeaders },
  { source: `/${languages}/p/:path*`, headers: [{ key: CSP_HEADER, value: contentSecurityPolicy({ ...cspOptions, framable: true }) }] },
  { source: `/${languages}/checkout/:path*`, headers: [{ key: CSP_HEADER, value: contentSecurityPolicy({ ...cspOptions, checkout: true }) }] },
  ...areaSources().map((source) => ({ source, headers: [{ key: CSP_HEADER, value: areaPolicy }] })),
  // The same policy under the enforcing name beside the report-only one, never `enforce: true`: that is the booking
  // routes' stricter one (no frames, no other host).
  ...enforced.map((source) => ({ source, headers: [{ key: CSP_ENFORCED_HEADER, value: areaPolicy }] })),
  ...BOOKING_CSP_SOURCES.map((source) => ({ source, headers: [{ key: cspHeaderName(bookingPolicy), value: contentSecurityPolicy({ ...cspOptions, ...bookingPolicy }) }] })),
  // The flow's addresses name the chosen time and the success view's receipt: no page of it names its address in a
  // Referer, only the origin (ADR 0110 §8). Not `no-referrer`: with it browsers send `Origin: null` on a form's POST,
  // and Next.js refuses the forms without JavaScript (server actions) as a cross-site request. The later rule wins
  // over the site's `strict-origin-when-cross-origin` above.
  ...BOOKING_CSP_SOURCES.map((source) => ({ source, headers: [{ key: "Referrer-Policy", value: "strict-origin" }] })),
  // The calendar feed, whose address is its key, and an appointment's file name no address to anyone (plan B7). The rule
  // stands here and not only in the routes: over a header of this list Next.js drops the same one of a route's answer.
  ...["/api/booking-feed/:token", "/api/bookings/ics"].map((source) => ({ source, headers: [{ key: "Referrer-Policy", value: "no-referrer" }] })),
  // A prepared page's link preview stays out of search, like the page itself (its metadata says noindex).
  { source: `/${languages}/p/:slug/opengraph-image`, headers: [{ key: "X-Robots-Tag", value: "noindex, noimageindex" }] },
  // A clip's still named by its content (features/examples/clip-stills.ts: <key>.<first 8 hex of its SHA-256>.jpg) never
  // changes under its name, so it is kept a year; the image optimizer takes this over for its sizes of it (instead of
  // its 4 h). Clips and other files in the folder keep the default. Next matches the source without regard to case
  // (experimental.caseSensitiveRoutes is off), so clip-stills.test.ts checks every file it takes, in any case.
  { source: "/media/motion/:still([a-z0-9-]+\\.[0-9a-f]{8}\\.jpg)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
  // Connecting an AI assistant (ADR 0126): the consent screen is never shown inside another page, not even ours
  // (clickjacking an "Allow"). Enforced, unlike the report-only policy the dashboard has.
  {
    source: `/${languages}/app/connect/:path*`,
    headers: [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    ],
  },
];

/**
 * Sign-in is a code by e-mail; there are no passwords any more. Old links to the password pages lead
 * to sign-in for good (308), before any route renders.
 */
const passwordRedirects = ["forgot", "reset-password"].map((page) => ({ source: `/${languages}/${page}`, destination: "/:locale/login", permanent: true as const }));

type RemotePattern = NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]>[number];

/**
 * Pictures creators upload live in the public `media` bucket of this deployment's Supabase project;
 * our optimizer re-serves them, so visitors never contact the Storage host. The local stack answers
 * on a loopback address, which the optimizer refuses unless told otherwise (local builds only).
 */
function storagePattern(): { pattern: RemotePattern; local: boolean } | null {
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!configured) return null;
  const url = new URL(configured);
  const protocol = url.protocol === "http:" ? "http" : "https";
  return {
    pattern: { protocol, hostname: url.hostname, port: url.port, pathname: `${STORAGE_MEDIA_PATH}**` },
    local: url.hostname === "127.0.0.1" || url.hostname === "localhost",
  };
}

const storage = storagePattern();

const config: NextConfig = {
  // The production-shape build (scripts/build-production-shape.mjs, e2e/production-shape.spec.ts) writes to its own
  // folder so the e2e build in `.next` stays as it is; every other build leaves NEXT_DIST_DIR unset.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@linkyo/ui", "@linkyo/tokens", "@linkyo/blocks"],
  // The browser formats Linkyo's messages with a small formatter of our own (i18n/format-message-browser.ts, ADR 0137):
  // next-intl's is 10 KB gzip on every page. The server keeps the original; a test holds both to the same words.
  // And a build carries one kind of account store: the other one gives way to a file that says so (ADR 0137).
  turbopack: {
    resolveAlias: {
      "use-intl/format-message": { browser: "./src/i18n/format-message-browser.ts" },
      [`@/features/account/${supabaseEnabled ? "local-store" : "deferred-store"}`]: "./src/features/account/other-store.ts",
    },
  },
  images: {
    formats: ["image/avif", "image/webp"],
    // A picture opened from its link shows in the browser instead of downloading (a project picture
    // links to its full size); SVG stays refused, so inline is safe.
    contentDispositionType: "inline",
    // Platform pictures (thumbnails, covers) are re-served by us, never loaded from the platform.
    remotePatterns: [
      ...PROXIED_IMAGE_HOSTS.map((hostname) => ({ protocol: "https" as const, hostname, pathname: "/**" })),
      ...PROXIED_IMAGE_FOLDERS.map(({ hostname, pathname }) => ({ protocol: "https" as const, hostname, pathname: `${pathname}**` })),
      ...(storage ? [storage.pattern] : []),
    ],
    ...(storage?.local ? { dangerouslyAllowLocalIP: true } : {}),
  },
  headers: () => Promise.resolve(headers),
  // The addresses of example people who gave way to others lead to the new pages (308), before any
  // route renders (features/examples/renamed.ts); so do the old password pages, and a page's address with
  // another language's word ("/en/funktionen" → "/en/features", i18n/pathnames.ts).
  redirects: () => Promise.resolve([...renamedExampleRedirects(routing.locales), ...passwordRedirects, ...localizedSlugRedirects()]),
  experimental: {
    // app/global-not-found.tsx is Linkyo's page for an address no route matches at all (the app has
    // several root layouts, [locale] and u/[username], so there is no single not-found). Today no
    // address reaches it: every first segment matches [locale], and an unknown one (/u/a/b/c, /api/nope,
    // /x.php) gets the language layout's own notFound(), which shows Next's built-in 404 (status 404).
    // Routing those here needs a change to app/[locale]/layout.tsx (ADR 0074); until then it is a net.
    globalNotFound: true,
  },
};

export default withNextIntl(config);
