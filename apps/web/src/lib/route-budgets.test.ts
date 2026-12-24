import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import { tokens } from "@linkyo/tokens";
import { afterAll, describe, expect, it } from "vitest";

import {
  BOOKING_FLOW,
  BOOKING_PAGES,
  BOOKINGS_ROUTES,
  BUDGETS,
  CREATOR_SHEET,
  DATE_LIBRARIES,
  dynamicChunks,
  FAILURE_REPORT_MARKERS,
  failureReportResults,
  FIRST_LOAD_BUDGETS,
  FIRST_LOAD_RATCHETS,
  firstLoadResults,
  gzipSize,
  ISLAND_FORBIDDEN,
  LAUFBAHN_FORBIDDEN,
  LAUFBAHN_PAGE,
  PAGE_CODE_RATCHETS,
  RAW_BUDGETS,
  readIsland,
  readPageScripts,
  readRoutes,
  readSiteHtml,
  readStyles,
  rowLine,
  SITE_HTML,
  siteHtmlResults,
  STEP_ISLANDS,
  STYLE_PAGES,
  styleResults,
  zodResults,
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

});

/** The first loads and their limits (programme phases G.1, H1 and H2.6, plan B6): one row per route and limit. */
describe("check-route-budgets: the first loads", () => {
  const SIGN_IN = ["/[locale]/signup", "/[locale]/login"];
  const EDITORS = ["/[locale]/app/editor", "/[locale]/app/design", "/[locale]/app/settings", "/[locale]/app/media-kit"];
  /** Every route with a limit or a ratchet, each exactly at the smallest number it is held to. */
  const full = () => {
    const routes: Record<string, { total: { raw: number; gzip: number }; page: { gzip: number } }> = {};
    for (const route of [FIRST_LOAD_BUDGETS, FIRST_LOAD_RATCHETS, PAGE_CODE_RATCHETS, RAW_BUDGETS].flatMap((limits) => Object.keys(limits))) {
      const gzip = Math.min(FIRST_LOAD_BUDGETS[route] ?? Number.POSITIVE_INFINITY, FIRST_LOAD_RATCHETS[route] ?? Number.POSITIVE_INFINITY);
      routes[route] = { total: { raw: RAW_BUDGETS[route] ?? 0, gzip: Number.isFinite(gzip) ? gzip : 0 }, page: { gzip: PAGE_CODE_RATCHETS[route] ?? 0 } };
    }
    return routes;
  };
  const failed = (routes: ReturnType<typeof full>) => firstLoadResults(routes).filter((row) => !row.ok);

  it("sign-up and login at 200 KB, the heavy screens and Buchungen's panes at 420 KB, Home at 350 KB", () => {
    expect(FIRST_LOAD_BUDGETS).toEqual({
      ...Object.fromEntries(SIGN_IN.map((route) => [route, 200_000])),
      "/[locale]/app": 350_000,
      ...Object.fromEntries([...EDITORS, ...BOOKINGS_ROUTES].map((route) => [route, 420_000])),
    });
    expect(BOOKINGS_ROUTES).toEqual(["/[locale]/app/bookings", "/[locale]/app/bookings/services", "/[locale]/app/bookings/hours", "/[locale]/app/bookings/options"]);
  });

  it("no ratchet lies above the limit of its route, where it would never speak", () => {
    expect(Object.keys(FIRST_LOAD_RATCHETS).sort()).toEqual(["/[locale]/admin", "/[locale]/admin/customers", "/[locale]/app", ...[...EDITORS].sort(), "/[locale]/login", "/[locale]/signup", "/[locale]/templates"]);
    for (const [route, ratchet] of Object.entries(FIRST_LOAD_RATCHETS)) expect(ratchet, route).toBeLessThanOrEqual(FIRST_LOAD_BUDGETS[route] ?? Number.POSITIVE_INFINITY);
    // ADR 0110: bookings cost the public page nothing. The example page is held to the 35 KB of every creator page alone.
    expect(Object.keys(PAGE_CODE_RATCHETS)).toEqual(["/u/[username]"]);
    for (const ratchet of Object.values(PAGE_CODE_RATCHETS)) expect(ratchet).toBeLessThan(BUDGETS.creatorPageCode);
  });

  it("holds the team's overview and lists before compression, and the report form at the programme's 750 KB", () => {
    const team = ["", "/activity", "/bookings", "/creators", "/customers", "/orders", "/reports", "/team", "/templates"].map((page) => `/[locale]/admin${page}`);
    expect(Object.keys(RAW_BUDGETS).sort()).toEqual([...team, "/[locale]/melden"].sort());
    expect(RAW_BUDGETS["/[locale]/melden"]).toBeLessThanOrEqual(750_000);
  });

  it("passes every route at its limit to the byte, and fails each limit one byte above it", () => {
    expect(failed(full())).toEqual([]);
    for (const [limits, name, grow] of [
      [FIRST_LOAD_BUDGETS, "first load @", (total: number) => ({ total: { raw: 0, gzip: total }, page: { gzip: 0 } })],
      [FIRST_LOAD_RATCHETS, "first load @ (ratchet)", (total: number) => ({ total: { raw: 0, gzip: total }, page: { gzip: 0 } })],
      [PAGE_CODE_RATCHETS, "page code @ (ratchet)", (code: number) => ({ total: { raw: 0, gzip: 0 }, page: { gzip: code } })],
      [RAW_BUDGETS, "first load @ (uncompressed)", (raw: number) => ({ total: { raw, gzip: 0 }, page: { gzip: 0 } })],
    ] as const) {
      for (const [route, budget] of Object.entries(limits)) {
        expect(failed({ ...full(), [route]: grow(budget + 1) })).toContainEqual({ name: name.replace("@", route), value: budget + 1, budget, ok: false });
      }
    }
  });

  it("prints a limit missed by a few bytes to the byte, where both sides would round to the same", () => {
    const row = { name: "first load /[locale]/app (ratchet)", budget: 306_100 };
    expect(rowLine({ ...row, value: 306_130, ok: false })).toBe("FAIL  first load /[locale]/app (ratchet): 306,130 B of 306,100 B, 30 B over");
    expect(rowLine({ ...row, value: 306_100, ok: true })).toBe("ok    first load /[locale]/app (ratchet): 306.1 KB of 306.1 KB");
    expect(rowLine({ ...row, value: Number.NaN, ok: false, detail: "route missing from the build" })).toBe("FAIL  first load /[locale]/app (ratchet): ? of 306.1 KB (route missing from the build)");
    expect(rowLine({ name: "routes", value: 2, budget: 0, ok: false, count: true, detail: "a; b" })).toBe("FAIL  routes: 2 (a; b)");
  });

  it("fails a route the build lacks, once for every limit it has", () => {
    const { "/[locale]/signup": _gone, ...without } = full();
    expect(failed(without)).toEqual([
      { name: "first load /[locale]/signup", value: Number.NaN, budget: FIRST_LOAD_BUDGETS["/[locale]/signup"], ok: false, detail: "route missing from the build" },
      { name: "first load /[locale]/signup (ratchet)", value: Number.NaN, budget: FIRST_LOAD_RATCHETS["/[locale]/signup"], ok: false, detail: "route missing from the build" },
    ]);
  });
});

