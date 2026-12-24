#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints its result. */
/**
 * Route budgets (ADR 0008, restated as page code). Reads the production build in `.next` and fails
 * when a route ships more than its budget, so CI stops a change that makes creator pages, the
 * dashboard or the home page heavier.
 *
 *   npx next build && node scripts/check-route-budgets.mjs [--json <file>]
 *   NEXT_DIST_DIR=.next-production node scripts/check-route-budgets.mjs   # the production-shape build
 *
 * What is counted, the same way before and after a change:
 * - A route's chunks: the JavaScript its HTML loads, read from the build: the client entry files of the
 *   route's layouts, page and boundaries (`entryJSFiles` in the page's client reference manifest, what
 *   `.next/diagnostics/route-bundle-stats.json` lists) without the global not-found page's own files,
 *   which only an address no route matches loads, plus the framework.
 * - Framework: Next's own code that every route loads: `rootMainFiles` in `.next/build-manifest.json`
 *   (React, React DOM, Next's router, the Turbopack runtime) and the files of Next's own client entries
 *   (its built-in not-found page and router parts, entries inside the `next` package).
 * - Page code: the route's chunks minus the framework.
 * - Sizes are gzip at zlib's default level, as `next start` serves them; 1 KB is 1,000 bytes.
 * Chunks a page loads later (a lazily loaded part, such as the picture viewer on its first press or
 * Laufbahn's index on a Laufbahn page) are not in its HTML and not in its first load; the e2e check
 * (e2e/portfolio-perf-app.spec.ts) measures what a creator page really loads.
 * - Dynamic chunks (programme phase G.1): the chunks a route's first-load code can load later through its
 *   dynamic imports (`import()`, `next/dynamic`), followed to the end. Turbopack writes each dynamic import as a
 *   loader whose chunk list is spelled out (`Promise.all(["static/chunks/…js", …])`), so the list is read from the
 *   chunks' text; chunks already in the first load are left out. Printed per route with their gzip size, not
 *   budgeted: it is what a route may still fetch, the ceiling a later budget (H1) works down from.
 *
 * Budgets:
 * - creator pages (`/u/<name>`, `/u/<name>/<project>`, `/<locale>/p/<slug>`, `/<locale>/p/<slug>/<project>`, and the
 *   media kits `/u/<name>/media-kit` and `/<locale>/p/<slug>/media-kit`, ADR 0095): page code at most 35 KB;
 * - the dashboard (`/<locale>/app`): first load (framework and page code) at most 350 KB, and in a demo build
 *   (no `NEXT_PUBLIC_SUPABASE_URL`) no Supabase code in any `/app` chunk;
 * - the heavy dashboard screens (`/<locale>/app/editor`, `/design`, `/settings`, `/media-kit`) and sign-up
 *   (`/<locale>/signup`): first load at most their size on 2026-12-19 plus 2 % (a ratchet, programme phase G.1;
 *   phase H1 brings them down to 420 KB and lowers these numbers with it), `/design` and `/signup` their size on
 *   2026-12-23 plus 2 %, after the kit's adoption made them lighter (ADR 0127, D2.3 to D2.7); Home (`/<locale>/app`) its
 *   size on 2026-12-23 plus 2 %, with the browser's own message formatter (ADR 0137; before it: 0.6 KB over an earlier
 *   size, ADR 0110 §24); the public page (`/u/<name>`) at most its page code on that day plus 100 B (a ratchet too: ADR
 *   0110's +0 B). The example page (`/<locale>/p/<slug>`) has the 35 KB alone;
 * - the report form (`/<locale>/melden`, programme H2.6): first load (framework and page code) at most 750 KB before
 *   compression, what a phone has to read and compile: strangers open it, from any phone;
 * - the home page (`/de`) and the page of the prices (`/de/preise`, ADR 0132): the HTML of each at most 60 KB;
 * - a Laufbahn page (`/de/p/jonas-brandt`, programme phase L): every script its prerendered HTML names (the `<script>`
 *   tags but the polyfills' `nomodule` one, the preloads and the chunks the page's flight data names for its client
 *   components, the islands' lazily loaded chunks included) at most 200 KB together, framework included, and none of
 *   them carrying zod, the
 *   `@linkyo/blocks` barrel (its schemas) or the design tokens: Laufbahn is drawn by server components and only its
 *   islands run in the browser;
 * - every prerendered link preview card (`opengraph-image`): at most 300 KB;
 * - the booking flow (`/b/[key]`, ADR 0110 §19, plan B4 item 1): page code at most 35 KB, as for creator pages, and its
 *   island, the client entry of the flow's page (`entryJSFiles` of `src/app/b/[key]/page` in the page's client
 *   reference manifest: the step-2 and step-3 islands and what they share), at most 12 KB, none of its chunks carrying
 *   zod, the `@linkyo/blocks` barrel or the design tokens. The route is in every build (the flag decides per request).
 *   The same two budgets for the examples' flows (`/[locale]/p/[slug]/termin`, item 3) and the manage page with its
 *   code form (`/[locale]/termin`, item 2), plan B4 item 6.
 * - Buchungen in the dashboard (`/<locale>/app/bookings` and its panes Leistungen, Zeiten and Optionen, ADR 0110 §14,
 *   plan B6): first load (framework and page code) at most 420 KB each. The routes are in every build (the flag decides
 *   per request), so they are measured with bookings on and off.
 * - Failure reports (ADR 0128), read over all first-load files, the framework's included: no route outside the dashboard
 *   and the team area carries the crash event (`linkyo:crash`: the island and the crash screens), and no route at all
 *   carries the address reports go to (`/api/client-error`), which loads with the first failure.
 *
 * And one check of the server's files: every route that lays out or writes a Lebenslauf or an
 * Anschreiben (the six PDF routes and the two creator page routes that show the miniature) lists the
 * three Geist faces it reads at run time in its file trace (`.next/server/app/<route>.js.nft.json`),
 * so a serverless deployment carries them (ADR 0089).
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";

const KB = 1000;
/** The build folder: `.next`, or the production-shape build's own (NEXT_DIST_DIR, see next.config.ts). */
export const DIST = process.env.NEXT_DIST_DIR || ".next";

