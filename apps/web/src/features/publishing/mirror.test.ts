import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Block, Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { LIVE_BLOCK_FIELDS, LIVE_PROFILE_KEYS, releaseCopy, SERVER_PROFILE_KEYS, shownPage } from "./release";

/*
 * release.ts mirrors the SQL helpers release_copy() and shown_page() (ADR 0098; skill linkyo-supabase, "Mirrored
 * numbers"). This test reads their newest definitions, by file name order (PLAN §4.2 rule 2), and compares the literal
 * key arrays and the hide rule with the lists in release.ts. Change both sides together.
 */

/** supabase/migrations, in the order Supabase applies them (file name order). */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(path.join(MIGRATIONS, file), "utf8") }));

/** The newest definition of a function: from its `create … function` to the end of its body. */
function newestDefinition(name: string): { file: string; body: string } {
  const start = new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+public\.${name}\(`, "gi");
  for (const { file, sql } of [...migrations].reverse()) {
    const last = [...sql.matchAll(start)].at(-1);
    if (last?.index === undefined) continue;
    const open = sql.indexOf("$$", last.index);
    const close = sql.indexOf("$$", open + 2);
    return { file, body: sql.slice(last.index, close + 2) };
  }
  throw new Error(`no migration defines public.${name}`);
}

/** Every `array['a', 'b']` literal of a body, in order. */
const arraysOf = (body: string): string[][] => [...body.matchAll(/array\[([^\]]*)\]/g)].map((match) => [...(match[1] ?? "").matchAll(/'([^']*)'/g)].map((value) => value[1] ?? ""));

const quoted = (values: readonly string[]): string => values.map((value) => `'${value}'`).join(", ");

const releaseCopySql = newestDefinition("release_copy");
const shownPageSql = newestDefinition("shown_page");
const blockTypes = Object.keys(LIVE_BLOCK_FIELDS) as (keyof typeof LIVE_BLOCK_FIELDS)[];

describe("release_copy() mirrors releaseCopy()", () => {
  it("drops exactly LIVE_PROFILE_KEYS from the profile", () => {
    expect(arraysOf(releaseCopySql.body)).toEqual([[...LIVE_PROFILE_KEYS]]);
    expect(releaseCopySql.body).toContain(`(page -> 'profile') - array[${quoted(LIVE_PROFILE_KEYS)}]`);
  });

  it("leaves a page alone whose profile is not an object", () => {
    expect(releaseCopySql.body).toContain("case when jsonb_typeof(page -> 'profile') = 'object'");
  });
});

describe("shown_page() mirrors shownPage()", () => {
  it("takes LIVE_PROFILE_KEYS and SERVER_PROFILE_KEYS from the working profile", () => {
    expect(shownPageSql.body).toContain(`unnest(array[${quoted([...LIVE_PROFILE_KEYS, ...SERVER_PROFILE_KEYS])}]) as k (key)`);
  });

  it("takes LIVE_BLOCK_FIELDS from the working block of the same id, only between blocks of that type", () => {
    for (const type of blockTypes) {
      const fields = LIVE_BLOCK_FIELDS[type];
      expect(shownPageSql.body).toContain(`r.block ->> 'type' = '${type}' and w.block ->> 'type' = '${type}'`);
      expect(shownPageSql.body).toContain(`(r.block - array[${quoted(fields)}])`);
      expect(shownPageSql.body).toContain(`unnest(array[${quoted(fields)}]) as f (key)`);
    }
    const typesInSql = [...shownPageSql.body.matchAll(/r\.block ->> 'type' = '([^']+)'/g)].map((match) => match[1]);
    expect(typesInSql).toEqual(blockTypes);
  });

  it("has no other key list than these", () => {
    expect(arraysOf(shownPageSql.body)).toEqual([[...LIVE_PROFILE_KEYS, ...SERVER_PROFILE_KEYS], ...blockTypes.flatMap((type) => [[...LIVE_BLOCK_FIELDS[type]], [...LIVE_BLOCK_FIELDS[type]]])]);
  });

  it("hides a published block whose working block is switched off (hide wins), and never shows one", () => {
    expect(shownPageSql.body).toContain(`case when w.block ->> 'visible' = 'false' then '{"visible": false}'::jsonb else '{}'::jsonb end`);
    expect(shownPageSql.body.match(/'visible'/g)).toHaveLength(1);
    const profile = { username: "mila", displayName: "Mila", bio: "", avatar: { src: "", alt: "" }, locale: "de" } as Page["profile"];
    const block = (id: string, visible: boolean): Block => ({ id, type: "text", text: id, visible, highlight: false });
    const release = { page: { profile, blocks: [block("a", true), block("b", false), block("c", true)] } };
    const working: Page = { profile, blocks: [block("a", false), block("b", true), block("x", false)] };
    expect(shownPage(working, release).blocks.map((shown) => [shown.id, shown.visible])).toEqual([
      ["a", false],
      ["b", false],
      ["c", true],
    ]);
  });

  it("matches blocks by a non-empty id, the first working block of each id, and answers the working page without a release", () => {
    expect(shownPageSql.body).toContain("coalesce(r.block ->> 'id', '') <> '' and x.block ->> 'id' = r.block ->> 'id'");
    expect(shownPageSql.body).toMatch(/x\.block ->> 'id' = r\.block ->> 'id'\s+limit 1/);
    expect(shownPageSql.body).toContain("case when release is null then working else");
    const page: Page = { profile: { username: "mila", displayName: "Mila", visibility: { paused: true } } as Page["profile"], blocks: [] };
    expect(shownPage(page, undefined)).toBe(page);
    expect(releaseCopy(page).profile).toEqual({ username: "mila", displayName: "Mila" });
  });

  it("names release.ts as its mirror", () => {
    const file = migrations.find((migration) => migration.file === shownPageSql.file)?.sql ?? "";
    expect(file).toContain("apps/web/src/features/publishing/release.ts");
  });
});
