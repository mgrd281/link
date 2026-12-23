import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { NO_IMAGE, pageSchema } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { creatorFooterLinks } from "@/features/directions/shared/footer-links";
import { pageUrl } from "@/lib/page-url";

import { urlFromInput } from "./form";
import { pageFromInput } from "./page-input";
import { SAMPLES } from "./sample";
import { BOOKINGS_LABEL, BOOKINGS_TARGET, DECISIONS, dueAt, GROUNDS, isBookingReport, LIMITS, MEDIA_KIT_LABEL, MEDIA_KIT_TARGET, overdue, PURGE_DAYS, REPORT_CATEGORIES, REPORT_SLA_HOURS } from "./types";

const migration = readFileSync(join(process.cwd(), "../../supabase/migrations/20261128100000_reports.sql"), "utf8");
const kitMigration = readFileSync(join(process.cwd(), "../../supabase/migrations/20261201100000_media_kit.sql"), "utf8");
const quoted = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");

/** supabase/migrations, in the order Supabase applies them (file name order). */
const MIGRATIONS = join(process.cwd(), "../../supabase/migrations");
const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(join(MIGRATIONS, file), "utf8") }));

/**
 * The newest definition of a function, by file name order (PLAN §4.2 rule 2): from its `create … function` to the
 * end of its body. Several features replace the moderation functions, each copying the newest body.
 */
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

describe("the contract matches the migration (20261128100000_reports.sql)", () => {
  it("names the same categories, decisions and grounds", () => {
    expect(migration).toContain(`category in (\n    ${quoted(REPORT_CATEGORIES)}\n  )`);
    expect(migration).toContain(`coalesce(submit_report.category, '') not in (${quoted(REPORT_CATEGORIES)})`);
    expect(migration).toContain(`action in (${quoted(DECISIONS)})`);
    expect(migration).toContain(`ground in (${quoted(GROUNDS)})`);
  });

  it("checks the same lengths and keeps reporters' details the same number of days", () => {
    expect(migration).toContain(`char_length(explanation) between ${String(LIMITS.explanation.min)} and ${String(LIMITS.explanation.max)}`);
    expect(migration).toContain(`char_length(reporter_name) between ${String(LIMITS.name.min)} and ${String(LIMITS.name.max)}`);
    expect(migration).toContain(`char_length(reason) between ${String(LIMITS.reason.min)} and ${String(LIMITS.reason.max)}`);
    expect(migration).toContain(`char_length(url) <= ${String(LIMITS.url.max)}`);
    expect(migration).toContain(`char_length(reporter_email) <= ${String(LIMITS.email.max)}`);
    expect(migration).toContain(`[a-z0-9-]{0,${String(LIMITS.page.max - 1)}}`);
    expect(migration).toContain(`now() - interval '${String(PURGE_DAYS)} days'`);
  });

  it("lets only the server file a report and only the moderation team read one", () => {
    expect(migration).toContain("grant execute on function public.submit_report(text, text, text, boolean, text, text, text, text) to service_role;");
    expect(migration).toContain("revoke execute on function public.submit_report(text, text, text, boolean, text, text, text, text) from public, anon, authenticated;");
    expect(migration).toContain("revoke all on public.reports from anon;");
    expect(migration).toContain("using (public.has_permission('reports.manage'))");
  });
});

describe("the media kit as a moderation target (20261201100000_media_kit.sql, ADR 0095)", () => {
  it("has the same id and label as in the database: listed after the blocks, hidden like one, left out for visitors", () => {
    expect(kitMigration).toContain(`'id', '${MEDIA_KIT_TARGET}', 'type', 'mediaKit', 'label', '${MEDIA_KIT_LABEL}'`);
    expect(kitMigration).toContain(`if target_block = '${MEDIA_KIT_TARGET}' then`);
    expect(kitMigration).toContain(`select '${MEDIA_KIT_LABEL}' into label`);
    expect(kitMigration).toContain(`and d.block_id = '${MEDIA_KIT_TARGET}'`);
  });

  it("is an id no block can carry", () => {
    const profile = { username: "mila", displayName: "Mila", bio: "", avatar: { src: NO_IMAGE, alt: "" }, locale: "de" };
    const block = { id: MEDIA_KIT_TARGET, type: "text", text: "Hallo" };
    expect(pageSchema.safeParse({ profile, blocks: [block] }).success).toBe(false);
    expect(pageSchema.safeParse({ profile, blocks: [{ ...block, id: "about" }] }).success).toBe(true);
  });

  it("appears in the demo as the database lists it: after the page's blocks", () => {
    const withKit = SAMPLES.flatMap((sample) => (sample.target?.blocks.some((block) => block.id === MEDIA_KIT_TARGET) ? [sample.target] : []));
    expect(withKit).toHaveLength(1);
    expect(withKit[0]?.blocks.at(-1)).toEqual({ id: MEDIA_KIT_TARGET, type: "mediaKit", label: MEDIA_KIT_LABEL, visible: true, hidden: false });
  });

  it("lists a block only the working copy has as the database does (ADR 0098): after what visitors see, before the kit", () => {
    const withUnpublished = SAMPLES.flatMap((sample) => (sample.target?.blocks.some((block) => block.unpublished === true) ? [sample.target] : []));
    expect(withUnpublished).toHaveLength(1);
    const blocks = withUnpublished[0]?.blocks ?? [];
    const first = blocks.findIndex((block) => block.unpublished === true);
    expect(first).toBeGreaterThan(0);
    // Shown blocks first (without the key, as the database leaves it out), then the working copy's own, then the kit.
    expect(blocks.slice(0, first).every((block) => !("unpublished" in block))).toBe(true);
    expect(blocks.slice(first, -1).every((block) => block.unpublished === true)).toBe(true);
    expect(blocks.at(-1)?.id).toBe(MEDIA_KIT_TARGET);
    expect("unpublished" in (blocks.at(-1) ?? {})).toBe(false);
  });
});