/** The budgets, in bytes (gzip for code and HTML, the file itself for pictures). */
export const BUDGETS = Object.freeze({
  creatorPageCode: 35 * KB,
  appFirstLoad: 350 * KB,
  siteHtml: 60 * KB,
  ogImage: 300 * KB,
  laufbahnPageScripts: 200 * KB,
  bookingPageCode: 35 * KB,
  bookingIsland: 12 * KB,
  bookingsFirstLoad: 420 * KB,
});

/** Creator pages: public pages and their projects, and the example pages and their projects. */
export const CREATOR_ROUTES = Object.freeze([
  "/u/[username]",
  "/u/[username]/[project]",
  "/u/[username]/media-kit",
  "/[locale]/p/[slug]",
  "/[locale]/p/[slug]/[project]",
  "/[locale]/p/[slug]/media-kit",
]);
export const APP_ROUTE = "/[locale]/app";
/** Buchungen's four panes in the dashboard (plan B6), each budgeted at `BUDGETS.bookingsFirstLoad`. */
export const BOOKINGS_ROUTES = Object.freeze(["/[locale]/app/bookings", "/[locale]/app/bookings/services", "/[locale]/app/bookings/hours", "/[locale]/app/bookings/options"]);
/**
 * First-load ratchets (programme phase G.1): each route's first load (framework and page code, gzip) as measured on
 * 2026-12-19 on the demo build at `db37c9a`, plus 2 %, rounded up to 100 B; `/app/design` and `/signup` as measured on
 * 2026-12-23, after the kit's adoption (ADR 0127, D2.3 to D2.7), plus 2 %; Home (`/[locale]/app`) as measured later that
 * day, with the small message formatter and the rules without the schemas (ADR 0137), plus 2 %. That change took about
 * 60 KB off the other five as well; their numbers follow when the packages of phase H1 that change them have landed.
 * Lower a number when a change makes the route lighter; never raise one without an ADR that says why.
 */
export const FIRST_LOAD_RATCHETS = Object.freeze({
  "/[locale]/app": 332_600, // 325,989 B; until ADR 0137 it was 335,500 B (334,865 B + 600 B, ADR 0110 §24)
  "/[locale]/app/editor": 526_200, // 515,862 B
  "/[locale]/app/design": 476_500, // 467,100 B
  "/[locale]/app/settings": 488_700, // 479,039 B
  "/[locale]/app/media-kit": 499_600, // 489,706 B
  "/[locale]/signup": 345_700, // 338,900 B
});
/**
 * Page-code ratchets (ADR 0110: the creator page's code +0 B with bookings, plan B4 item 6): the page code (gzip) of the
 * public page as measured on 2026-12-23 on the demo build, plus 100 B, rounded up to 100 B (ADR 0137). Below the 35 KB
 * of every creator page, so a kilobyte added to it fails here, not only one that crosses 35 KB. Only the public page:
 * the example page (`/[locale]/p/[slug]`) grows with the pages prepared there (Chili Massage's), so the 35 KB of every
 * creator page are its limit.
 */
export const PAGE_CODE_RATCHETS = Object.freeze({
  "/u/[username]": 23_400, // 23,261 B; until ADR 0137 it was 32,100 B
});
/**
 * First-load budgets before compression, in bytes, by route (programme H2.6): the framework and the page code as a phone
 * reads and compiles them. The report form was 1,090,852 B while its check of an e-mail address brought all of Zod.
 */
export const RAW_BUDGETS = Object.freeze({
  "/[locale]/melden": 750_000,
});
/** The prerendered Laufbahn page whose scripts are budgeted (programme phase L), by its route and its HTML. */
export const LAUFBAHN_PAGE = Object.freeze({ route: "/de/p/jonas-brandt", html: "server/app/de/p/jonas-brandt.html" });
/** Linkyo Teal 50 and 100 as tokens.json has them: side by side in a chunk, they are the generated `tokens`. */
const TEAL = (() => {
  /** @type {{ color: { teal: Record<string, { $value: string }> } }} */
  const json = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../packages/tokens/tokens.json"), "utf8"));
  return [json.color.teal["50"]?.$value, json.color.teal["100"]?.$value].map((value) => JSON.stringify(value ?? "missing"));
})();
/** A key every template has in the generated `creatorTokens`, a file of its own since ADR 0137; only the theme engine reads it. */
const CREATOR_DESIGNS = "suggestFor";
/**
 * What a chunk must not carry on a Laufbahn page, each by a string only it has: zod (its core class names), the
 * `@linkyo/blocks` barrel (a message of its schemas, which only the package root exports) and the design tokens (either
 * generated object: Linkyo Teal 50 and 100 side by side, as quoted strings, or a key of the creator designs).
 */
