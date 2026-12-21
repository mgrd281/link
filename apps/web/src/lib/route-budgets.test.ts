import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { tokens } from "@linkyo/tokens";
import { afterAll, describe, expect, it } from "vitest";

import { BOOKING_FLOW, BOOKING_PAGES, BOOKINGS_ROUTES, BUDGETS, dynamicChunks, FIRST_LOAD_RATCHETS, gzipSize, LAUFBAHN_PAGE, readIsland, readPageScripts } from "../../scripts/check-route-budgets.mjs";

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

  it("ratchets the heavy dashboard screens and sign-up", () => {
    expect(Object.keys(FIRST_LOAD_RATCHETS).sort()).toEqual(["/[locale]/app/design", "/[locale]/app/editor", "/[locale]/app/media-kit", "/[locale]/app/settings", "/[locale]/signup"]);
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

  it("is null for a page that was not prerendered", () => {
    expect(readPageScripts(app, "server/app/de/p/nobody.html")).toBeNull();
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

  it("lists the flow, the examples' flows and the manage page", () => {
    expect(BOOKING_PAGES.map((page) => page.route)).toEqual(["/b/[key]", "/[locale]/p/[slug]/termin", "/[locale]/termin"]);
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
