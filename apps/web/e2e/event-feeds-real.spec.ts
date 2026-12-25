import { mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import type { Block } from "@linkyo/blocks";
import type { Locator, Page } from "@playwright/test";
import { createTranslator } from "next-intl";

import { FRESH_DAYS } from "../src/features/event-feeds/limits";
import { articleKeys, HELP_ARTICLES } from "../src/features/help/articles";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };
import { toJson } from "../src/lib/supabase/json";

import { createRealAccount, expect, realEnabled, seedPage, service, signIn, test, uniqueName, type RealAccount } from "./real";

/**
 * Tour dates with real accounts (ADR 0104): the local stack, the app's own routes and job, and the Discovery API's
 * local stand-in (e2e/mocks/ticketmaster.handler.mjs, started with E2E_MOCKS=1 on MOCK_TICKETMASTER_PORT; the build
 * runs with TICKETMASTER_API_KEY=tm-local-test and TICKETMASTER_API_BASE on that port). Nothing reaches Ticketmaster.
 *
 * Each test has its own artists, named after its `tag` (tm<tag>a … tm<tag>f), so parallel workers never share one.
 * Every assertion reads the test's own `event_feeds` row (service client), never the job's totals: another worker's
 * run may sync this test's feed first, which is fine, because the stand-in answers the same for it.
 *
 * 1. Connect through the sheet and save: the page draws own and synced dates in date order with the attribution, both
 *    shows of one day, and no cancelled show, none with tickets on another host and none that has ended.
 * 2. The job answers 404 without a secret and 200 with either; replaced shows reach the row and the next visit.
 * 3. Three failed runs: the row is `error`, the sheet says so, the page keeps the last dates.
 * 4. The artist gone (404): the row is `gone`, the page has only its own dates, the row says "Check Ticketmaster".
 * 5. "Update now" twice within five minutes: the second time says when it works again.
 * 6. Five artists connected: a sixth is refused; one disconnected and saved, the sixth connects.
 * 7. A paused page hands out no synced dates (`public_event_feeds` as a visitor reads it).
 * 8. A show whose day has ended at its venue (ADR 0104, a show's own time zone) is neither stored nor drawn, though the
 *    36-hour rule would still keep it; the row keeps each show's zone.
 * 9. Help: the tour-dates paragraph of "Blöcke" (only in a build with the key), its last sentence on the venue's day,
 *    in de, en and ar (Arabic mirrored, Ticketmaster in <bdi>), with axe at 320 and 1440 px. `TM_SHOTS=<dir>` saves
 *    the article's screenshots.
 * 10. A new show (ADR 0104, "Follow-up: new shows"): connected, no show is marked; the stand-in adds one after the +40
 *    show and "Update now" reads it: exactly that row is marked "New" (the switch's description, its name unchanged),
 *    the panel counts it, the status line says so, and event_feed_seen holds it as not seen at the connect. Then the
 *    same sheet in de and ar (Arabic mirrored) at 320 and 1440 px: the mark, the switch's description and the count
 *    line in that language, nothing past the window's edges, axe. `TM_SHOTS=<dir>` saves the sheet's screenshots.
 * 11. An offsale show (ADR 0104, "Follow-up: an offsale state"): the stand-in lists one show on sale, one "offsale" and
 *    one "rescheduled"; connected and saved, the row keeps the provider's word. The German creator page and the
 *    dashboard's own-page preview keep the offsale show as a link with an arrow named "Mehr Infos" and no "Tickets",
 *    the others keep "Tickets", and the page says nothing about stock; no word is missing in the browser. The sheet's
 *    notes in de and ar at 320 and 1440 px (each the switch's description, its name unchanged), an Arabic creator page
 *    with "التفاصيل", axe throughout. `TM_SHOTS=<dir>` saves the sheet's and the pages' screenshots.
 */

const MOCK = `http://127.0.0.1:${process.env.MOCK_TICKETMASTER_PORT ?? "54397"}`;
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const PROVIDER = "Ticketmaster";
/** The stand-in's artists by letter (ticketmaster.handler.mjs). */
const NAMES = { a: "Nachtfalter", b: "Mondkapelle", c: "Abendrot", d: "Nordlicht", e: "Sturmvogel", f: "Funkenflug" } as const;
type Letter = keyof typeof NAMES;
/** The stand-in's shows that a page draws: +5, +12 twice and +40 days (one cancelled, one on another host, one ended are not). */
const SHOWN_DAYS = [5, 12, 12, 40];
/**
 * The stand-in's own list (ticketmaster.handler.mjs, EVENTS) without its numbers: posted back in this order, each keeps
 * its id (`<artist>-e1` … `-e7`), so a show added after them is the only new id.
 */
const STAND_IN_SHOWS = [
  { days: 5, time: "20:00", city: "Hamburg", venue: "Halle am Fluss" },
  { days: 12, time: "15:00", city: "Wien", venue: "Saal Morgenrot", country: "AT" },
  { days: 12, time: "20:00", city: "Wien", venue: "Saal Morgenrot", country: "AT" },
  { days: 40, time: "19:30", city: "Zürich", venue: "Studio Weststrand", country: "CH" },
  { days: 20, city: "Köln", venue: "Remise Funkenflug", status: "cancelled" },
  { days: 30, city: "Leipzig", venue: "Speicher Nordlicht", host: "tickets.example.com" },
  { days: -2, city: "Rostock", venue: "Kino Mondsichel" },
] as const;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.TM_SHOTS ?? "";
const MESSAGES = { de, en, ar } as const;