export const LAUFBAHN_FORBIDDEN = Object.freeze([
  { name: "zod", test: (text) => text.includes("$ZodType") },
  { name: "the @linkyo/blocks barrel", test: (text) => text.includes("w and h come together") },
  { name: "the design tokens", test: (text) => TEAL.every((value) => text.includes(value)) || text.includes(CREATOR_DESIGNS) },
]);
/**
 * A date library in a chunk, each by a string only it has (ADR 0110 §24: the visitor's pages use `Intl` and
 * lib/time only): Moment's and Day.js's own object flags, Luxon's `DateTime` flag and date-fns' format error (date-fns-tz
 * formats through it).
 */
export const DATE_LIBRARIES = Object.freeze(["_isAMomentObject", "$isDayjsObject", "isLuxonDateTime", "Format string contains an unescaped latin alphabet character"]);
const dateLibrary = { name: "a date library", test: (text) => DATE_LIBRARIES.some((marker) => text.includes(marker)) };
/** What a booking page loads before any tap must not carry: Laufbahn's list and a date library. */
export const ISLAND_FORBIDDEN = Object.freeze([...LAUFBAHN_FORBIDDEN, dateLibrary]);
/**
 * What a booking page can load later through `import()` (the month grid and the month sheet on a tap, the zone names
 * for a visitor in another zone) must not carry either: zod, the blocks barrel, a date library. The design tokens may
 * come there: the kit's `Calendar` brings them with `cn`, on the tap that asks for it.
 */
export const LATER_FORBIDDEN = Object.freeze([...LAUFBAHN_FORBIDDEN.filter((entry) => entry.name !== "the design tokens"), dateLibrary]);
/** The booking flow's route, its page's app path and the island: the client entry of the page (`…/src/app/b/[key]/page`). */
export const BOOKING_FLOW = Object.freeze({ route: "/b/[key]", appPath: "/b/[key]/page", entry: "/src/app/b/[key]/page" });
/**
 * The visitor's booking pages (plan B4 item 6), each budgeted like the flow: its page code and its island, what a page
 * loads before any tap (`readIsland`), none of it carrying zod, the `@linkyo/blocks` barrel, the design tokens or a date
 * library, and nothing it can load later carrying zod, the barrel or a date library. The flow, the examples' flows
 * (item 3), whose steps load their own islands (`steps`), and the manage page with its code form (item 2).
 */
export const BOOKING_PAGES = Object.freeze([
  Object.freeze({ ...BOOKING_FLOW, label: "booking flow", steps: true }),
  Object.freeze({ route: "/[locale]/p/[slug]/termin", appPath: "/[locale]/p/[slug]/termin/page", entry: "/src/app/[locale]/p/[slug]/termin/page", label: "example flow", steps: true }),
  Object.freeze({ route: "/[locale]/termin", appPath: "/[locale]/termin/page", entry: "/src/app/[locale]/termin/page", label: "manage page", steps: false }),
]);
/**
 * The flow's step islands (island/steps.tsx), each a chunk of its own that the page of its step loads (and preloads)
 * with the page's entry, found among the page's `next/dynamic` chunks by an attribute only that island draws: step 2's
 * days and times, and step 3 with the code screen and the success view.
 */
export const STEP_ISLANDS = Object.freeze([
  Object.freeze({ step: "step 2", marker: "data-booking-strip" }),
  Object.freeze({ step: "step 3", marker: "data-booking-success" }),
]);
/** The website's prerendered pages whose HTML is budgeted, each at `BUDGETS.siteHtml`: the home page and the prices. */
export const SITE_HTML = Object.freeze([
  Object.freeze({ route: "/de", html: "server/app/de.html" }),
  Object.freeze({ route: "/de/preise", html: "server/app/de/preise.html" }),
]);
/** Strings only Supabase's browser libraries carry (their client headers and the auth client's name). */
export const SUPABASE_SIGNATURE = /supabase-js|supabase-ssr|GoTrueClient/;
/**
 * The failure reports' strings in the browser's code (ADR 0128, features/errors/client-error): the event a crash screen
 * hands to the island, and the address of the reporter, which loads with the first failure.
 */
export const FAILURE_REPORT_MARKERS = Object.freeze({ crash: "linkyo:crash", send: "/api/client-error" });
/** A route of the dashboard or the team area, the only two whose pages report their failures. */
const REPORTING_ROUTE = /^\/\[locale\]\/(?:app|admin)(?:\/|$)/;

/** The faces the documents read at run time (features/documents/pdf/fonts.ts). */
export const DOCUMENT_FONTS = Object.freeze(["Geist-Regular.ttf", "Geist-SemiBold.ttf", "Geist-Bold.ttf"]);
/** The routes that lay out or write a PDF: the six document routes and the two creator page routes (their miniatures). */
export const DOCUMENT_ROUTES = Object.freeze(
  ["u/[username]", "[locale]/p/[slug]"].flatMap((base) => [`${base}/page`, ...["cv", "letter", "application"].map((kind) => `${base}/${kind}/route`)]),
);

/** gzip size of a buffer at zlib's default level (what `next start` sends). */
export const gzipSize = (buffer) => gzipSync(buffer).length;

/** "/[locale]/app/(shell)/page" → "/[locale]/app": the route an app path serves (Next's normalizeAppPath). */
export function routeOf(appPath) {
  const segments = appPath.split("/").filter((segment) => segment !== "" && !/^\(.*\)$/.test(segment) && !segment.startsWith("@"));
  if (segments.at(-1) === "page" || segments.at(-1) === "route") segments.pop();
  return `/${segments.join("/")}`;
}

/** An entry of Next's own (its built-in not-found page and router parts), not of the app. */
const NEXT_ENTRY = /\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?next\/dist\//;

