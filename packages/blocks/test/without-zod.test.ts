import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import * as blocks from "../src";

/**
 * What the browser may take from this package without the schemas (ADR 0137). Zod is 45 to 90 KB gzip, so a page that
 * wants one list or one rule must not get it. Three things make that true, and each is held here: only the schema
 * files import Zod, no other file imports a schema file with values, and the package says that its modules do nothing
 * on their own (`"sideEffects": false`), so a name taken from `@linkyo/blocks` brings only the file that declares it.
 */
const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "src");
const files = readdirSync(SRC).filter((file) => file.endsWith(".ts"));
const read = (file: string) => readFileSync(path.join(SRC, file), "utf8");
/** The specifiers a file loads with values (`import type` and `export type` are gone after compiling). */
const loads = (file: string) => [...read(file).matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from "([^"]+)";/gm)].map((match) => match[1] ?? "");
/** The files that hold schemas, and the package's root, which hands everything on. */
const SCHEMAS = ["ai-plan.ts", "schema.ts"];

describe("the package without its schemas (ADR 0137)", () => {
  it("only the schema files import Zod", () => {
    expect(files.filter((file) => loads(file).some((specifier) => specifier === "zod" || specifier.startsWith("zod/")))).toEqual(SCHEMAS);
  });

  it("no rule file loads a schema file", () => {
    const wrong = files.filter((file) => ![...SCHEMAS, "index.ts"].includes(file) && loads(file).some((specifier) => SCHEMAS.includes(`${path.basename(specifier)}.ts`)));
    expect(wrong).toEqual([]);
  });

  it("the rules load nothing at all", () => {
    expect(loads("rules.ts")).toEqual([]);
  });

  it("the package says that its modules have no side effects", () => {
    const manifest = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { sideEffects?: unknown };
    expect(manifest.sideEffects).toBe(false);
  });

  it("the schema file declares nothing a page could want without a schema", () => {
    // Whatever stands here and is no schema would bring Zod into the page that takes it.
    const declared = [...read("schema.ts").matchAll(/^export (?:const|function|class) (\w+)/gm)].map((match) => match[1] ?? "");
    expect(declared.length).toBeGreaterThan(5);
    expect(declared.filter((name) => !name.endsWith("Schema"))).toEqual([]);
  });

  it("every name is still there from the package's root", () => {
    expect(blocks.LINK_ICONS).toHaveLength(32);
    expect(blocks.isBlockActive).toBe(blocks.blockActive);
    expect(blocks.hasAiContent({ profile: { aiFields: ["bio"] }, blocks: [] } as unknown as blocks.Page)).toBe(true);
    for (const list of [blocks.APP_STORES, blocks.APP_PRICING, blocks.VIDEO_PLAYBACK, blocks.CODE_LANGS, blocks.CONTACT_KINDS, blocks.BLOCK_ORIGINS, blocks.AI_PROFILE_FIELDS]) expect(list.length).toBeGreaterThan(2);
    expect([blocks.SEARCH_TITLE_MAX, blocks.SEARCH_DESCRIPTION_MAX, blocks.DISPLAY_NAME_MAX]).toEqual([60, 160, 60]);
  });

  it("the schema and the browser hold a name to the same length", () => {
    const name = blocks.profileSchema.shape.displayName;
    expect(name.safeParse("a".repeat(blocks.DISPLAY_NAME_MAX)).success).toBe(true);
    expect(name.safeParse("a".repeat(blocks.DISPLAY_NAME_MAX + 1)).success).toBe(false);
  });
});
