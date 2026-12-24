import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { tokens } from "@linkyo/tokens";
import { afterAll, describe, expect, it } from "vitest";

import {
  BOOKING_FLOW,
  BOOKING_PAGES,
  BOOKINGS_ROUTES,
  BUDGETS,
  DATE_LIBRARIES,
  dynamicChunks,
  FAILURE_REPORT_MARKERS,
  failureReportResults,
  FIRST_LOAD_RATCHETS,
  gzipSize,
  ISLAND_FORBIDDEN,
  LAUFBAHN_FORBIDDEN,
  LAUFBAHN_PAGE,
  PAGE_CODE_RATCHETS,
  RAW_BUDGETS,
  ratchetResults,
  readIsland,
  readPageScripts,
  readRoutes,
  readSiteHtml,
  SITE_HTML,
  siteHtmlResults,
  STEP_ISLANDS,
} from "../../scripts/check-route-budgets.mjs";

/**
 * scripts/check-route-budgets.mjs (programme phase G.1): the dynamic chunks a route's first load can fetch later are
 * read from Turbopack's loaders, which spell out their chunk lists, and followed to the end.
 */
describe("check-route-budgets: dynamic chunks", () => {
  const dist = mkdtempSync(path.join(tmpdir(), "linkyo-budgets-"));
  const chunks = path.join(dist, "static", "chunks");
  mkdirSync(chunks, { recursive: true });
  const write = (name: string, text: string) => {
    writeFileSync(path.join(chunks, name), text, "utf8");
    return path.join(chunks, name);
  };
  const entry = write("entry.js", 'e.v(t=>Promise.all(["static/chunks/lazy.js","static/chunks/shared.js"].map(t)))');
  const shared = write("shared.js", "export const shared = 1;");
  const lazy = write("lazy.js", 'e.v(t=>Promise.all(["static/chunks/deeper.js","static/chunks/entry.js","static/chunks/gone.js"].map(t)))');
  const deeper = write("deeper.js", "export const deeper = 1;");
  afterAll(() => rmSync(dist, { recursive: true, force: true }));
  const text = (file: string) => readFileSync(file, "utf8");

  it("follows the loaders to the end, leaving out the first load and chunks that are not in the build", () => {
    expect(dynamicChunks(dist, [entry], text)).toEqual([lazy, shared, deeper]);
  });

  it("does not count a chunk of the first load as dynamic", () => {
    expect(dynamicChunks(dist, [entry, shared], text)).toEqual([lazy, deeper]);
  });

  it("budgets Buchungen's four panes at 420 KB of first load each (plan B6)", () => {
    expect(BUDGETS.bookingsFirstLoad).toBe(420_000);
    expect(BOOKINGS_ROUTES).toEqual(["/[locale]/app/bookings", "/[locale]/app/bookings/services", "/[locale]/app/bookings/hours", "/[locale]/app/bookings/options"]);
  });

  it("ratchets Home, the heavy dashboard screens and sign-up, and the public page's page code", () => {
    expect(Object.keys(FIRST_LOAD_RATCHETS).sort()).toEqual(["/[locale]/app", "/[locale]/app/design", "/[locale]/app/editor", "/[locale]/app/media-kit", "/[locale]/app/settings", "/[locale]/signup"]);
    expect(Object.keys(PAGE_CODE_RATCHETS).sort()).toEqual(["/u/[username]"]);
    // ADR 0110: Home at most 0.6 KB over its first load before bookings (338,308 B, and 290 B of Chili Massage's page
    // work and 30 B of his clip stills named by their content, neither bookings, §24); the public page +0 B, under
    // its 35 KB. The example page (`/[locale]/p/[slug]`) is held to those 35 KB alone (ADR 0137).
    expect(FIRST_LOAD_RATCHETS["/[locale]/app"]).toBeLessThanOrEqual(338_308 + 290 + 30 + 600);
    for (const budget of Object.values(PAGE_CODE_RATCHETS)) expect(budget).toBeLessThan(BUDGETS.creatorPageCode);
  });

  // Review of B4 and B6: a kilobyte on a creator page or on Home stayed under the 35 KB and 350 KB caps, so nothing failed.
  it("fails a route that grows a kilobyte past its ratchet while it stays under its cap, and one the build lacks", () => {
    const at = (route: string, total: number, page: number) => [route, { total: { raw: 0, gzip: total }, page: { gzip: page } }] as const;
    const home = FIRST_LOAD_RATCHETS["/[locale]/app"] ?? 0;
    const profile = PAGE_CODE_RATCHETS["/u/[username]"] ?? 0;
    const routes = Object.fromEntries([...Object.entries(FIRST_LOAD_RATCHETS).map(([route, budget]) => at(route, budget, 0)), ...Object.keys(RAW_BUDGETS).map((route) => at(route, 0, 0)), at("/u/[username]", 0, profile)]);
    expect(ratchetResults(routes).filter((row) => !row.ok)).toEqual([]);
    expect(home + 1_000).toBeLessThan(BUDGETS.appFirstLoad);
    expect(profile + 1_000).toBeLessThan(BUDGETS.creatorPageCode);
    const grown = { ...routes, ...Object.fromEntries([at("/[locale]/app", home + 1_000, 0), at("/u/[username]", 0, profile + 1_000)]) };
    expect(ratchetResults(grown).filter((row) => !row.ok).map((row) => [row.name, row.value, row.budget])).toEqual([
      ["first load /[locale]/app (ratchet)", home + 1_000, home],
      ["page code /u/[username] (ratchet)", profile + 1_000, profile],
    ]);
    const { "/u/[username]": _gone, ...without } = routes;
    expect(ratchetResults(without).filter((row) => !row.ok)).toEqual([{ name: "page code /u/[username] (ratchet)", value: Number.NaN, budget: profile, ok: false, detail: "route missing from the build" }]);
  });

  // Programme H2.6: the report form's page weighed 1.09 MB before compression, 390 KB of it Zod.
  it("holds the first load of /melden to 750 KB uncompressed: to the byte, and a build without the page fails", () => {
    expect(RAW_BUDGETS["/[locale]/melden"]).toBeLessThanOrEqual(750_000);
    const rows = (raw?: number) => ratchetResults(raw === undefined ? {} : { "/[locale]/melden": { total: { raw, gzip: 1 }, page: { gzip: 1 } } }).filter((row) => row.name.includes("/melden"));
    const name = "first load /[locale]/melden (uncompressed)";
    expect(rows(750_000)).toEqual([{ name, value: 750_000, budget: 750_000, ok: true }]);
    expect(rows(750_001)).toEqual([{ name, value: 750_001, budget: 750_000, ok: false }]);
    expect(rows()).toEqual([{ name, value: Number.NaN, budget: 750_000, ok: false, detail: "route missing from the build" }]);
  });
});