/**
 * The client entries of a page (`entryJSFiles` of its client reference manifest): each entry's chunk files, by the
 * entry's module (`[project]/apps/web/src/app/…/page`); null when the page has no manifest.
 * @returns {Record<string, string[]> | null}
 */
function clientEntries(distDir, appPath) {
  const file = join(distDir, "server", "app", `${appPath}_client-reference-manifest.js`);
  if (!existsSync(file)) return null;
  const scope = { __RSC_MANIFEST: {} };
  new Function("globalThis", "self", readFileSync(file, "utf8"))(scope, scope);
  return scope.__RSC_MANIFEST[appPath]?.entryJSFiles ?? null;
}

/**
 * The client entry files a page's HTML loads: every entry of its client reference manifest but the
 * global not-found page's, split into Next's own entries and the app's.
 */
function htmlEntryFiles(distDir, appPath) {
  const entries = clientEntries(distDir, appPath);
  if (!entries) return null;
  const js = (list) => [...new Set(list)].filter((name) => name.endsWith(".js"));
  const kept = Object.entries(entries).filter(([entry]) => !entry.endsWith("/app/global-not-found"));
  return {
    all: js(kept.flatMap(([, files]) => files)),
    next: js(kept.flatMap(([entry, files]) => (NEXT_ENTRY.test(entry) ? files : []))),
  };
}

/**
 * The framework's files as the browser asks for them (`/_next/static/chunks/…`): `rootMainFiles` and
 * the files of Next's own client entries in any page's manifest. e2e/portfolio-perf-app.spec.ts takes
 * them out of what a page really loads, to count its page code the same way as here.
 * @param {string} appDir the app's folder (the one holding `.next`)
 */
export function frameworkFiles(appDir) {
  const distDir = join(appDir, DIST);
  /** @type {{ rootMainFiles: string[] }} */
  const manifest = JSON.parse(readFileSync(join(distDir, "build-manifest.json"), "utf8"));
  const files = new Set(manifest.rootMainFiles);
  /** @type {Record<string, string>} */
  const appPaths = JSON.parse(readFileSync(join(distDir, "server", "app-paths-manifest.json"), "utf8"));
  for (const appPath of Object.keys(appPaths)) {
    if (!appPath.endsWith("/page")) continue;
    for (const name of htmlEntryFiles(distDir, appPath)?.next ?? []) files.add(name);
  }
  return new Set([...files].map((name) => `/_next/${name}`));
}

/** A chunk named inside another chunk's code: the chunk lists of Turbopack's dynamic-import loaders. */
const CHUNK_REFERENCE = /static\/chunks\/[\w.~-]+\.js/g;

/**
 * The chunks the given first-load files can load later through dynamic imports, followed to the end: every chunk a
 * file names that is not in the first load, and every chunk those name in turn.
 * @param {string} distDir the build folder (`.next`)
 * @param {string[]} files the route's first-load files (absolute paths)
 * @param {(file: string) => string} textOf a file's text (cached by the caller)
 * @returns {string[]} absolute paths, in the order found
 */
export function dynamicChunks(distDir, files, textOf) {
  const first = new Set(files);
  const found = new Set();
  const queue = [...files];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const match of textOf(file).matchAll(CHUNK_REFERENCE)) {
      const chunk = join(distDir, match[0]);
      if (first.has(chunk) || found.has(chunk) || !existsSync(chunk)) continue;
      found.add(chunk);
      queue.push(chunk);
    }
  }
  return [...found];
}

/**
 * The chunks of every route, split into framework and page code, with raw and gzip sizes, and the dynamic chunks
 * its first load can load later.
 * @param {string} appDir the app's folder (the one holding `.next`)
 */
export function readRoutes(appDir) {
  const distDir = join(appDir, DIST);
  const statsFile = join(distDir, "diagnostics", "route-bundle-stats.json");
  if (!existsSync(statsFile)) throw new Error(`${relative(process.cwd(), statsFile)} is missing: run \`next build\` (Turbopack) first.`);
  /** @type {{ route: string, firstLoadChunkPaths: string[] }[]} */
  const stats = JSON.parse(readFileSync(statsFile, "utf8"));
  /** @type {{ rootMainFiles: string[] }} */
  const manifest = JSON.parse(readFileSync(join(distDir, "build-manifest.json"), "utf8"));
  const framework = new Set(manifest.rootMainFiles.map((file) => join(distDir, file)));
  /** @type {Record<string, string>} */
  const appPaths = JSON.parse(readFileSync(join(distDir, "server", "app-paths-manifest.json"), "utf8"));
  /** @type {Map<string, string[]>} */
  const html = new Map();
  for (const appPath of Object.keys(appPaths)) {
    if (!appPath.endsWith("/page")) continue;
    const files = htmlEntryFiles(distDir, appPath);
    if (!files) continue;
    html.set(routeOf(appPath), [...files.all, ...manifest.rootMainFiles].map((name) => join(distDir, name)));
    // Next's own entries (its built-in not-found page, the router's client parts) load on every route: framework.
    for (const name of files.next) framework.add(join(distDir, name));
  }
  /** @type {Map<string, { raw: number, gzip: number, supabase: boolean, text: string }>} */
  const sizes = new Map();
  const sizeOf = (file) => {
    let size = sizes.get(file);
    if (!size) {
      const buffer = readFileSync(file);
      const text = buffer.toString("utf8");
      size = { raw: buffer.length, gzip: gzipSize(buffer), supabase: SUPABASE_SIGNATURE.test(text), text };
      sizes.set(file, size);
    }
    return size;
  };
  const textOf = (file) => sizeOf(file).text;
  /** @type {Record<string, ReturnType<typeof summarize>>} */
  const routes = {};
  for (const { route, firstLoadChunkPaths } of stats) {
    // What the HTML loads (route-bundle-stats lists the global not-found page's files too); the stats'
    // own list where a route has no page manifest.
    const files = [...new Set(html.get(route) ?? firstLoadChunkPaths.map((file) => join(appDir, file)))];
    routes[route] = summarize(files, framework, sizeOf, appDir, dynamicChunks(distDir, files, textOf));
  }
  return routes;
}

