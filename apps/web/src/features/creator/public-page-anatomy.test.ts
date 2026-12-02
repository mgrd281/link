import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/*
 * public_page() is the one function visitors' pages are read through, and several features replace it, each copying
 * the newest body and adding its own part (PLAN I-2: media_kit → drafts → hero → email-list → payments → bookings).
 * A replacement that copied an older body would quietly drop what landed in between. This test reads the newest
 * definition, by file name order (PLAN §4.2 rule 2), and checks that the part of every landed feature is still in it.
 *
 * Each feature that replaces public_page() appends its own line to ANATOMY, in landing order.
 */

/** supabase/migrations, in the order Supabase applies them (file name order). */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(path.join(MIGRATIONS, file), "utf8") }));

/** The newest definition of public.public_page(: from its `create … function` to the end of its body. */
function newestPublicPage(): { file: string; body: string } {
  const start = /create\s+(?:or\s+replace\s+)?function\s+public\.public_page\(/gi;
  for (const { file, sql } of [...migrations].reverse()) {
    const last = [...sql.matchAll(start)].at(-1);
    if (last?.index === undefined) continue;
    const open = sql.indexOf("$$", last.index);
    const close = sql.indexOf("$$", open + 2);
    return { file, body: sql.slice(last.index, close + 2) };
  }
  throw new Error("no migration defines public.public_page(");
}

/** One line per landed feature: the migration that brought it and the text its part leaves in the body. */
const ANATOMY: readonly { feature: string; since: string; markers: readonly string[] }[] = [
  { feature: "public pages: only blocks that are on and in their schedule", since: "20261123100000_public_pages.sql", markers: ["public.block_is_public(e.block, now())"] },
  { feature: "review fixes: the legal notice only when complete", since: "20261123100400_review_fixes.sql", markers: ["public.legal_is_complete(s.legal)"] },
  { feature: "reports: the team's unpublish and hide_block", since: "20261128100000_reports.sql", markers: ["d.action = 'unpublish'", "d.block_id = e.block ->> 'id'"] },
  { feature: "media kit (ADR 0095): the kit only while it is public", since: "20261201100000_media_kit.sql", markers: ["'{profile,mediaKit,on}'", "d.block_id = 'profile.mediaKit'"] },
  { feature: "drafts (ADR 0098): visitors see the published copy", since: "20261204100000_manual_publishing.sql", markers: ["shown_page(", "site_releases"] },
];

describe("the newest public_page() keeps every landed feature (PLAN I-2)", () => {
  const newest = newestPublicPage();

  it("is defined by a migration no older than the last feature that replaced it", () => {
    const last = ANATOMY.at(-1);
    expect(last).toBeDefined();
    expect(newest.file >= (last?.since ?? ""), newest.file).toBe(true);
    for (const { since } of ANATOMY) expect(migrations.some(({ file }) => file === since), since).toBe(true);
  });

  it.each(ANATOMY)("$feature", ({ markers }) => {
    for (const marker of markers) expect(newest.body, `${newest.file} lacks ${marker}`).toContain(marker);
  });

  it("keeps its signature, security definer and search path (the generated types do not move)", () => {
    expect(newest.body).toMatch(/^create or replace function public\.public_page\(handle text\) returns jsonb\nlanguage sql stable security definer set search_path = '' as \$\$/);
  });
});