/**
 * The Laufbahn page entry (programme phase L): every script the prerendered page names (script tags, preloads, the
 * flight data's chunk lists), at most 200 KB together, none carrying zod, the @linkyo/blocks barrel or the tokens.
 */
describe("check-route-budgets: the Laufbahn page's scripts", () => {
  const app = mkdtempSync(path.join(tmpdir(), "linkyo-laufbahn-budget-"));
  const chunks = path.join(app, ".next", "static", "chunks");
  mkdirSync(chunks, { recursive: true });
  mkdirSync(path.join(app, ".next", "server", "app", "de", "p"), { recursive: true });
  const write = (name: string, text: string) => writeFileSync(path.join(chunks, name), text, "utf8");
  write("main.js", "console.log('framework')");
  write("island.js", "export const island = 1;");
  write("lazy.js", "export const lazy = 2;");
  write("schemas.js", 'const a = "$ZodType"; const b = "w and h come together";');
  write("tokens.js", `export const tokens = { teal: { 50: "${tokens.color.teal["50"]}", 100: "${tokens.color.teal["100"]}" } };`);
  const html = (body: string) => writeFileSync(path.join(app, ".next", LAUFBAHN_PAGE.html), body, "utf8");
  afterAll(() => rmSync(app, { recursive: true, force: true }));

  it("budgets /de/p/jonas-brandt at 200 KB", () => {
    expect(LAUFBAHN_PAGE).toEqual({ route: "/de/p/jonas-brandt", html: "server/app/de/p/jonas-brandt.html" });
    expect(BUDGETS.laufbahnPageScripts).toBe(200_000);
  });

  it("counts the script tags, the preloads and the chunks the flight data names, each once, and leaves out the nomodule polyfills", () => {
    write("polyfills.js", "/* old browsers only */");
    html(
      '<script src="/_next/static/chunks/polyfills.js" noModule=""></script>' +
        '<script src="/_next/static/chunks/main.js" async></script><link rel="preload" as="script" href="/_next/static/chunks/island.js"/>' +
        '<script>self.__next_f.push([1,"2:I[1,[\\"/_next/static/chunks/island.js\\",\\"/_next/static/chunks/lazy.js\\"],\\"Island\\"]"])</script>' +
        '<script>(self.TURBOPACK=[]).push({"otherChunks":["static/chunks/main.js"]})</script>',
    );
    const read = readPageScripts(app, LAUFBAHN_PAGE.html);
    expect(read?.scripts.map((script) => script.file).sort()).toEqual(["static/chunks/island.js", "static/chunks/lazy.js", "static/chunks/main.js"]);
    expect(read?.scripts.every((script) => script.carries.length === 0)).toBe(true);
    const size = (name: string) => gzipSize(readFileSync(path.join(chunks, name)));
    expect(read?.gzip).toBe(size("main.js") + size("island.js") + size("lazy.js"));
  });

  it("names a chunk that carries zod, the @linkyo/blocks barrel or the tokens", () => {
    html('<script src="/_next/static/chunks/schemas.js"></script><script src="/_next/static/chunks/tokens.js"></script>');
    expect(readPageScripts(app, LAUFBAHN_PAGE.html)?.scripts.map((script) => [script.file, script.carries])).toEqual([
      ["static/chunks/schemas.js", ["zod", "the @linkyo/blocks barrel"]],
      ["static/chunks/tokens.js", ["the design tokens"]],
    ]);
  });

  // The generated values are two files (ADR 0137); the creator designs, 4 KB gzip, passed unseen under the 200 and 12 KB.
  it.each(["tokens.ts", "creator-tokens.ts"])("knows each generated file of @linkyo/tokens: %s", (name) => {
    const text = readFileSync(path.join(import.meta.dirname, "../../../../packages/tokens/src/generated", name), "utf8");
    for (const list of [LAUFBAHN_FORBIDDEN, ISLAND_FORBIDDEN]) expect(list.filter((entry) => entry.test(text)).map((entry) => entry.name)).toEqual(["the design tokens"]);
  });

  it("is null for a page that was not prerendered", () => {
    expect(readPageScripts(app, "server/app/de/p/nobody.html")).toBeNull();
  });
});