function summarize(files, framework, sizeOf, appDir, dynamic) {
  const part = (list) => list.reduce((sum, file) => ({ raw: sum.raw + sizeOf(file).raw, gzip: sum.gzip + sizeOf(file).gzip }), { raw: 0, gzip: 0 });
  const own = files.filter((file) => !framework.has(file));
  const entry = (file) => ({ file: relative(appDir, file), raw: sizeOf(file).raw, gzip: sizeOf(file).gzip, supabase: sizeOf(file).supabase });
  return {
    chunks: files.length,
    total: part(files),
    framework: part(files.filter((file) => framework.has(file))),
    page: part(own),
    supabaseChunks: files.filter((file) => sizeOf(file).supabase).map((file) => relative(appDir, file)),
    failureChunks: {
      crash: files.filter((file) => sizeOf(file).text.includes(FAILURE_REPORT_MARKERS.crash)).map((file) => relative(join(appDir, DIST), file)),
      send: files.filter((file) => sizeOf(file).text.includes(FAILURE_REPORT_MARKERS.send)).map((file) => relative(join(appDir, DIST), file)),
    },
    pageChunks: own.map(entry),
    dynamic: { chunks: dynamic.length, ...part(dynamic), list: dynamic.map(entry) },
  };
}

/** Every prerendered link preview card in the build, with its size and type. */
export function readCards(appDir) {
  const root = join(appDir, DIST, "server", "app");
  /** @type {{ path: string, bytes: number, type: string }[]} */
  const cards = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "opengraph-image.body") {
        const meta = full.replace(/\.body$/, ".meta");
        const type = existsSync(meta) ? (JSON.parse(readFileSync(meta, "utf8")).headers?.["content-type"] ?? "") : "";
        cards.push({ path: `/${relative(root, dirname(full))}/opengraph-image`, bytes: statSync(full).size, type });
      }
    }
  };
  if (existsSync(root)) walk(root);
  return cards.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * The HTML of the website's budgeted pages (`SITE_HTML`) as prerendered, raw and gzip; `size` is null for a page the
 * build did not prerender.
 * @param {string} appDir the app's folder (the one holding `.next`)
 */
export function readSiteHtml(appDir) {
  return SITE_HTML.map(({ route, html }) => {
    const file = join(appDir, DIST, html);
    if (!existsSync(file)) return { route, html, size: null };
    const buffer = readFileSync(file);
    return { route, html, size: { raw: buffer.length, gzip: gzipSize(buffer) } };
  });
}

/**
 * Their rows: each page's HTML against `BUDGETS.siteHtml`; a page that was not prerendered fails.
 * @param {ReturnType<typeof readSiteHtml>} pages
 */
export function siteHtmlResults(pages) {
  const budget = BUDGETS.siteHtml;
  return pages.map(({ route, html, size }) =>
    size
      ? { name: `HTML ${route}`, value: size.gzip, budget, ok: size.gzip <= budget }
      : { name: `HTML ${route}`, value: Number.NaN, budget, ok: false, detail: `${html} missing (not prerendered?)` },
  );
}

/** A chunk an HTML file names: script tags, preloads and the flight data's chunk lists all spell `static/chunks/<name>.js`. */
const HTML_CHUNK = /\/_next\/(static\/chunks\/[\w.~-]+\.js)|"(static\/chunks\/[\w.~-]+\.js)"/g;
/** A `<script nomodule>` tag (Next's polyfills): a browser that runs modules never fetches it. */
const NO_MODULE_SCRIPT = /<script\b[^>]*\bnomodule\b[^>]*>/gi;

/**
 * The scripts a prerendered page names (its `<script>` tags, its preloads and the chunks its flight data names for the
 * client components it renders), with their gzip sizes and what each carries of `LAUFBAHN_FORBIDDEN`; null when the
 * page is not prerendered.
 * @param {string} appDir the app's folder (the one holding `.next`)
 * @param {string} html the page's HTML, inside the build folder
 */
export function readPageScripts(appDir, html) {
  const file = join(appDir, DIST, html);
  if (!existsSync(file)) return null;
  // The polyfills' `<script nomodule>` is left out: every browser that runs the page's modules skips it.
  const text = readFileSync(file, "utf8").replace(NO_MODULE_SCRIPT, "<script>");
  const names = [...new Set([...text.matchAll(HTML_CHUNK)].map((match) => match[1] ?? match[2]))];
  const scripts = names.map((name) => {
    const path = join(appDir, DIST, name);
    if (!existsSync(path)) return { file: name, gzip: Number.NaN, carries: ["a missing file"] };
    const buffer = readFileSync(path);
    const code = buffer.toString("utf8");
    return { file: name, gzip: gzipSize(buffer), carries: LAUFBAHN_FORBIDDEN.filter((entry) => entry.test(code)).map((entry) => entry.name) };
  });
  return { scripts, gzip: scripts.reduce((sum, script) => sum + script.gzip, 0) };
}