/** Zod is in no first load (ADR 0137); a sheet that needs a schema brings it when it opens. */
describe("check-route-budgets: Zod", () => {
  const app = mkdtempSync(path.join(tmpdir(), "linkyo-zod-budget-"));
  const dist = path.join(app, ".next");
  for (const folder of ["static/chunks", "diagnostics", "server"]) mkdirSync(path.join(dist, folder), { recursive: true });
  const write = (name: string, text: string) => writeFileSync(path.join(dist, name), text, "utf8");
  afterAll(() => rmSync(app, { recursive: true, force: true }));
  write("server/app-paths-manifest.json", "{}");
  write("build-manifest.json", JSON.stringify({ rootMainFiles: ["static/chunks/main.js"] }));
  write("static/chunks/main.js", 'e.v(t=>Promise.all(["static/chunks/sheet.js"].map(t)))');
  write("static/chunks/form.js", "export const isEmail = 1;");
  write("static/chunks/sheet.js", 'const a = core.$constructor("$ZodType", () => {});');
  const build = (routes: Record<string, string[]>) => {
    write("diagnostics/route-bundle-stats.json", JSON.stringify(Object.entries(routes).map(([route, files]) => ({ route, firstLoadChunkPaths: ["main.js", ...files].map((file) => `.next/static/chunks/${file}`) }))));
    return zodResults(readRoutes(app));
  };

  it("may come later on any page, and in the first load of none", () => {
    const name = "routes whose first load carries zod";
    expect(build({ "/[locale]/app": ["form.js"], "/[locale]/melden": [] })).toEqual([{ name, value: 0, budget: 0, ok: true, count: true }]);
    expect(build({ "/[locale]/app": ["sheet.js"], "/[locale]/melden": ["form.js"], "/u/[username]": ["sheet.js"] })).toEqual([
      { name, value: 2, budget: 0, ok: false, count: true, detail: "/[locale]/app: static/chunks/sheet.js; /u/[username]: static/chunks/sheet.js" },
    ]);
  });

  it("is known by a word the library writes itself", () => {
    const core = readFileSync(path.join(path.dirname(createRequire(import.meta.url).resolve("zod/package.json")), "v4/core/schemas.js"), "utf8");
    expect(LAUFBAHN_FORBIDDEN.filter((entry) => entry.test(core)).map((entry) => entry.name)).toEqual(["zod"]);
  });
});