/** The website's prerendered HTML (programme phase D3): the home page and the page of the prices, 60 KB gzip each. */
describe("check-route-budgets: the website's HTML", () => {
  const app = mkdtempSync(path.join(tmpdir(), "linkyo-html-budget-"));
  mkdirSync(path.join(app, ".next", "server", "app", "de"), { recursive: true });
  const write = (html: string, body: string) => writeFileSync(path.join(app, ".next", html), body, "utf8");
  afterAll(() => rmSync(app, { recursive: true, force: true }));

  it("budgets /de and /de/preise at 60 KB each", () => {
    expect(SITE_HTML).toEqual([
      { route: "/de", html: "server/app/de.html" },
      { route: "/de/preise", html: "server/app/de/preise.html" },
    ]);
    expect(BUDGETS.siteHtml).toBe(60_000);
  });

  it("fails a page over its budget and one that was not prerendered, each by its name", () => {
    write("server/app/de.html", "<html></html>");
    expect(siteHtmlResults(readSiteHtml(app)).map(({ name, ok, detail }) => ({ name, ok, detail }))).toEqual([
      { name: "HTML /de", ok: true, detail: undefined },
      { name: "HTML /de/preise", ok: false, detail: "server/app/de/preise.html missing (not prerendered?)" },
    ]);
    // Bytes gzip cannot shorten: over 60,000 B whatever it does.
    write("server/app/de/preise.html", randomBytes(61_000).toString("latin1"));
    const [home, prices] = siteHtmlResults(readSiteHtml(app));
    expect(home?.ok).toBe(true);
    expect(prices).toMatchObject({ name: "HTML /de/preise", budget: 60_000, ok: false });
    expect(prices?.value).toBeGreaterThan(60_000);
  });
});

/**
 * The booking flow's island (ADR 0110 §19, plan B4 item 1): the chunks of the client entry of `/b/[key]`'s page, as its
 * client reference manifest lists them, at most 12 KB, none carrying zod, the @linkyo/blocks barrel or the tokens; the
 * layout's entry and the other entries of the manifest are not the island.
 */