describe("the bookings as a moderation target (ADR 0110 §15, plan B8)", () => {
  it("have the id and the label the newest functions use, and stand last in the target", () => {
    const target = newestDefinition("admin_moderation_target");
    const row = `'id', '${BOOKINGS_TARGET}', 'type', 'bookings', 'label', '${BOOKINGS_LABEL}'`;
    expect(target.body).toContain(row);
    expect(target.body.indexOf(`'id', '${MEDIA_KIT_TARGET}'`)).toBeLessThan(target.body.indexOf(row));
    const moderate = newestDefinition("admin_moderate");
    expect(moderate.body).toContain(`elsif target_block = '${BOOKINGS_TARGET}' then`);
    expect(moderate.body).toContain(`select '${BOOKINGS_LABEL}' into label from public.booking_settings s`);
  });

  it("carry an id no block can have, while a block of the creator's own may be called `bookings`", () => {
    const profile = { username: "mila", displayName: "Mila", bio: "", avatar: { src: NO_IMAGE, alt: "" }, locale: "de" };
    const page = (id: string) => pageSchema.safeParse({ profile, blocks: [{ id, type: "text", text: "Hallo" }] }).success;
    expect(page(BOOKINGS_TARGET)).toBe(false);
    expect(page("bookings")).toBe(true);
  });

  it("are what a report from the booking page is about: the address its \"Melden\" sends", () => {
    // The booking page's foot, the report form's address field and the server's reading of it, end to end.
    const { report } = creatorFooterLinks({ locale: "ar", address: `${pageUrl("mila")}/termin`, from: "mila" });
    const sent = new URL(report, "https://linkyo.app").searchParams.get("url") ?? "";
    expect(pageFromInput(sent)).toBe("mila");
    expect(isBookingReport(urlFromInput(sent))).toBe(true);
    for (const url of ["https://linkyo.app/mila/termin?service=x", "https://linkyo.app/mila/termin/"]) expect(isBookingReport(url), url).toBe(true);
    for (const url of ["https://linkyo.app/mila", "https://linkyo.app/mila/termine", "https://linkyo.app/termin", "/mila/termin", "", null]) expect(isBookingReport(url), String(url)).toBe(false);
  });
});

describe("the newest moderation functions (file name order)", () => {
  it("list the blocks only the working copy has as unpublished, and the media kit row after them (ADR 0098, ADR 0095)", () => {
    const target = newestDefinition("admin_moderation_target");
    expect(target.file >= "20261204100000_manual_publishing.sql", target.file).toBe(true);
    expect(target.body).toContain("'unpublished', true");
    expect(target.body).toContain("public.shown_page(s.page, r.page)");
    expect(target.body).toContain("order by listed.src, listed.position");
    expect(target.body).toContain(`'id', '${MEDIA_KIT_TARGET}', 'type', 'mediaKit', 'label', '${MEDIA_KIT_LABEL}'`);
    expect(target.body.indexOf("'unpublished', true")).toBeLessThan(target.body.indexOf(`'id', '${MEDIA_KIT_TARGET}'`));
  });

  it("hide a block found in what visitors see first, then in the working copy, and still take the media kit", () => {
    const moderate = newestDefinition("admin_moderate");
    expect(moderate.body).toContain("public.shown_page(s.page, r.page)");
    expect(moderate.body).toContain("order by e.pref");
    expect(moderate.body).toContain(`if target_block = '${MEDIA_KIT_TARGET}' then`);
    expect(moderate.body).toContain(`select '${MEDIA_KIT_LABEL}' into label`);
  });
});

describe("the team's target for a decision", () => {
  it("is a day for what can hurt people at once, three days for the rest", () => {
    expect(REPORT_CATEGORIES.filter((category) => REPORT_SLA_HOURS[category] === 24)).toEqual(["hate", "violence", "minors", "sexual"]);
    expect(REPORT_CATEGORIES.filter((category) => REPORT_SLA_HOURS[category] === 72)).toEqual(["fraud", "rights", "privacy", "impersonation", "other"]);
  });

  it("is due that many hours after the report arrived, and overdue from then on", () => {
    const report = { category: "hate" as const, receivedAt: "2026-11-28T10:00:00.000Z" };
    expect(new Date(dueAt(report)).toISOString()).toBe("2026-11-29T10:00:00.000Z");
    expect(overdue(report, Date.parse("2026-11-29T09:59:00Z"))).toBe(false);
    expect(overdue(report, Date.parse("2026-11-29T10:00:00Z"))).toBe(true);
  });
});
