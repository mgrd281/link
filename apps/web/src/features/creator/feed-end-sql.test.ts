import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { EARLIEST_END_HOURS, feedShowEnd, VENUE_ZONE_PATTERN } from "@linkyo/blocks/event-feeds";
import { EVENT_END_HOURS } from "@linkyo/blocks/events";
import { describe, expect, it } from "vitest";

/**
 * When a synced show has ended is one rule in two places (ADR 0104, "a show's own time zone"): `feedShowEnd` in
 * packages/blocks/src/event-feeds.ts, which every rendering of a page applies, and `public.feed_show_end` in SQL, which
 * the daily refresh uses (through feeds_turn_between) to find the pages whose cached copy lost a show. Both take local
 * midnight after the date at the venue, clamp it to [event_day_end − (EVENT_END_HOURS − EARLIEST_END_HOURS) h,
 * event_day_end], and trust only zones of VENUE_ZONE_PATTERN's shape. This test reads the newest migration that defines
 * each function (file name order, as Supabase applies them), and runs the pgTAP file's literal cases through
 * feedShowEnd, so the two sides are held to the same instants. It fails when they drift apart.
 */

/** supabase/migrations, in the order Supabase applies them (file name order). */
const ROOT = path.resolve(import.meta.dirname, "../../../../..");
const MIGRATIONS = path.join(ROOT, "supabase/migrations");
const CASES_FILE = path.join(ROOT, "supabase/tests/feed_show_zones.test.sql");

const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(path.join(MIGRATIONS, file), "utf8") }));

/** A `create [or replace] function public.<name>(` at the start of a line (not in a comment or a string). */
const defines = (name: string) =>
  new RegExp(String.raw`^\s*create\s+(?:or\s+replace\s+)?function\s+public\.${name}\s*\(`, "gim");

/** The newest definition of public.<name>, and its body (between its `$$` quotes). */
function newestDefinition(name: string): { file: string; body: string } {
  for (const { file, sql } of [...migrations].reverse()) {
    const last = [...sql.matchAll(defines(name))].at(-1);
    if (last?.index === undefined) continue;
    const open = sql.indexOf("$$", last.index);
    const close = sql.indexOf("$$", open + 2);
    if (open < 0 || close < 0) throw new Error(`${file}: public.${name} has no $$-quoted body`);
    return { file, body: sql.slice(open + 2, close) };
  }
  throw new Error(`no migration defines public.${name}`);
}

/**
 * The pgTAP file's literal cases: the rows between `-- literal cases: begin` and `-- literal cases: end` (each row
 * ends in `,`, the last one in `;`), and how many lines there start a row (`('`), so a row this parser cannot read
 * fails the test instead of being skipped.
 */
function literalCases(): { cases: { day: string; zone: string; instant: string }[]; rowLines: number } {
  const sql = readFileSync(CASES_FILE, "utf8");
  const begin = sql.indexOf("-- literal cases: begin");
  const end = sql.indexOf("-- literal cases: end");
  if (begin < 0 || end < begin)
    throw new Error("feed_show_zones.test.sql has no literal cases between its markers");
  const block = sql.slice(begin, end);
  const rows = [
    ...block.matchAll(
      /^\s*\('(\d{4}-\d{2}-\d{2})', '([^']+)', '(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\+00'\)[,;]?\s*$/gm,
    ),
  ];
  return {
    cases: rows.map(([, day = "", zone = "", date = "", time = ""]) => ({
      day,
      zone,
      instant: `${date}T${time}.000Z`,
    })),
    rowLines: block.split("\n").filter((line) => line.trimStart().startsWith("('")).length,
  };
}

describe("a synced show's end in SQL mirrors feedShowEnd (ADR 0104)", () => {
  it("finds each newest definition by file name order, and nothing later defines them again", () => {
    for (const name of ["feed_show_end", "feeds_turn_between"]) {
      const { file } = newestDefinition(name);
      expect(file).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
      for (const migration of migrations.filter((later) => later.file > file))
        expect(defines(name).test(migration.sql), `${migration.file} redefines ${name}`).toBe(false);
    }
  });

  it("trusts the zones VENUE_ZONE_PATTERN trusts, up to 64 characters, and falls back to event_day_end", () => {
    const { file, body } = newestDefinition("feed_show_end");
    expect(body, `${file}: the zone pattern differs from VENUE_ZONE_PATTERN`).toContain(
      `zone !~ '${VENUE_ZONE_PATTERN}'`,
    );
    expect(body, file).toContain("char_length(zone) > 64");
    expect(body, file).toContain("public.event_day_end(day)");
    expect(body, `${file}: an unknown zone ends as a typed show`).toMatch(
      /exception\s+when\s+others\s+then\s+return\s+latest;/i,
    );
  });

  it("clamps to [event_day_end − 26 h, event_day_end], as EVENT_END_HOURS and EARLIEST_END_HOURS do", () => {
    expect(EVENT_END_HOURS - EARLIEST_END_HOURS).toBe(26);
    const { file, body } = newestDefinition("feed_show_end");
    expect(body, file).toContain(
      `greatest(latest - interval '${String(EVENT_END_HOURS - EARLIEST_END_HOURS)} hours', least(latest, local_end))`,
    );
    expect(body, `${file}: local midnight of the next day, on the venue's clock`).toContain(
      "((latest at time zone 'UTC')::date)::timestamp at time zone zone",
    );
  });

  it("asks only the days whose end can fall in the window: from since − 36 h to until − 10 h, each end once", () => {
    const { file, body } = newestDefinition("feeds_turn_between");
    expect(body, file).toContain(`(since at time zone 'UTC') - interval '${String(EVENT_END_HOURS)} hours'`);
    expect(body, file).toContain(
      `(until at time zone 'UTC') - interval '${String(EARLIEST_END_HOURS)} hours'`,
    );
    expect(body, file).toContain(
      "public.feed_show_end(i.item ->> 'date', i.item ->> 'timezone') as ends offset 0",
    );
    expect(body, file).toContain("e.ends >= since and e.ends < until");
    expect(body, `${file}: a feed the provider no longer knows is not shown`).toContain("f.status <> 'gone'");
    expect(body, file).toContain("public.page_names_feed(page, f.provider, f.external_id)");
  });

  it("answers the pgTAP file's literal cases with the same instants", () => {
    const { cases, rowLines } = literalCases();
    expect(cases.length, "every row between the markers is read, the last one (ending in `;`) too").toBe(
      rowLines,
    );
    expect(cases.length).toBeGreaterThanOrEqual(20);
    // A midnight the Azores repeat (the later of the two), once the row before the closing `;`: read, so checked here too.
    expect(cases).toContainEqual({
      day: "2025-10-25",
      zone: "Atlantic/Azores",
      instant: "2025-10-26T01:00:00.000Z",
    });
    for (const { day, zone, instant } of cases) {
      // A named zone's rules can change in a newer time-zone database, so only past days are pinned; Etc/GMT never moves.
      expect(
        zone.startsWith("Etc/GMT") || day < "2026-01-01",
        `${day} ${zone}: a future day in a named zone`,
      ).toBe(true);
      const at = feedShowEnd({ date: day, timezone: zone });
      expect(at === null ? null : new Date(at).toISOString(), `${day} ${zone}`).toBe(instant);
    }
  });
});