describe("check-route-budgets: the booking flow's island", () => {
  const app = mkdtempSync(path.join(tmpdir(), "linkyo-island-budget-"));
  const chunks = path.join(app, ".next", "static", "chunks");
  mkdirSync(chunks, { recursive: true });
  mkdirSync(path.join(app, ".next", "server", "app", "b", "[key]"), { recursive: true });
  const write = (name: string, text: string) => writeFileSync(path.join(chunks, name), text, "utf8");
  write("island.js", "export const island = 1;");
  write("shared.js", "export const shared = 2;");
  write("layout.js", "export const layout = 3;");
  write("schemas.js", 'const a = "$ZodType";');
  const manifest = (entries: Record<string, string[]>) =>
    writeFileSync(
      path.join(app, ".next", "server", "app", "b", "[key]", "page_client-reference-manifest.js"),
      `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {}; globalThis.__RSC_MANIFEST[${JSON.stringify(BOOKING_FLOW.appPath)}] = ${JSON.stringify({ entryJSFiles: entries })};`,
      "utf8",
    );
  afterAll(() => rmSync(app, { recursive: true, force: true }));

  it("budgets /b/[key] at 35 KB of page code and 12 KB of island", () => {
    expect(BOOKING_FLOW).toEqual({ route: "/b/[key]", appPath: "/b/[key]/page", entry: "/src/app/b/[key]/page" });
    expect(BUDGETS.bookingPageCode).toBe(35_000);
    expect(BUDGETS.bookingIsland).toBe(12_000);
  });

  it("counts the page entry's chunks once each, not the layout's", () => {
    manifest({
      "[project]/apps/web/src/app/b/[key]/layout": ["static/chunks/layout.js"],
      "[project]/apps/web/src/app/b/[key]/page": ["static/chunks/shared.js", "static/chunks/island.js", "static/chunks/shared.js", "static/css/flow.css"],
    });
    const read = readIsland(app);
    expect(read?.scripts.map((script) => script.file)).toEqual(["static/chunks/shared.js", "static/chunks/island.js"]);
    const size = (name: string) => gzipSize(readFileSync(path.join(chunks, name)));
    expect(read?.gzip).toBe(size("shared.js") + size("island.js"));
    expect(read?.scripts.every((script) => script.carries.length === 0)).toBe(true);
  });

  it("names a chunk that carries zod, and is null without the page's entry", () => {
    manifest({ "[project]/apps/web/src/app/b/[key]/page": ["static/chunks/schemas.js"] });
    expect(readIsland(app)?.scripts.map((script) => [script.file, script.carries])).toEqual([["static/chunks/schemas.js", ["zod"]]]);
    manifest({ "[project]/apps/web/src/app/b/[key]/layout": ["static/chunks/layout.js"] });
    expect(readIsland(app)).toBeNull();
  });

  /**
   * Each step loads its own island (island/steps.tsx, review of B4 and B6): the page's entry and that island are what
   * the step's page loads before any tap, budgeted per step; what the page can load later through `import()` is read
   * to the end and must carry no zod, no blocks barrel and no date library (the tokens may come with the kit's
   * `Calendar`, on a tap).
   */
  describe("with step islands of their own", () => {
    const dynamicManifest = (entries: Record<string, { id: number; files: string[] }>) => {
      const folder = path.join(app, ".next", "server", "app", "b", "[key]", "page");
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, "react-loadable-manifest.json"), JSON.stringify(entries), "utf8");
    };
    const teal = [tokens.color.teal["50"], tokens.color.teal["100"]].map((value) => JSON.stringify(value)).join(",");
    write("entry.js", 'e.v(t=>Promise.all(["static/chunks/times.js"].map(t)));e.v(t=>Promise.all(["static/chunks/details.js"].map(t)))');
    write("times.js", 'x("data-booking-strip");e.v(t=>Promise.all(["static/chunks/grid.js","static/chunks/kit.js"].map(t)))');
    write("details.js", 'x("data-booking-success")');
    write("grid.js", `const look = [${teal}];`);
    write("kit.js", 'const dt = { isLuxonDateTime: true };');
    const size = (name: string) => gzipSize(readFileSync(path.join(chunks, name)));

    it("budgets the entry and each step's island before any tap, and reads what can come later", () => {
      manifest({ "[project]/apps/web/src/app/b/[key]/page": ["static/chunks/entry.js"] });
      dynamicManifest({ "7": { id: 7, files: ["static/chunks/grid.js", "static/chunks/kit.js"] }, "8": { id: 8, files: ["static/chunks/times.js"] }, "9": { id: 9, files: ["static/chunks/details.js"] } });
      const read = readIsland(app);
      expect(STEP_ISLANDS.map((island) => [island.step, island.marker])).toEqual([
        ["step 2", "data-booking-strip"],
        ["step 3", "data-booking-success"],
      ]);
      expect(read?.steps.map((step) => [step.step, step.scripts.map((script) => script.file), step.gzip])).toEqual([
        ["step 2", ["static/chunks/times.js"], size("entry.js") + size("times.js")],
        ["step 3", ["static/chunks/details.js"], size("entry.js") + size("details.js")],
      ]);
      expect(read?.gzip).toBe(Math.max(size("entry.js") + size("times.js"), size("entry.js") + size("details.js")));
      // The month grid's tokens are allowed there; a date library is not.
      expect(read?.later.map((script) => [script.file, script.carries])).toEqual([
        ["static/chunks/grid.js", []],
        ["static/chunks/kit.js", ["a date library"]],
      ]);
    });

    it("names the tokens or a date library in what loads before a tap, and finds no step on a page without them", () => {
      write("entry.js", `const look = [${teal}]; const m = { _isAMomentObject: true };`);
      dynamicManifest({});
      const read = readIsland(app);
      expect(read?.scripts.map((script) => [script.file, script.carries])).toEqual([["static/chunks/entry.js", ["the design tokens", "a date library"]]]);
      expect(read?.steps).toEqual([]);
      expect(read?.gzip).toBe(size("entry.js"));
      expect(DATE_LIBRARIES).toEqual(["_isAMomentObject", "$isDayjsObject", "isLuxonDateTime", "Format string contains an unescaped latin alphabet character"]);
    });
  });
});