const feeds = createTranslator({ locale: "en", messages: en, namespace: "app.feeds" });
type FeedKey = keyof typeof en.app.feeds;
const feedText = (key: FeedKey, values: Record<string, string | number> = {}) => feeds.markup(key, { provider: PROVIDER, ...values, bdi: (chunks) => chunks });
const feedLabel = (key: FeedKey, values: Record<string, string | number> = {}) => feeds.markup(key, { provider: PROVIDER, ...values, bdi: (chunks) => `⁨${chunks}⁩` });

const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const sorted = (days: readonly number[]) => [...days].sort((a, b) => a - b).map(dayFromNow);
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const HOUR = 3_600_000;

const artistId = (tag: string, letter: Letter) => `tm${tag}${letter}`;
const artistName = (tag: string, letter: Letter) => `${NAMES[letter]} ${tag}`;

const own = (days: number, city: string) => ({ date: dayFromNow(days), time: "20:00", city, venue: "Halle am Fluss", url: `https://tickets.example.com/${city.toLowerCase()}`, status: "onsale" });
const eventsBlock = (id: string, items: readonly Record<string, unknown>[], feed?: { id: string; name: string }) => ({
  id,
  type: "events",
  visible: true,
  highlight: false,
  title: "Tour",
  items,
  ...(feed ? { feed: { provider: "ticketmaster", id: feed.id, name: feed.name } } : {}),
});

async function account(prefix: string, blocks: readonly Record<string, unknown>[], locale: "de" | "en" | "ar" = "en"): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  return createRealAccount({ email, username, locale, onboarded: true, page: seedPage(username, locale, { displayName: "Mira Okafor" }, blocks as unknown as Block[]) });
}

/** A connected artist's row as the job left it (another time or another run), written by the service client. */
async function seedFeed(profileId: string, tag: string, letter: Letter, row: { synced?: string; attempted?: string; due?: string; connected?: string } = {}) {
  const { error } = await service()
    .from("event_feeds")
    .insert({
      profile_id: profileId,
      provider: "ticketmaster",
      external_id: artistId(tag, letter),
      name: artistName(tag, letter),
      items: toJson([]),
      upstream_total: 0,
      synced_at: row.synced ?? ago(HOUR),
      attempted_at: row.attempted ?? row.synced ?? ago(HOUR),
      next_sync_at: row.due ?? new Date(Date.now() + 6 * HOUR).toISOString(),
      connected_at: row.connected ?? ago(2 * HOUR),
    });
  if (error) throw new Error(`seedFeed: ${error.message}`);
}

interface FeedRow {
  status: string;
  last_error: string | null;
  synced_at: string | null;
  attempted_at: string | null;
  fail_count: number;
  items: { date: string; city: string; url: string; timezone?: string; providerStatus?: string }[];
}

/** This test's own row. */
async function feedRow(profileId: string, externalId: string): Promise<FeedRow | null> {
  const { data, error } = await service()
    .from("event_feeds")
    .select("status, last_error, synced_at, attempted_at, fail_count, items")
    .eq("profile_id", profileId)
    .eq("provider", "ticketmaster")
    .eq("external_id", externalId)
    .maybeSingle();
  if (error) throw new Error(`feedRow: ${error.message}`);
  return data as FeedRow | null;
}

/** Due now, and free for the next run. */
async function makeDue(profileId: string, externalId: string) {
  const { error } = await service()
    .from("event_feeds")
    .update({ next_sync_at: ago(60_000), claim: null, claimed_until: null })
    .eq("profile_id", profileId)
    .eq("external_id", externalId);
  if (error) throw new Error(`makeDue: ${error.message}`);
}

/** One run of the daily job, as Vercel Cron's manual twin calls it. */
async function runJob(page: Page) {
  const response = await page.request.post("/api/maintenance/event-feeds", { headers: { authorization: `Bearer ${process.env.MAINTENANCE_SECRET ?? ""}` }, timeout: 90_000 });
  expect(response.status()).toBe(200);
  expect(((await response.json()) as { ok: boolean }).ok).toBe(true);
}

/** The stand-in's controls, for one artist. */
async function control(id: string, what: "fail" | "shows", body: unknown) {
  const response = await fetch(`${MOCK}/__tm/${id}/${what}`, { method: "POST", body: JSON.stringify(body) });
  expect(response.status).toBe(200);
}

/** The saved page's events block (the working copy). */
async function savedBlock(profileId: string, id: string) {
  const { data, error } = await service().from("sites").select("page").eq("profile_id", profileId).single();
  if (error) throw new Error(`savedBlock: ${error.message}`);
  return (data.page as { blocks: { id: string; feed?: { id: string } }[] }).blocks.find((block) => block.id === id);
}

async function editSheet(page: Page, id: string) {
  await page.goto(`/en/app/editor?edit=${id}`);
  const form = page.getByRole("dialog", { name: en.app.edit.editTitle.replace("{type}", en.dashboard.types.events) });
  await expect(form).toBeVisible();
  const panel = form.locator("fieldset").filter({ has: page.locator("legend", { hasText: feedText("title") }) }).last();
  await expect(panel).toBeVisible();
  return { form, panel };
}