/**
 * The `next/dynamic` chunks of a page, as its loadable manifest lists them: each dynamic import's files.
 * @param {string} distDir the build folder (`.next`)
 * @param {string} appPath the page's app path (`/b/[key]/page`)
 * @returns {string[][]}
 */
function loadableFiles(distDir, appPath) {
  const file = join(distDir, "server", "app", appPath, "react-loadable-manifest.json");
  if (!existsSync(file)) return [];
  /** @type {Record<string, { files?: string[] }>} */
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  return Object.values(manifest).map((entry) => (entry.files ?? []).filter((name) => name.endsWith(".js")));
}

/**
 * A booking page's island (ADR 0110 §19): what it loads before any tap, and what it can load later.
 * - `scripts`: the chunks of the page's client entry that no layout's entry loads as well;
 * - `steps`: for each step island the page draws as a chunk of its own (`STEP_ISLANDS`, found by its marker among the
 *   page's `next/dynamic` chunks), the entry's scripts and that island's: what the page of that step loads before any
 *   tap. `gzip` is the largest step's, or the entry's on a page without step islands (the manage page);
 * - `later`: every chunk the entry and the step islands can still load through `import()`, followed to the end (the
 *   month grid and the month sheet on a tap, the zone names for a visitor in another zone).
 * Each script with its gzip size and what it carries: of `ISLAND_FORBIDDEN` before a tap, of `LATER_FORBIDDEN` later.
 * Null when the build has no such page or entry.
 * @param {string} appDir the app's folder (the one holding `.next`)
 * @param {{ appPath: string, entry: string }} [page] the page (one of `BOOKING_PAGES`)
 */
export function readIsland(appDir, page = BOOKING_FLOW) {
  const distDir = join(appDir, DIST);
  const entries = clientEntries(distDir, page.appPath);
  const entry = Object.keys(entries ?? {}).find((name) => name.endsWith(page.entry));
  if (!entries || !entry) return null;
  /** @type {Map<string, string>} */
  const texts = new Map();
  const textOf = (path) => {
    if (!texts.has(path)) texts.set(path, existsSync(path) ? readFileSync(path, "utf8") : "");
    return texts.get(path) ?? "";
  };
  /** @param {string} name @param {readonly { name: string, test: (text: string) => boolean }[]} forbidden */
  const script = (name, forbidden) => {
    const path = join(distDir, name);
    if (!existsSync(path)) return { file: name, gzip: Number.NaN, carries: ["a missing file"] };
    const code = textOf(path);
    return { file: name, gzip: gzipSize(Buffer.from(code, "utf8")), carries: forbidden.filter((item) => item.test(code)).map((item) => item.name) };
  };
  const sum = (list) => list.reduce((total, item) => total + item.gzip, 0);
  // What the page adds to its layouts: a chunk a layout's entry loads too (`[locale]`'s messages and formatter) is the
  // layout's, already in the browser on every page under it.
  const layouts = new Set(Object.entries(entries).flatMap(([name, files]) => (name.endsWith("/layout") ? files : [])));
  const names = [...new Set(entries[entry] ?? [])].filter((name) => name.endsWith(".js") && !layouts.has(name));
  const scripts = names.map((name) => script(name, ISLAND_FORBIDDEN));
  const dynamic = loadableFiles(distDir, page.appPath);
  const steps = STEP_ISLANDS.flatMap(({ step, marker }) => {
    const files = dynamic.find((list) => list.some((name) => textOf(join(distDir, name)).includes(marker)));
    if (!files) return [];
    const own = [...new Set(files)].filter((name) => !names.includes(name)).map((name) => script(name, ISLAND_FORBIDDEN));
    return [{ step, scripts: own, gzip: sum(scripts) + sum(own) }];
  });
  const first = [...names, ...steps.flatMap((item) => item.scripts.map((own) => own.file))].map((name) => join(distDir, name));
  const later = dynamicChunks(distDir, first, textOf).map((path) => script(relative(distDir, path).split("\\").join("/"), LATER_FORBIDDEN));
  return { scripts, steps, gzip: steps.length ? Math.max(...steps.map((item) => item.gzip)) : sum(scripts), later };
}

/**
 * The document faces missing from each document route's file trace (an empty list: all there).
 * @param {string} appDir the app's folder (the one holding `.next`)
 * @returns {{ route: string, missing: string[] }[]}
 */
export function readTraces(appDir) {
  return DOCUMENT_ROUTES.map((route) => {
    const file = join(appDir, DIST, "server", "app", `${route}.js.nft.json`);
    if (!existsSync(file)) return { route, missing: ["the route's trace"] };
    /** @type {{ files: string[] }} */
    const trace = JSON.parse(readFileSync(file, "utf8"));
    const traced = trace.files.map((name) => name.split("\\").join("/"));
    return { route, missing: DOCUMENT_FONTS.filter((face) => !traced.some((name) => name.endsWith(`/src/features/documents/pdf/fonts/${face}`))) };
  });
}

/**
 * The ratchets' rows: each route's first load against `FIRST_LOAD_RATCHETS` and its page code against
 * `PAGE_CODE_RATCHETS` (gzip), and the first load before compression against `RAW_BUDGETS`; a route the build lacks fails.
 * @param {Record<string, { total: { raw: number, gzip: number }, page: { gzip: number } }>} routes
 */