/**
 * The failure reports (ADR 0128): the island and the crash screens belong to the dashboard and the team area, and what
 * sends a report loads with the first failure only. Read over all first-load files, the framework's included: the pages
 * drawn without a layout (global-error.tsx) come with every route.
 */
describe("check-route-budgets: the failure reports", () => {
  const app = mkdtempSync(path.join(tmpdir(), "linkyo-failure-budget-"));
  const dist = path.join(app, ".next");
  for (const folder of ["static/chunks", "diagnostics", "server"]) mkdirSync(path.join(dist, folder), { recursive: true });
  const write = (name: string, text: string) => writeFileSync(path.join(dist, name), text, "utf8");
  afterAll(() => rmSync(app, { recursive: true, force: true }));
  write("server/app-paths-manifest.json", "{}");
  write("static/chunks/plain.js", "export const plain = 1;");
  write("static/chunks/island.js", 'addEventListener("linkyo:crash",f);e.v(t=>Promise.all(["static/chunks/report.js"].map(t)))');
  write("static/chunks/report.js", 'fetch("/api/client-error")');
  const build = (framework: string[], routes: Record<string, string[]>) => {
    write("build-manifest.json", JSON.stringify({ rootMainFiles: framework.map((file) => `static/chunks/${file}`) }));
    write("diagnostics/route-bundle-stats.json", JSON.stringify(Object.entries(routes).map(([route, files]) => ({ route, firstLoadChunkPaths: [...framework, ...files].map((file) => `.next/static/chunks/${file}`) }))));
    return failureReportResults(readRoutes(app)).map((row) => [row.ok, row.value, row.budget, row.count, row.detail ?? null]);
  };

  it("lets the dashboard and the team area carry the crash event, and nobody the address before a failure", () => {
    expect(build(["plain.js"], { "/[locale]/app": ["island.js"], "/[locale]/app/orders/[id]": ["island.js"], "/[locale]/admin": ["island.js"], "/[locale]/admin/team": ["island.js"], "/u/[username]": ["plain.js"], "/[locale]": [] })).toEqual([
      [true, 0, 0, true, null],
      [true, 0, 0, true, null],
    ]);
  });

  it("names every other route that carries the crash event", () => {
    expect(build(["plain.js"], { "/[locale]/app": ["island.js"], "/u/[username]": ["island.js"], "/[locale]/apple": ["island.js"], "/[locale]": [] })).toEqual([
      [false, 2, 0, true, "/u/[username]: static/chunks/island.js; /[locale]/apple: static/chunks/island.js"],
      [true, 0, 0, true, null],
    ]);
  });

  it("names every route that loads what sends a report at once, the dashboard's own too", () => {
    expect(build(["plain.js"], { "/[locale]/app": ["island.js", "report.js"], "/b/[key]": ["report.js"] })).toEqual([
      [true, 0, 0, true, null],
      [false, 2, 0, true, "/[locale]/app: static/chunks/report.js; /b/[key]: static/chunks/report.js"],
    ]);
  });

  it("reads the framework's files too: what every route loads is on every route", () => {
    expect(build(["island.js"], { "/[locale]/app": ["plain.js"], "/u/[username]": ["plain.js"] })[0]).toEqual([false, 1, 0, true, "/u/[username]: static/chunks/island.js"]);
    expect(build(["report.js"], { "/[locale]/app": [], "/u/[username]": [] })[1]?.slice(0, 2)).toEqual([false, 2]);
  });

  it("looks for the very strings the code has, so a renamed event or address cannot pass unseen", () => {
    const source = (name: string) => readFileSync(path.join(import.meta.dirname, "../features/errors", name), "utf8");
    expect(FAILURE_REPORT_MARKERS).toEqual({ crash: "linkyo:crash", send: "/api/client-error" });
    expect(source("client-error/island.tsx")).toContain(`"${FAILURE_REPORT_MARKERS.crash}"`);
    expect(source("shell-screens.tsx")).toContain(`"${FAILURE_REPORT_MARKERS.crash}"`);
    expect(source("client-error/report.ts")).toContain(`"${FAILURE_REPORT_MARKERS.send}"`);
  });
});

