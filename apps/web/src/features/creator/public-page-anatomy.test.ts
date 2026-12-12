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

/** The newest definition of public.<name>(: from its `create … function` to the end of its body; null when none. */
function newestDefinition(name: string): { file: string; body: string } | null {
  const start = new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+public\\.${name}\\(`, "gi");
  for (const { file, sql } of [...migrations].reverse()) {
    const last = [...sql.matchAll(start)].at(-1);
    if (last?.index === undefined) continue;
    const open = sql.indexOf("$$", last.index);
    const close = sql.indexOf("$$", open + 2);
    return { file, body: sql.slice(last.index, close + 2) };
  }
  return null;
}

/** The newest definition of public.public_page(. */
function newestPublicPage(): { file: string; body: string } {
  const newest = newestDefinition("public_page");
  if (!newest) throw new Error("no migration defines public.public_page(");
  return newest;
}

/** One line per landed feature: the migration that brought it and the text its part leaves in the body. */
const ANATOMY: readonly { feature: string; since: string; markers: readonly string[] }[] = [
  { feature: "public pages: only blocks that are on and in their schedule", since: "20261123100000_public_pages.sql", markers: ["public.block_is_public(e.block, now())"] },
  { feature: "review fixes: the legal notice only when complete", since: "20261123100400_review_fixes.sql", markers: ["public.legal_is_complete(s.legal)"] },
  { feature: "reports: the team's unpublish and hide_block", since: "20261128100000_reports.sql", markers: ["d.action = 'unpublish'", "d.block_id = e.block ->> 'id'"] },
  { feature: "media kit (ADR 0095): the kit only while it is public", since: "20261201100000_media_kit.sql", markers: ["'{profile,mediaKit,on}'", "d.block_id = 'profile.mediaKit'"] },
  { feature: "drafts (ADR 0098): visitors see the published copy", since: "20261204100000_manual_publishing.sql", markers: ["shown_page(", "site_releases"] },
  { feature: "hide credit (ADR 0121): only Pro, decided at the read", since: "20261212100100_hide_credit.sql", markers: ["public.has_pro(p.id)", "hideCredit"] },
  { feature: "page languages (ADR 0124): translations only of the blocks it hands out", since: "20261212150000_page_languages.sql", markers: ["public.shown_translations(("] },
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

/*
 * Drafts × past-events (ADR 0098, PLAN §9.2): pages_due_refresh() schedules the refresh of pages with past events, so
 * it must read what visitors see, the published copy while manual publishing is on, never the working copy alone.
 * past-events (20261203100000_past_events.sql) brings the function and drafts (20261204100000_manual_publishing.sql)
 * replaces it that way. Every later replacement copies the newest body and keeps both parts.
 */
describe("the newest pages_due_refresh() reads the published copy (drafts × past-events)", () => {
  const newest = newestDefinition("pages_due_refresh");

  it("is defined by drafts' migration or a later one", () => {
    expect(newest?.file ?? "", "no migration replaces pages_due_refresh( after past-events").not.toBe("");
    expect((newest?.file ?? "") >= "20261204100000_manual_publishing.sql", newest?.file).toBe(true);
  });

  it("reads public.shown_page(s.page, r.page) through a left join on site_releases", () => {
    const body = newest?.body ?? "";
    expect(body, `${newest?.file}: pages_due_refresh() reads the working copy, not shown_page`).toContain("public.shown_page(s.page, r.page)");
    expect(body).toMatch(/left\s+join\s+public\.site_releases\s+r\s+on\s+r\.profile_id\s*=\s*s\.profile_id/i);
    expect(body, "the blocks it checks are the shown ones, never s.page's").not.toMatch(/s\.page\s*->\s*'blocks'/);
  });

  it("keeps past-events' part: the window, the cursor and the block rule", () => {
    for (const marker of ["public.block_turns_between(e.block, since, until)", "until - since <= interval '7 days'", "p.username::text > coalesce(after, '')", "limit 1000"]) {
      expect(newest?.body, `${newest?.file} lacks ${marker}`).toContain(marker);
    }
  });

  it("keeps the tour dates' part: a page whose synced show ended at its venue in the window (ADR 0104)", () => {
    expect((newest?.file ?? "") >= "20261210100000_feed_show_zones.sql", newest?.file).toBe(true);
    expect(newest?.body, `${newest?.file} lacks the synced shows`).toContain("public.feeds_turn_between(p.id, v.page, since, until)");
  });

  it("finds the newest definition (the probe would pass on nothing)", () => {
    const named = migrations.filter(({ sql }) => /function\s+public\.pages_due_refresh\(/i.test(sql)).map(({ file }) => file);
    expect(named).toContain("20261210100000_feed_show_zones.sql");
    expect(named[0]).toBe("20261203100000_past_events.sql");
    expect(newest?.file ?? null).toBe(named.at(-1) ?? null);
  });
});
