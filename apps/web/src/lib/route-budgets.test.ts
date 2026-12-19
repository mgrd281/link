import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { dynamicChunks, FIRST_LOAD_RATCHETS } from "../../scripts/check-route-budgets.mjs";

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