/** The other visitor booking pages (plan B4 item 6): the examples' flows and the manage page, budgeted as the flow is. */
describe("check-route-budgets: the examples' flows and the manage page", () => {
  const app = mkdtempSync(path.join(tmpdir(), "linkyo-booking-pages-budget-"));
  const chunks = path.join(app, ".next", "static", "chunks");
  mkdirSync(chunks, { recursive: true });
  writeFileSync(path.join(chunks, "manage.js"), "export const manage = 1;", "utf8");
  writeFileSync(path.join(chunks, "example.js"), "export const example = 2;", "utf8");
  writeFileSync(path.join(chunks, "intl.js"), "export const intl = 3;", "utf8");
  for (const [appPath, file] of [
    ["/[locale]/termin/page", "manage.js"],
    ["/[locale]/p/[slug]/termin/page", "example.js"],
  ] as const) {
    const folder = path.join(app, ".next", "server", "app", ...appPath.split("/").filter(Boolean).slice(0, -1));
    mkdirSync(folder, { recursive: true });
    // The `[locale]` layout's chunk comes with each page's entry too; it is the layout's, not the page's island.
    const entries = { "[project]/apps/web/src/app/[locale]/layout": ["static/chunks/intl.js"], [`[project]/apps/web/src/app${appPath}`]: ["static/chunks/intl.js", `static/chunks/${file}`] };
    writeFileSync(path.join(folder, "page_client-reference-manifest.js"), `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {}; globalThis.__RSC_MANIFEST[${JSON.stringify(appPath)}] = ${JSON.stringify({ entryJSFiles: entries })};`, "utf8");
  }
  afterAll(() => rmSync(app, { recursive: true, force: true }));

  it("lists the flow, the examples' flows and the manage page; the flows' steps load islands of their own", () => {
    expect(BOOKING_PAGES.map((page) => [page.route, page.steps])).toEqual([
      ["/b/[key]", true],
      ["/[locale]/p/[slug]/termin", true],
      ["/[locale]/termin", false],
    ]);
    expect(BOOKING_PAGES[0]).toMatchObject(BOOKING_FLOW);
  });

  it("reads each page's own client entry, without its layout's chunks", () => {
    const [, example, manage] = BOOKING_PAGES;
    if (!example || !manage) throw new Error("missing page");
    expect(readIsland(app, manage)?.scripts.map((script) => script.file)).toEqual(["static/chunks/manage.js"]);
    expect(readIsland(app, example)?.scripts.map((script) => script.file)).toEqual(["static/chunks/example.js"]);
    expect(readIsland(app)).toBeNull();
  });
});