export function ratchetResults(routes) {
  /** @type {{ name: string, value: number, budget: number, ok: boolean, detail?: string }[]} */
  const results = [];
  /** @param {Readonly<Record<string, number>>} budgets @param {(route: string) => string} nameOf @param {(stats: (typeof routes)[string]) => number} sizeOf */
  const check = (budgets, nameOf, sizeOf) => {
    for (const [route, budget] of Object.entries(budgets)) {
      const stats = routes[route];
      const name = nameOf(route);
      const value = stats ? sizeOf(stats) : Number.NaN;
      results.push(stats ? { name, value, budget, ok: value <= budget } : { name, value, budget, ok: false, detail: "route missing from the build" });
    }
  };
  check(FIRST_LOAD_RATCHETS, (route) => `first load ${route} (ratchet)`, (stats) => stats.total.gzip);
  check(PAGE_CODE_RATCHETS, (route) => `page code ${route} (ratchet)`, (stats) => stats.page.gzip);
  check(RAW_BUDGETS, (route) => `first load ${route} (uncompressed)`, (stats) => stats.total.raw);
  return results;
}

/**
 * The failure reports' rows (ADR 0128): the routes outside the dashboard and the team area whose first load carries the
 * crash event, and all routes whose first load carries the address reports go to. Both must be none.
 * @param {Record<string, { failureChunks: { crash: string[], send: string[] } }>} routes
 */
export function failureReportResults(routes) {
  /** @param {string} name @param {"crash" | "send"} part @param {(route: string) => boolean} allowed */
  const row = (name, part, allowed) => {
    const found = Object.entries(routes).filter(([route, stats]) => !allowed(route) && stats.failureChunks[part].length > 0);
    const detail = found.map(([route, stats]) => `${route}: ${stats.failureChunks[part].join(", ")}`).join("; ");
    return { name, value: found.length, budget: 0, ok: found.length === 0, count: true, ...(detail ? { detail } : {}) };
  };
  return [
    row("routes outside /app and /admin whose first load carries the crash event", "crash", (route) => REPORTING_ROUTE.test(route)),
    row("routes whose first load carries the failure reports' address", "send", () => false),
  ];
}

/**
 * Every budget with its measured value.
 * @param {string} appDir
 * @param {{ demo: boolean }} options a demo build must ship no Supabase code to the dashboard
 */
