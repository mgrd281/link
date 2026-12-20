import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { tokens } from "@linkyo/tokens";
import { afterAll, describe, expect, it } from "vitest";

import { BUDGETS, dynamicChunks, FIRST_LOAD_RATCHETS, gzipSize, LAUFBAHN_PAGE, readPageScripts } from "../../scripts/check-route-budgets.mjs";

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