/** The style sheets of creator pages and of the booking flow (ADR 0137), read from each page's client reference manifest. */
describe("check-route-budgets: the style sheets", () => {
  const app = mkdtempSync(path.join(tmpdir(), "linkyo-css-budget-"));
  const chunks = path.join(app, ".next", "static", "chunks");
  mkdirSync(chunks, { recursive: true });
  afterAll(() => rmSync(app, { recursive: true, force: true }));
  const sheet = (name: string, text: string | Uint8Array) => {
    writeFileSync(path.join(chunks, name), text);
    return { path: `static/chunks/${name}`, inlined: false };
  };
  const manifest = (appPath: string, entries: Record<string, { path: string }[]>) => {
    const file = path.join(app, ".next", "server", "app", `${appPath}_client-reference-manifest.js`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {}; globalThis.__RSC_MANIFEST[${JSON.stringify(appPath)}] = ${JSON.stringify({ entryCSSFiles: entries })};`, "utf8");
  };
  const src = "[project]/apps/web/src/app";
  // Bytes brotli cannot shorten: their size is known.
  const own = sheet("creator.css", Buffer.concat([Buffer.from(`${CREATOR_SHEET}background:#fff}`), randomBytes(15_000)]));
  const faces = sheet("faces.css", ".a{}");

  it("budgets a creator's page, its projects and its media kit at 20 KB and the booking flow at 21 KB", () => {
    expect(STYLE_PAGES.map((page) => [page.route, page.budget])).toEqual([
      ["/u/[username]", 20_000],
      ["/u/[username]/[project]", 20_000],
      ["/u/[username]/media-kit", 20_000],
      ["/b/[key]", 21_000],
    ]);
  });

  it("counts every sheet once, the global error page's too, which every page is told to load, but not the global not-found page's", () => {
    const website = sheet("globals.css", randomBytes(9_000));
    manifest("/u/[username]/page", { [`${src}/u/[username]/layout`]: [own, faces], [`${src}/u/[username]/page`]: [own], [`${src}/global-not-found`]: [website] });
    manifest("/u/[username]/[project]/page", { [`${src}/u/[username]/layout`]: [own, faces], [`${src}/global-error`]: [website] });
    manifest("/b/[key]/page", {});
    const [page, project, kit, flow] = readStyles(app);
    expect(page?.files).toEqual([own.path, faces.path]);
    expect(page?.brotli).toBeGreaterThan(15_000);
    expect(page?.brotli).toBeLessThan(15_100);
    expect(project?.files).toEqual([own.path, faces.path, website.path]);
    // No manifest, and one that names no sheet: neither is a page of nought bytes.
    expect([kit?.brotli, flow?.brotli]).toEqual([null, null]);
    const name = (route: string, files: number) => `style sheets ${route} (brotli, ${String(files)} files)`;
    expect(styleResults(readStyles(app))).toEqual([
      { name: name("/u/[username]", 2), value: page?.brotli, budget: 20_000, ok: true },
      { name: name("/u/[username]/[project]", 3), value: project?.brotli, budget: 20_000, ok: false },
      { name: name("/u/[username]/media-kit", 0), value: Number.NaN, budget: 20_000, ok: false, detail: "no style sheet in the page's manifest" },
      { name: name("/b/[key]", 0), value: Number.NaN, budget: 21_000, ok: false, detail: "no style sheet in the page's manifest" },
    ]);
  });

  it("fails a page whose sheets are others than the creator's: it would only look light", () => {
    manifest("/u/[username]/page", { [`${src}/u/[username]/layout`]: [faces] });
    const [row] = styleResults(readStyles(app));
    expect(row).toMatchObject({ ok: false, budget: 20_000, detail: "the page does not load app/creator.css" });
    expect(row?.value).toBeLessThan(100);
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