export function checkBudgets(appDir, { demo }) {
  const routes = readRoutes(appDir);
  const cards = readCards(appDir);
  const siteHtml = readSiteHtml(appDir);
  /** @type {{ name: string, value: number, budget: number, ok: boolean, count?: boolean, detail?: string }[]} */
  const results = [];
  for (const route of CREATOR_ROUTES) {
    const stats = routes[route];
    if (!stats) {
      results.push({ name: `page code ${route}`, value: Number.NaN, budget: BUDGETS.creatorPageCode, ok: false, detail: "route missing from the build" });
      continue;
    }
    results.push({ name: `page code ${route}`, value: stats.page.gzip, budget: BUDGETS.creatorPageCode, ok: stats.page.gzip <= BUDGETS.creatorPageCode });
  }
  const app = routes[APP_ROUTE];
  results.push(
    app
      ? { name: `first load ${APP_ROUTE}`, value: app.total.gzip, budget: BUDGETS.appFirstLoad, ok: app.total.gzip <= BUDGETS.appFirstLoad }
      : { name: `first load ${APP_ROUTE}`, value: Number.NaN, budget: BUDGETS.appFirstLoad, ok: false, detail: "route missing from the build" },
  );
  for (const route of BOOKINGS_ROUTES) {
    const stats = routes[route];
    const budget = BUDGETS.bookingsFirstLoad;
    results.push(
      stats
        ? { name: `first load ${route}`, value: stats.total.gzip, budget, ok: stats.total.gzip <= budget }
        : { name: `first load ${route}`, value: Number.NaN, budget, ok: false, detail: "route missing from the build" },
    );
  }
  results.push(...ratchetResults(routes), ...failureReportResults(routes));
  if (demo) {
    const appRoutes = Object.entries(routes).filter(([route]) => route === APP_ROUTE || route.startsWith(`${APP_ROUTE}/`));
    const shipping = appRoutes.filter(([, stats]) => stats.supabaseChunks.length > 0).map(([route]) => route);
    results.push({ name: "demo build: no Supabase chunk in /app routes", value: shipping.length, budget: 0, ok: shipping.length === 0, ...(shipping.length ? { detail: shipping.join(", ") } : {}) });
  }
  results.push(...siteHtmlResults(siteHtml));
  const laufbahn = readPageScripts(appDir, LAUFBAHN_PAGE.html);
  if (laufbahn) {
    const carrying = laufbahn.scripts.filter((script) => script.carries.length > 0);
    results.push(
      { name: `scripts ${LAUFBAHN_PAGE.route} (Laufbahn, ${String(laufbahn.scripts.length)} files)`, value: laufbahn.gzip, budget: BUDGETS.laufbahnPageScripts, ok: laufbahn.gzip <= BUDGETS.laufbahnPageScripts },
      {
        name: `scripts of ${LAUFBAHN_PAGE.route} carrying zod, the @linkyo/blocks barrel or the tokens`,
        value: carrying.length,
        budget: 0,
        ok: carrying.length === 0,
        count: true,
        ...(carrying.length ? { detail: carrying.map((script) => `${script.file}: ${script.carries.join(", ")}`).join("; ") } : {}),
      },
    );
  } else {
    results.push({ name: `scripts ${LAUFBAHN_PAGE.route} (Laufbahn)`, value: Number.NaN, budget: BUDGETS.laufbahnPageScripts, ok: false, detail: `${LAUFBAHN_PAGE.html} missing (not prerendered?)` });
  }
  /** @type {Record<string, ReturnType<typeof readIsland>>} */
  const islands = {};
  for (const booking of BOOKING_PAGES) {
    const stats = routes[booking.route];
    const name = `${booking.route} (${booking.label})`;
    results.push(
      stats
        ? { name: `page code ${name}`, value: stats.page.gzip, budget: BUDGETS.bookingPageCode, ok: stats.page.gzip <= BUDGETS.bookingPageCode }
        : { name: `page code ${name}`, value: Number.NaN, budget: BUDGETS.bookingPageCode, ok: false, detail: "route missing from the build" },
    );
    const read = readIsland(appDir, booking);
    islands[booking.route] = read;
    if (read) {
      const budget = BUDGETS.bookingIsland;
      const named = (list) => list.map((script) => `${script.file}: ${script.carries.join(", ")}`).join("; ");
      if (booking.steps) {
        // Each step's page: the entry and that step's island, before any tap.
        for (const { step } of STEP_ISLANDS) {
          const found = read.steps.find((item) => item.step === step);
          results.push(
            found
              ? { name: `island ${name}, ${step} (${String(read.scripts.length + found.scripts.length)} files)`, value: found.gzip, budget, ok: found.gzip <= budget }
              : { name: `island ${name}, ${step}`, value: Number.NaN, budget, ok: false, detail: "the step's island is not a chunk of its own (island/steps.tsx)" },
          );
        }
      } else {
        results.push({ name: `island ${name} (${String(read.scripts.length)} files)`, value: read.gzip, budget, ok: read.gzip <= budget });
      }
      const carrying = [...read.scripts, ...read.steps.flatMap((item) => item.scripts)].filter((script) => script.carries.length > 0);
      const later = read.later.filter((script) => script.carries.length > 0);
      results.push(
        {
          name: `island chunks of ${booking.route} carrying zod, the @linkyo/blocks barrel, the tokens or a date library`,
          value: carrying.length,
          budget: 0,
          ok: carrying.length === 0,
          count: true,
          ...(carrying.length ? { detail: named(carrying) } : {}),
        },
        {
          name: `later chunks of ${booking.route} (${String(read.later.length)}, through import()) carrying zod, the @linkyo/blocks barrel or a date library`,
          value: later.length,
          budget: 0,
          ok: later.length === 0,
          count: true,
          ...(later.length ? { detail: named(later) } : {}),
        },
      );
    } else {
      results.push({ name: `island ${name}`, value: Number.NaN, budget: BUDGETS.bookingIsland, ok: false, detail: "the page's client entry is missing from the build" });
    }
  }
  const island = islands[BOOKING_FLOW.route] ?? null;
  const heavy = cards.filter((card) => card.bytes > BUDGETS.ogImage);
  const largest = cards.reduce((max, card) => Math.max(max, card.bytes), 0);
  results.push({
    name: `link preview cards (${String(cards.length)}), largest`,
    value: largest,
    budget: BUDGETS.ogImage,
    ok: cards.length > 0 && heavy.length === 0,
    ...(heavy.length ? { detail: `${String(heavy.length)} over budget, e.g. ${heavy.slice(0, 5).map((card) => card.path).join(", ")}` } : cards.length ? {} : { detail: "no prerendered card found" }),
  });
  const traces = readTraces(appDir).filter((entry) => entry.missing.length > 0);
  results.push({
    name: `document fonts in the file traces of ${String(DOCUMENT_ROUTES.length)} routes, routes missing one`,
    value: traces.length,
    budget: 0,
    ok: traces.length === 0,
    count: true,
    ...(traces.length ? { detail: traces.map((entry) => `${entry.route}: ${entry.missing.join(", ")}`).join("; ") } : {}),
  });
  return { routes, cards, siteHtml, laufbahn, island, results };
}

const kb = (bytes) => (Number.isNaN(bytes) ? "?" : `${(bytes / KB).toFixed(1)} KB`);

function main() {
  const { values } = parseArgs({ options: { json: { type: "string" }, dir: { type: "string" } } });
  const appDir = values.dir ?? join(dirname(fileURLToPath(import.meta.url)), "..");
  const demo = !process.env.NEXT_PUBLIC_SUPABASE_URL;
  const report = checkBudgets(appDir, { demo });
  if (values.json) writeFileSync(values.json, `${JSON.stringify({ demo, budgets: BUDGETS, ...report }, null, 2)}\n`);
  console.log(`Route budgets (${demo ? "demo build" : "build with real accounts"}):`);
  for (const result of report.results) {
    const counted = result.name.startsWith("demo build") || result.count ? String(result.value) : `${kb(result.value)} of ${kb(result.budget)}`;
    console.log(`  ${result.ok ? "ok  " : "FAIL"}  ${result.name}: ${counted}${result.detail ? ` (${result.detail})` : ""}`);
  }
  console.log("\nFirst load and dynamic chunks per route (gzip; dynamic: what the first load can still fetch through import()):");
  const rows = Object.entries(report.routes).sort(([a], [b]) => a.localeCompare(b));
  const width = Math.max(...rows.map(([route]) => route.length));
  for (const [route, stats] of rows) {
    console.log(`  ${route.padEnd(width)}  first load ${String(stats.chunks).padStart(3)} chunks ${kb(stats.total.gzip).padStart(9)}  dynamic ${String(stats.dynamic.chunks).padStart(3)} chunks ${kb(stats.dynamic.gzip).padStart(9)}`);
  }
  const failed = report.results.filter((result) => !result.ok);
  if (failed.length) {
    console.error(`${String(failed.length)} budget(s) exceeded. See docs/DECISIONS/0008-public-page-rendering.md.`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