async function searchAndConnect(form: Locator, panel: Locator, query: string, name: string) {
  await form.getByRole("searchbox", { name: feedLabel("searchLabel"), exact: true }).fill(query);
  await form.getByRole("button", { name: en.app.feeds.search, exact: true }).locator("visible=true").first().click();
  await panel.getByRole("button", { name: feedLabel("connectName", { name }), exact: true }).click();
}

const save = async (form: Locator) => {
  await form.getByRole("button", { name: en.app.edit.save, exact: true }).locator("visible=true").first().click();
  await expect(form).toBeHidden();
};

/** This test's feed's event_feed_seen rows (service client) as `show id: at connect`, by show id. */
async function seenRows(profileId: string, externalId: string): Promise<string[]> {
  const db = service();
  const feed = await db.from("event_feeds").select("id").eq("profile_id", profileId).eq("external_id", externalId).single();
  if (feed.error) throw new Error(`seenRows: ${feed.error.message}`);
  const { data, error } = await db.from("event_feed_seen").select("show_id, at_connect").eq("feed_id", feed.data.id).order("show_id");
  if (error) throw new Error(`seenRows: ${error.message}`);
  return data.map((row) => `${row.show_id}: ${row.at_connect ? "connect" : "new"}`);
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Nothing in the sheet reaches past the window's edges, and the page scrolls nowhere sideways (WCAG 1.4.10). */
async function noSidewaysScroll(dialog: Locator, label: string) {
  const found = await dialog.evaluate((sheet) => {
    const width = window.innerWidth;
    const outside = [...sheet.querySelectorAll("*")]
      // Not a switch's hidden form input (opacity 0, aria-hidden, moved out of its box by design).
      .filter((element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !element.closest("[aria-hidden=true]"))
      .map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && (box.left < -1 || box.right > width + 1))
      .map(({ element, box }) => `${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 40)}": ${String(Math.round(box.left))}..${String(Math.round(box.right))}`);
    return { page: document.documentElement.scrollWidth, width, outside };
  });
  expect(found.outside, `${label}: past the window's edges`).toEqual([]);
  expect(found.page, `${label}: page`).toBeLessThanOrEqual(found.width);
}

const drawnDays = (scope: Locator) => scope.locator("[data-events] time[datetime]").evaluateAll((times) => times.map((time) => (time.getAttribute("datetime") ?? "").slice(0, 10)));
const attribution = (page: Page) => page.getByText(en.creator.events.feedSource.replace(/<\/?bdi>/g, "").replace("{name}", PROVIDER), { exact: true });

test.describe("tour dates with real accounts @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
  test.skip(process.env.E2E_MOCKS !== "1", "Needs the local mocks (E2E_MOCKS=1) and a build with TICKETMASTER_API_KEY=tm-local-test.");

  test("1. connected through the sheet: the page draws own and synced dates in date order, with the attribution @real", async ({ page, tag }) => {
    test.setTimeout(120_000);
    const owner = await account("tm-connect", [eventsBlock("ev-1", [own(8, "Bremen")])]);
    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");
    const { form, panel } = await editSheet(page, "ev-1");
    await searchAndConnect(form, panel, artistName(tag, "a"), artistName(tag, "a"));
    await expect(form.getByRole("status").filter({ hasText: feedLabel("connected", { name: artistName(tag, "a"), count: SHOWN_DAYS.length }) })).toHaveCount(1);
    await expect(panel.getByRole("switch")).toHaveCount(SHOWN_DAYS.length);
    await save(form);

    await expect.poll(async () => (await savedBlock(owner.id, "ev-1"))?.feed?.id, { timeout: 20_000 }).toBe(artistId(tag, "a"));
    const row = await feedRow(owner.id, artistId(tag, "a"));
    expect(row?.status).toBe("ok");
    expect(row?.items.map((item) => [item.date, item.city])).toEqual([
      [dayFromNow(5), "Hamburg"],
      [dayFromNow(12), "Wien"],
      [dayFromNow(12), "Wien"],
      [dayFromNow(40), "Zürich"],
    ]);

    const response = await page.goto(`/${owner.username}`);
    expect(response?.status()).toBe(200);
    const body = page.locator("body");
    expect(await drawnDays(body)).toEqual(sorted([...SHOWN_DAYS, 8]));
    await expect(attribution(page)).toBeVisible();
    await expect(body).toContainText("Bremen");
    await expect(body).toContainText("Hamburg");
    // Cancelled (Köln), tickets elsewhere (Leipzig), ended two days back (Rostock): none of them.
    for (const city of ["Köln", "Leipzig", "Rostock"]) await expect(body).not.toContainText(city);
  });

  test("2. the job: 404 without a secret, 200 with either; replaced shows reach the row and the next visit @real", async ({ page, tag }) => {
    test.setTimeout(240_000);
    expect((await page.request.post("/api/maintenance/event-feeds")).status()).toBe(404);
    expect((await page.request.post("/api/maintenance/event-feeds", { headers: { authorization: "Bearer not-the-secret" } })).status()).toBe(404);
    const cron = process.env.CRON_SECRET ?? "";
    if (cron !== "") expect((await page.request.get("/api/maintenance/event-feeds", { headers: { authorization: `Bearer ${cron}` }, timeout: 90_000 })).status()).toBe(200);

    const id = artistId(tag, "b");
    const owner = await account("tm-job", [eventsBlock("ev-1", [own(8, "Bremen")], { id, name: artistName(tag, "b") })]);
    // Read a day ago with no shows, and not due: no other test's run takes it before the visit below.
    await seedFeed(owner.id, tag, "b", { synced: ago(24 * HOUR) });
    // The first visit fills the page's cache: no synced date yet.
    await page.goto(`/${owner.username}`);
    expect(await drawnDays(page.locator("body"))).toEqual([dayFromNow(8)]);

    await control(id, "shows", [{ days: 9, city: "Lübeck", venue: "Kino Mondsichel" }]);
    const before = (await feedRow(owner.id, id))?.synced_at ?? "";
    await makeDue(owner.id, id);
    await runJob(page);
    await expect.poll(async () => (await feedRow(owner.id, id))?.synced_at ?? "", { timeout: 30_000 }).not.toBe(before);
    expect((await feedRow(owner.id, id))?.items.map((item) => [item.date, item.city])).toEqual([[dayFromNow(9), "Lübeck"]]);
    // The changed page's cached copy was dropped: the next visit draws the new date.
    await expect
      .poll(
        async () => {
          await page.goto(`/${owner.username}`);
          return drawnDays(page.locator("body"));
        },
        { timeout: 75_000 },
      )
      .toEqual(sorted([8, 9]));
    await expect(page.locator("body")).toContainText("Lübeck");
  });

  test("3. three failed runs: the row is error, the sheet says so, the page keeps the last dates @real", async ({ page, tag }) => {
    test.setTimeout(180_000);
    const id = artistId(tag, "c");
    const owner = await account("tm-error", [eventsBlock("ev-1", [], { id, name: artistName(tag, "c") })]);
    await seedFeed(owner.id, tag, "c", { due: ago(60_000) });
    // A first run reads the shows; then the stand-in fails three times for this artist.
    await runJob(page);
    await expect.poll(async () => (await feedRow(owner.id, id))?.items.length ?? 0, { timeout: 30_000 }).toBe(SHOWN_DAYS.length);
    // Counted now: midnight may pass before the page is looked at.
    const shown = sorted(SHOWN_DAYS);
    await control(id, "fail", { status: 500, count: 3 });
    for (let attempt = 1; attempt <= 3; attempt++) {
      await makeDue(owner.id, id);
      await runJob(page);
      await expect.poll(async () => (await feedRow(owner.id, id))?.fail_count ?? 0, { timeout: 30_000 }).toBeGreaterThanOrEqual(attempt);
    }
    const row = await feedRow(owner.id, id);
    expect([row?.status, row?.last_error]).toEqual(["error", "upstream"]);
    expect(row?.items).toHaveLength(SHOWN_DAYS.length);

    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");
    const { panel } = await editSheet(page, "ev-1");
    await expect(panel.getByText(en.app.feeds.error.split("{date}")[0] ?? "")).toBeVisible();
    await page.goto(`/${owner.username}`);
    expect(await drawnDays(page.locator("body"))).toEqual(shown);
    await expect(attribution(page)).toBeVisible();
  });

  test("4. the artist gone: the row is gone, the page has only its own dates, the row says Check Ticketmaster @real", async ({ page, tag }) => {
    test.setTimeout(150_000);
    const id = artistId(tag, "d");
    const owner = await account("tm-gone", [eventsBlock("ev-1", [own(8, "Bremen")], { id, name: artistName(tag, "d") })]);
    await seedFeed(owner.id, tag, "d", { due: ago(60_000) });
    await control(id, "fail", { status: 404, count: 1 });
    await runJob(page);
    await expect.poll(async () => (await feedRow(owner.id, id))?.status, { timeout: 30_000 }).toBe("gone");
    expect((await feedRow(owner.id, id))?.last_error).toBe("notFound");

    await page.goto(`/${owner.username}`);
    expect(await drawnDays(page.locator("body"))).toEqual([dayFromNow(8)]);
    await expect(attribution(page)).toHaveCount(0);

    await signIn(page, owner.email, "/en/app/editor");
    await page.waitForURL("**/en/app/editor");
    await expect(page.locator('li[data-row="ev-1"]').getByText(en.app.editor.feedProblem.replace(/<\/?bdi>/g, "").replace("{provider}", PROVIDER), { exact: true })).toBeVisible();
    const { panel } = await editSheet(page, "ev-1");
    await expect(panel.getByRole("alert").filter({ hasText: feedText("gone", { name: artistName(tag, "d") }) })).toHaveCount(1);
  });

  test("5. Update now twice within five minutes: the second time says when it works again @real", async ({ page, tag }) => {
    test.setTimeout(120_000);
    const id = artistId(tag, "e");
    const owner = await account("tm-soon", [eventsBlock("ev-1", [], { id, name: artistName(tag, "e") })]);
    // Read an hour ago, last tried ten minutes ago: an update may run now.
    await seedFeed(owner.id, tag, "e", { synced: ago(HOUR), attempted: ago(10 * 60_000) });
    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");
    const { form, panel } = await editSheet(page, "ev-1");
    const update = panel.getByRole("button", { name: en.app.feeds.refresh, exact: true });

    await update.click();
    await expect(form.getByRole("status").filter({ hasText: feedLabel("refreshed", { count: SHOWN_DAYS.length }) })).toHaveCount(1);
    await expect.poll(async () => (await feedRow(owner.id, id))?.items.length ?? 0).toBe(SHOWN_DAYS.length);
    await update.click();
    await expect(panel.getByRole("alert").filter({ hasText: feedText("tooSoon", { minutes: 5 }) })).toHaveCount(1);
  });

  test("6. five artists connected: a sixth is refused; one disconnected and saved, the sixth connects @real", async ({ page, tag }) => {
    test.setTimeout(180_000);
    const five = ["a", "b", "c", "d", "e"] as const;
    const owner = await account("tm-cap", [
      ...five.map((letter) => eventsBlock(`ev-${letter}`, [own(8, "Bremen")], { id: artistId(tag, letter), name: artistName(tag, letter) })),
      eventsBlock("ev-new", [own(30, "Leipzig")]),
    ]);
    // Connected and saved two hours ago: past the hour in which a fresh connect counts even when no page names it.
    for (const letter of five) await seedFeed(owner.id, tag, letter, { connected: ago(2 * HOUR) });
    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");

    let sheet = await editSheet(page, "ev-new");
    await searchAndConnect(sheet.form, sheet.panel, artistName(tag, "f"), artistName(tag, "f"));
    await expect(sheet.panel.getByRole("alert").filter({ hasText: feedText("tooMany", { max: 5 }) })).toHaveCount(1);
    expect(await feedRow(owner.id, artistId(tag, "f"))).toBeNull();

    sheet = await editSheet(page, "ev-a");
    await sheet.panel.getByRole("button", { name: feedLabel("disconnectName", { name: artistName(tag, "a") }), exact: true }).click();
    await save(sheet.form);
    await expect.poll(async () => (await savedBlock(owner.id, "ev-a"))?.feed, { timeout: 20_000 }).toBeUndefined();

    sheet = await editSheet(page, "ev-new");
    await searchAndConnect(sheet.form, sheet.panel, artistName(tag, "f"), artistName(tag, "f"));
    await expect(sheet.form.getByRole("status").filter({ hasText: feedLabel("connected", { name: artistName(tag, "f"), count: SHOWN_DAYS.length }) })).toHaveCount(1);
    await save(sheet.form);
    await expect.poll(async () => (await savedBlock(owner.id, "ev-new"))?.feed?.id, { timeout: 20_000 }).toBe(artistId(tag, "f"));
    expect((await feedRow(owner.id, artistId(tag, "f")))?.status).toBe("ok");
  });

  test("7. a paused page hands out no synced dates @real", async ({ tag }) => {
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
    test.skip(key === "", "Needs NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (the local stack's).");
    const id = artistId(tag, "a");
    const owner = await account("tm-paused", [eventsBlock("ev-1", [own(8, "Bremen")], { id, name: artistName(tag, "a") })]);
    await seedFeed(owner.id, tag, "a");
    // As a visitor's browser would ask: the publishable key, no session.
    const visitor = async () => {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/public_event_feeds`, {
        method: "POST",
        headers: { apikey: key, "content-type": "application/json" },
        body: JSON.stringify({ handle: owner.username, stale_days: 14 }),
      });
      expect(response.status).toBe(200);
      return (await response.json()) as { id: string }[];
    };
    expect((await visitor()).map((feed) => feed.id)).toEqual([id]);

    const db = service();
    const { data, error } = await db.from("sites").select("page").eq("profile_id", owner.id).single();
    if (error) throw new Error(error.message);
    const saved = data.page as { profile: Record<string, unknown> } & Record<string, unknown>;
    const paused = { ...saved, profile: { ...saved.profile, visibility: { ...(saved.profile.visibility as object | undefined), paused: true } } };
    const { error: pauseError } = await db.from("sites").update({ page: toJson(paused) }).eq("profile_id", owner.id);
    if (pauseError) throw new Error(pauseError.message);
    expect(await visitor()).toEqual([]);
  });

  test("8. a show whose day has ended at its venue is neither stored nor drawn, 36 hours or not @real", async ({ page, tag }) => {
    test.setTimeout(120_000);
    const id = artistId(tag, "b");
    // Ten hours ago's UTC date: over in Kiritimati (UTC+14) since 10:00 UTC on that date, never over yet in Pago Pago
    // (UTC−11, until 11:00 UTC on the next). Under the 36-hour rule both would still be drawn.
    await control(id, "shows", [
      { days: -10 / 24, time: "", city: "Kiritimati", venue: "Lagunenbühne", country: "KI", timezone: "Pacific/Kiritimati" },
      { days: -10 / 24, time: "", city: "Pago Pago", venue: "Hafenhalle", country: "AS", timezone: "Pacific/Pago_Pago" },
      { days: 5, city: "Hamburg", venue: "Halle am Fluss" },
    ]);
    const owner = await account("tm-zone", [eventsBlock("ev-1", [own(8, "Bremen")])]);
    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");
    const { form, panel } = await editSheet(page, "ev-1");
    await searchAndConnect(form, panel, artistName(tag, "b"), artistName(tag, "b"));
    await expect(form.getByRole("status").filter({ hasText: feedLabel("connected", { name: artistName(tag, "b"), count: 2 }) })).toHaveCount(1);
    await save(form);

    await expect.poll(async () => (await savedBlock(owner.id, "ev-1"))?.feed?.id, { timeout: 20_000 }).toBe(id);
    const row = await feedRow(owner.id, id);
    expect(row?.status).toBe("ok");
    expect(row?.items.map((item) => [item.date, item.city, item.timezone ?? null])).toEqual([
      [dayFromNow(-10 / 24), "Pago Pago", "Pacific/Pago_Pago"],
      [dayFromNow(5), "Hamburg", "Europe/Berlin"],
    ]);

    const response = await page.goto(`/${owner.username}`);
    expect(response?.status()).toBe(200);
    const body = page.locator("body");
    expect(await drawnDays(body)).toEqual([dayFromNow(-10 / 24), dayFromNow(5), dayFromNow(8)]);
    for (const city of ["Pago Pago", "Hamburg", "Bremen"]) await expect(body).toContainText(city);
    await expect(body).not.toContainText("Kiritimati");
  });

  test("9. help: the tour-dates paragraph of Blöcke says when a synced date leaves, in de, en and ar @real", async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const blocks = HELP_ARTICLES.find((article) => article.slug === "bloecke");
    if (!blocks) throw new Error("no help article bloecke");
    for (const locale of ["de", "en", "ar"] as const) {
      const words = MESSAGES[locale].help.articles.bloecke;
      // Where the paragraph stands in this build (tour dates on; Blöcke has no counting paragraph).
      const keys = articleKeys(blocks, words.body.length, { statistics: false, tourDates: true, bookings: false }).body;
      const at = keys.indexOf("help.articles.bloecke.tourDates");
      expect(at, "the paragraph follows the one on past dates").toBe(5);
      const marked = words.tourDates;
      const plain = marked.replace(/<\/?bdi>/g, "");
      const names = marked.match(/<bdi>[^<]*<\/bdi>/g)?.map((name) => name.replace(/<\/?bdi>/g, "")) ?? [];
      expect(names.length, `${locale}: Ticketmaster is named, each time in <bdi>`).toBeGreaterThanOrEqual(2);
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        // A fresh document each time: the same address again with only its #fragment would be a same-document
        // navigation, which answers no response.
        await page.goto("about:blank");
        const response = await page.goto(`/${locale}/hilfe#bloecke`);
        expect(response?.status()).toBe(200);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
        const article = page.locator('[data-help-article="bloecke"]');
        await expect(article).toHaveAttribute("open", "");
        const paragraph = article.locator("p").nth(at);
        await expect(paragraph).toHaveText(plain);
        await expect(paragraph).toBeVisible();
        // Every Latin name keeps its own direction inside the sentence: a <bdi> each, isolated.
        const bdis = paragraph.locator("bdi");
        await expect(bdis).toHaveText(names);
        expect(await bdis.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).unicodeBidi))).toEqual(names.map(() => "isolate"));
        expect(await paragraph.evaluate((element) => getComputedStyle(element).direction)).toBe(locale === "ar" ? "rtl" : "ltr");
        // The paragraph before it is the one on past dates (body[4]), so own dates keep their rule beside it.
        await expect(article.locator("p").nth(at - 1)).toHaveText((words.body[4] ?? "").replace(/<\/?bdi>/g, ""));
        // Nothing wider than the screen.
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${locale} at ${String(width)} px`).toBeLessThanOrEqual(0);
        const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
        expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`), `${locale} at ${String(width)} px`).toEqual([]);
        if (SHOTS) {
          mkdirSync(SHOTS, { recursive: true });
          await article.screenshot({ path: path.join(SHOTS, `help-bloecke-${locale}-${String(width)}.png`) });
        }
      }
    }
  });

  test("10. a new show: Update now reads it, and only its row is marked New, as the switch's description @real", async ({ page, tag }) => {
    test.setTimeout(240_000);
    const id = artistId(tag, "f");
    const name = artistName(tag, "f");
    const owner = await account("tm-new", [eventsBlock("ev-1", [own(8, "Bremen")])]);
    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");
    let { form, panel } = await editSheet(page, "ev-1");
    await searchAndConnect(form, panel, name, name);
    await expect(form.getByRole("status").filter({ hasText: feedLabel("connected", { name, count: SHOWN_DAYS.length }) })).toHaveCount(1);
    await expect(panel.getByRole("switch")).toHaveCount(SHOWN_DAYS.length);
    // The tour as it stood at the connect is never new.
    await expect(panel.getByText(en.app.feeds.fresh, { exact: true })).toHaveCount(0);
    await save(form);
    await expect.poll(async () => (await savedBlock(owner.id, "ev-1"))?.feed?.id, { timeout: 20_000 }).toBe(id);
    expect(await seenRows(owner.id, id)).toEqual(["e1", "e2", "e3", "e4"].map((n) => `${id}-${n}: connect`));

    // The provider lists one more show, after the +40 one; the last read was ten minutes ago, so "Update now" may run.
    await control(id, "shows", [...STAND_IN_SHOWS, { days: 50, time: "20:00", city: "Kiel", venue: "Bühne Lichtung" }]);
    const { error } = await service().from("event_feeds").update({ attempted_at: ago(10 * 60_000) }).eq("profile_id", owner.id).eq("external_id", id);
    if (error) throw new Error(error.message);
    ({ form, panel } = await editSheet(page, "ev-1"));
    await expect(panel.getByRole("switch")).toHaveCount(SHOWN_DAYS.length);
    await panel.getByRole("button", { name: en.app.feeds.refresh, exact: true }).click();
    const said = `${feedLabel("refreshed", { count: SHOWN_DAYS.length + 1 })} ${feedLabel("freshArrived", { count: 1 })}`;
    await expect(form.getByRole("status").filter({ hasText: said })).toHaveCount(1);

    // Exactly that row is marked, its switch described by the mark and named as before; the panel counts it.
    await expect(panel.getByRole("switch")).toHaveCount(SHOWN_DAYS.length + 1);
    await expect(panel.getByText(en.app.feeds.fresh, { exact: true })).toHaveCount(1);
    const kiel = panel.getByRole("listitem").filter({ hasText: "Kiel" });
    await expect(kiel.getByText(en.app.feeds.fresh, { exact: true })).toBeVisible();
    const toggle = kiel.getByRole("switch");
    await expect(toggle).toHaveAccessibleDescription(en.app.feeds.fresh);
    await expect(toggle).toHaveAccessibleName(new RegExp(`Kiel .*${escape(en.app.feeds.showOnPage)}$`));
    await expect(toggle).not.toHaveAccessibleName(new RegExp(`\\b${escape(en.app.feeds.fresh)}\\b`));
    await expect(panel.getByRole("listitem").filter({ hasText: "Hamburg" }).getByRole("switch")).toHaveAccessibleDescription("");
    await expect(panel.getByText(feedText("freshCount", { count: 1, days: FRESH_DAYS }), { exact: true })).toBeVisible();
    await expect.poll(async () => seenRows(owner.id, id)).toEqual([...["e1", "e2", "e3", "e4"].map((n) => `${id}-${n}: connect`), `${id}-e8: new`]);

    const results = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(WCAG).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);

    // The same sheet in German and in Arabic (mirrored), on a phone and on a desktop: the mark stays for FRESH_DAYS, so
    // reopening shows it from event_feed_seen without another read.
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const locale of ["de", "ar"] as const) {
      const words = MESSAGES[locale].app.feeds;
      const local = createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.feeds" });
      const plain = (key: FeedKey, values: Record<string, string | number> = {}) => local.markup(key, { provider: PROVIDER, ...values, bdi: (chunks) => chunks });
      for (const width of [320, 1440]) {
        const label = `${locale} at ${String(width)} px`;
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/${locale}/app/editor?edit=ev-1`);
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
        const sheet = page.getByRole("dialog", { name: MESSAGES[locale].app.edit.editTitle.replace("{type}", MESSAGES[locale].dashboard.types.events) });
        await expect(sheet).toBeVisible();
        const sheetPanel = sheet.locator("fieldset").filter({ has: page.locator("legend", { hasText: plain("title") }) }).last();
        await expect(sheetPanel.getByRole("switch")).toHaveCount(SHOWN_DAYS.length + 1);
        await expect(sheetPanel.getByText(words.fresh, { exact: true }), label).toHaveCount(1);
        const row = sheetPanel.getByRole("listitem").filter({ hasText: "Kiel" });
        await expect(row.getByText(words.fresh, { exact: true }), label).toBeVisible();
        const marked = row.getByRole("switch");
        await expect(marked, label).toHaveAccessibleDescription(words.fresh);
        await expect(marked, label).toHaveAccessibleName(new RegExp(`Kiel .*${escape(words.showOnPage)}$`));
        await expect(sheetPanel.getByRole("listitem").filter({ hasText: "Hamburg" }).getByRole("switch"), label).toHaveAccessibleDescription("");
        await expect(sheetPanel.getByText(plain("freshCount", { count: 1, days: FRESH_DAYS }), { exact: true }), label).toBeVisible();
        expect(await sheetPanel.evaluate((element) => getComputedStyle(element).direction), label).toBe(locale === "ar" ? "rtl" : "ltr");
        await noSidewaysScroll(sheet, label);
        const found = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(WCAG).analyze();
        expect(found.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`), label).toEqual([]);
        if (SHOTS) {
          mkdirSync(SHOTS, { recursive: true });
          await sheet.screenshot({ path: path.join(SHOTS, `new-show-${locale}-${String(width)}.png`) });
        }
      }
    }
  });

  test("11. an offsale show: the page keeps its link without promising tickets, the sheet names the provider's word @real", async ({ page, tag }) => {
    test.setTimeout(300_000);
    const id = artistId(tag, "a");
    const name = artistName(tag, "a");
    // No word may be missing where the browser draws the Poster (the dashboard's preview, the sheet).
    const missing: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("MISSING_MESSAGE")) missing.push(message.text());
    });
    // One show on sale, one the provider lists as not on sale, one rescheduled: <artist>-e1 … -e3.
    await control(id, "shows", [
      { days: 6, time: "20:00", city: "Hamburg", venue: "Halle am Fluss" },
      { days: 9, time: "20:00", city: "Bremen", venue: "Kino Mondsichel", status: "offsale" },
      { days: 14, time: "19:30", city: "Kiel", venue: "Speicher Nordlicht", status: "rescheduled" },
    ]);
    const owner = await account("tm-offsale", [eventsBlock("ev-1", [own(20, "Leipzig")])], "de");
    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");
    const { form, panel } = await editSheet(page, "ev-1");
    await searchAndConnect(form, panel, name, name);
    await expect(form.getByRole("status").filter({ hasText: feedLabel("connected", { name, count: 3 }) })).toHaveCount(1);
    await expect(panel.getByRole("switch")).toHaveCount(3);
    await save(form);
    await expect.poll(async () => (await savedBlock(owner.id, "ev-1"))?.feed?.id, { timeout: 20_000 }).toBe(id);
    const row = await feedRow(owner.id, id);
    expect(row?.items.map((item) => [item.city, item.providerStatus ?? null])).toEqual([
      ["Hamburg", null],
      ["Bremen", "offsale"],
      ["Kiel", "rescheduled"],
    ]);

    /** The drawn rows of a page (the creator's or the dashboard's preview), in the page's language. */
    const checkRows = async (scope: Locator, label: string, words: (typeof MESSAGES)["de" | "ar"]) => {
      const rowOf = (city: string) => scope.locator("[data-events]").getByRole("listitem").filter({ hasText: city });
      const offsale = rowOf("Bremen");
      // The dashboard's preview merges once the account's feeds are read.
      await expect(offsale, label).toBeVisible({ timeout: 20_000 });
      await expect(offsale.getByRole("link"), label).toHaveAttribute("href", new RegExp(`/event/${escape(id)}-e2$`));
      await expect(offsale.getByRole("img", { name: words.creator.events.details, exact: true }), label).toBeVisible();
      await expect(offsale.getByRole("img", { name: words.creator.tickets, exact: true }), label).toHaveCount(0);
      for (const city of ["Hamburg", "Kiel", "Leipzig"]) await expect(rowOf(city).getByRole("img", { name: words.creator.tickets, exact: true }), `${label}: ${city}`).toBeVisible();
      // Nothing about stock, a sale date or the provider's word on the page.
      for (const said of [words.creator.soldOut, words.creator.fewLeft, "offsale", "rescheduled"]) await expect(scope.locator("[data-events]"), `${label}: ${said}`).not.toContainText(said);
    };
    const pageAxe = async (label: string) => {
      const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`), label).toEqual([]);
    };

    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const width of [320, 1440]) {
      const label = `de page at ${String(width)} px`;
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto(`/${owner.username}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await checkRows(page.locator("body"), label, de);
      await pageAxe(label);
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `offsale-page-de-${String(width)}.png`), fullPage: true });
      }
    }

    // The dashboard's own-page preview draws the merged Poster in the browser: the same rows, every word found.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/de/app/preview");
    await checkRows(page.locator("body"), "de preview", de);

    // The sheet's notes in German and Arabic (mirrored), on a phone and on a desktop.
    for (const locale of ["de", "ar"] as const) {
      const words = MESSAGES[locale].app.feeds;
      const local = createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.feeds" });
      const plain = (key: FeedKey, values: Record<string, string | number> = {}) => local.markup(key, { provider: PROVIDER, ...values, bdi: (chunks) => chunks });
      for (const width of [320, 1440]) {
        const label = `${locale} sheet at ${String(width)} px`;
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/${locale}/app/editor?edit=ev-1`);
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
        const sheet = page.getByRole("dialog", { name: MESSAGES[locale].app.edit.editTitle.replace("{type}", MESSAGES[locale].dashboard.types.events) });
        await expect(sheet).toBeVisible();
        const sheetPanel = sheet.locator("fieldset").filter({ has: page.locator("legend", { hasText: plain("title") }) }).last();
        await expect(sheetPanel.getByRole("switch"), label).toHaveCount(3);
        const rowOf = (city: string) => sheetPanel.getByRole("listitem").filter({ hasText: city });
        // On the page now: the provider's word and what the page does with the show.
        const offsale = `${plain("offsaleRow")} ${plain("offsaleOnPage")}`;
        await expect(rowOf("Bremen").getByText(offsale, { exact: true }), label).toBeVisible();
        await expect(rowOf("Bremen").getByRole("switch"), label).toHaveAccessibleDescription(offsale);
        await expect(rowOf("Bremen").getByRole("switch"), label).toHaveAccessibleName(new RegExp(`Bremen .*${escape(words.showOnPage)}$`));
        await expect(rowOf("Kiel").getByText(plain("rescheduledRow"), { exact: true }), label).toBeVisible();
        await expect(rowOf("Kiel").getByRole("switch"), label).toHaveAccessibleDescription(plain("rescheduledRow"));
        await expect(rowOf("Kiel").getByRole("switch"), label).toHaveAccessibleName(new RegExp(`Kiel .*${escape(words.showOnPage)}$`));
        await expect(rowOf("Hamburg").getByRole("switch"), label).toHaveAccessibleDescription("");
        expect(await sheetPanel.evaluate((element) => getComputedStyle(element).direction), label).toBe(locale === "ar" ? "rtl" : "ltr");
        await noSidewaysScroll(sheet, label);
        const found = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(WCAG).analyze();
        expect(found.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`), label).toEqual([]);
        if (SHOTS) {
          mkdirSync(SHOTS, { recursive: true });
          await sheet.screenshot({ path: path.join(SHOTS, `offsale-sheet-${locale}-${String(width)}.png`) });
        }
      }
    }
    expect(missing, "MISSING_MESSAGE in the browser").toEqual([]);

    // An Arabic page names the arrow in Arabic and mirrors it. Its block names the same artist; the job reads it.
    const arabic = await account("tm-offsale-ar", [eventsBlock("ev-1", [own(20, "Leipzig")], { id, name })], "ar");
    await seedFeed(arabic.id, tag, "a", { due: ago(60_000) });
    await runJob(page);
    await expect.poll(async () => (await feedRow(arabic.id, id))?.items.length ?? 0, { timeout: 30_000 }).toBe(3);
    for (const width of [320, 1440]) {
      const label = `ar page at ${String(width)} px`;
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto(`/${arabic.username}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await checkRows(page.locator("body"), label, ar);
      await expect(page.locator("[data-events]").getByRole("listitem").filter({ hasText: "Bremen" }).locator("svg[data-icon-dir]"), label).toHaveAttribute("data-icon-dir", "mirror");
      await pageAxe(label);
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `offsale-page-ar-${String(width)}.png`), fullPage: true });
      }
    }
  });
});
