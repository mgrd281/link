import AxeBuilder from "@axe-core/playwright";
import { tokens } from "@linkyo/tokens";
import type { Locator, Page } from "@playwright/test";
import { createTranslator } from "next-intl";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { settle } from "./matrix";
import { expect, realEnabled, test } from "./real";

/**
 * Tour dates in the dashboard (ADR 0104), demo build, desktop and mobile, with axe. The demo answers from its sample
 * provider in the browser (features/app/event-feeds/sample.ts): three fictional artists whose shows are dated from the
 * clock, so no date here is written out and no test turns into a time bomb.
 *
 * 1. Add → Events: the form opens with its one blank row and "Sample data"; a search for "Nacht" lists Nachtfalter;
 *    Connect says so and puts focus on the artist's name; the blank row is gone; Add to page stores the artist and no
 *    show of its own; the page draws the artist's dates under "Dates from Ticketmaster".
 * 2. An own date between two synced ones and one synced date switched off: the page draws them in date order without
 *    the hidden one. An empty "Add show" row does not stop Save and is left out. The block's row says "Ticketmaster".
 * 3. An own date on a synced show's day and city: "Duplicate"; "Remove your duplicate" removes the own one and says so.
 * 4. Disconnect: focus in the search field; Save; the page draws only the own date; Undo brings the artist back.
 * 5. A pasted Ticketmaster artist link: the undated row holding it, the ticket notice, the panel's "from your link"
 *    with the search run and "Matches your link"; Connect takes the row over and says so. An artist the demo does not
 *    know: "No artist found" and the row stays.
 * 6. Neither an own date nor an artist: Save says what to do (eventsEmpty); an artist alone then saves.
 * 7. A connected block duplicated in the page list: the copy's sheet says the dates show further up, the page draws
 *    each date once, and the copy's row has no Ticketmaster mark.
 * 8. axe in every state of the panel (results, none found, a connect that could not be stored, connected with a
 *    duplicate, shown above, an artist the provider no longer knows), in en and ar, light and dark; at 390 px nothing
 *    scrolls sideways; every switch is named first by its row's visible day; no show is marked new (the sample tour
 *    never adds one; the mark itself is real case 10).
 * 9. Nothing leaves the app's origin, and the demo asks none of our feed routes (every test checks the origin).
 * 10. de and ar at 320 px: the search row and the result cards stay inside the panel; "Update now" and "Disconnect"
 *    keep their touch targets apart; the connected list says the demo's dates are made up.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
type FeedKey = keyof typeof en.app.feeds;

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const STORAGE_KEY = "linkyo.demo.v1";
const PROVIDER = "Ticketmaster";
const NACHTFALTER = { provider: "ticketmaster", id: "sample-nachtfalter", name: "Nachtfalter" } as const;
/** The sample tour's days from today (sample.ts: five days ahead, then its gaps). */
const NACHTFALTER_DAYS = [5, 14, 25, 38, 48, 60, 69];
/** An artist link of the sample artist, and one of an artist the demo does not know. */
const ARTIST_LINK = "https://www.ticketmaster.de/artist/nachtfalter-tickets/123456";
const UNKNOWN_LINK = "https://www.ticketmaster.de/artist/sternschnuppe-tickets/654321";

const consoleColor = { light: tokens.semantic.primary.console.light.toLowerCase(), dark: tokens.semantic.primary.console.dark.toLowerCase() };

/** A day `days` from the test's own clock (YYYY-MM-DD, UTC), as the sample provider dates its shows. */
const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const sorted = (days: readonly number[]) => [...days].sort((a, b) => a - b).map(dayFromNow);

const fields = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.fields" });
const feeds = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.feeds" });
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
/** A feeds message as it reads on screen (names in `<bdi>`, which adds no characters). */
const feedText = (locale: Locale, key: FeedKey, values: Record<string, string | number> = {}) => feeds(locale).markup(key, { provider: PROVIDER, ...values, bdi: (chunks) => chunks });
/** A feeds message as an accessible name or a status line: names between U+2068 and U+2069 (feedLabel). */
const feedLabel = (locale: Locale, key: FeedKey, values: Record<string, string | number> = {}) =>
  feeds(locale).markup(key, { provider: PROVIDER, ...values, bdi: (chunks) => `⁨${chunks}⁩` });
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const visibleButton = (scope: Locator, name: string) => scope.getByRole("button", { name, exact: true }).locator("visible=true").first();
const rowOf = (page: Page, id: string) => page.locator(`li[data-row="${id}"]`);
const showRows = (form: Locator) => form.locator("ol > li");
/** The tour-dates panel: the innermost fieldset under its legend. */
const panelOf = (form: Locator, locale: Locale = "en") => form.locator("fieldset").filter({ has: form.page().locator("legend", { hasText: feedText(locale, "title") }) }).last();
const searchField = (form: Locator, locale: Locale = "en") => form.getByRole("searchbox", { name: feedLabel(locale, "searchLabel"), exact: true });

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

// Every request the page makes, by test: none may leave the app's origin (the demo answers in the browser).
const requests = new WeakMap<Page, URL[]>();
test.beforeEach(({ page }) => {
  const seen: URL[] = [];
  requests.set(page, seen);
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) seen.push(new URL(request.url()));
  });
});
test.afterEach(({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "http://localhost:3100").origin;
  expect((requests.get(page) ?? []).filter((url) => url.origin !== origin).map((url) => url.href)).toEqual([]);
});

async function signedIn(page: Page, locale: Locale = "en") {
  const name = `feeds-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Pasted links ask our server for a title; these tests need none.
  await page.route("**/api/link-metadata**", (route) => route.fulfill({ json: {} }));
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(page.locator("#main h1").first()).toBeVisible();
}

/** The page's blocks and the account's connected artists in the demo store (read at the next navigation). */
async function seed(page: Page, blocks: readonly Record<string, unknown>[], artists: readonly { id: string; name: string }[] = []) {
  await page.evaluate(
    ([key, next, connected]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as {
        session: { accountId: string };
        sites: Record<string, { page: { blocks: unknown[] } }>;
        eventFeeds?: Record<string, unknown[]>;
      };
      const id = db.session.accountId;
      const site = db.sites[id];
      if (!site) throw new Error("no site");
      site.page.blocks = [...next];
      const at = new Date().toISOString();
      db.eventFeeds = { ...db.eventFeeds, [id]: connected.map((artist) => ({ provider: "ticketmaster", id: artist.id, name: artist.name, url: null, connectedAt: at })) };
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, blocks, artists] as const,
  );
}

interface StoredBlock {
  id: string;
  type: string;
  feed?: { provider: string; id: string; name: string; hidden?: string[] };
  items?: { date: string; city: string; url: string }[];
}

const storedBlocks = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session?: { accountId: string }; sites?: Record<string, { page: { blocks: StoredBlock[] } }> };
    return db.session && db.sites ? (db.sites[db.session.accountId]?.page.blocks ?? []) : [];
  }, STORAGE_KEY);
const storedBlock = async (page: Page, id: string) => (await storedBlocks(page)).find((block) => block.id === id);

const own = (days: number, city: string) => ({ date: dayFromNow(days), time: "20:00", city, venue: "Halle am Fluss", url: `https://tickets.example.com/${city.toLowerCase()}`, status: "onsale" });
const eventsBlock = (id: string, items: readonly Record<string, unknown>[], feed?: { provider: string; id: string; name: string }) => ({
  id,
  type: "events",
  visible: true,
  highlight: false,
  title: "Tour",
  items,
  ...(feed ? { feed: { provider: feed.provider, id: feed.id, name: feed.name } } : {}),
});

/** The Edit sheet of a seeded block, opened by its address (`?edit=`, ADR 0087). */
async function editSheet(page: Page, locale: Locale, id: string) {
  await page.goto(`/${locale}/app/editor?edit=${id}`);
  const form = page.getByRole("dialog", { name: fill(MESSAGES[locale].app.edit.editTitle, { type: MESSAGES[locale].dashboard.types.events }) });
  await expect(form).toBeVisible();
  await expect(panelOf(form, locale)).toBeVisible();
  return form;
}

/** The Add sheet's Events form: from the tile, or from a pasted link. */
async function addEvents(page: Page, paste?: string) {
  const m = MESSAGES.en;
  await page.getByRole("button", { name: m.app.nav.add, exact: true }).locator("visible=true").first().click();
  const sheet = page.getByRole("dialog", { name: m.app.add.title });
  if (paste) {
    await sheet.getByLabel(m.app.add.pasteLabel).fill(paste);
    await sheet.getByRole("button", { name: m.app.add.addButton, exact: true }).click();
  } else {
    await sheet.locator('button[data-type="events"]').click();
  }
  const form = page.getByRole("dialog", { name: fill(m.app.edit.addTitle, { type: m.dashboard.types.events }) });
  await expect(form).toBeVisible();
  await expect(panelOf(form)).toBeVisible();
  return form;
}

async function search(form: Locator, query: string, locale: Locale = "en") {
  await searchField(form, locale).fill(query);
  await visibleButton(form, MESSAGES[locale].app.feeds.search).click();
}

/**
 * The page as visitors get it: the live preview beside the list on a laptop; on a phone, "View my page" (the
 * dashboard's own full page, through the same renderer). The preview is inert: read by text and markup.
 */
async function visitorView(page: Page, isMobile: boolean): Promise<Locator> {
  if (!isMobile) {
    const aside = page.locator("[data-preview-aside] [role=region]");
    await expect(aside).toBeVisible();
    await expect(aside.locator(".poster-scope").first()).toBeVisible();
    return aside;
  }
  await page.goto("/en/app/preview");
  const view = page.locator(".poster-scope").first();
  await expect(view).toBeVisible();
  return view;
}

const drawnDays = (scope: Locator) => scope.locator("[data-events] time[datetime]").evaluateAll((times) => times.map((time) => (time.getAttribute("datetime") ?? "").slice(0, 10)));

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id} (${violation.impact ?? ""}): ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

/** axe in light and in dark, the dashboard's grey switched over in place (ADR 0062). */
async function axeBoth(page: Page, label: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await expect
      .poll(() => page.locator("html").evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim().toLowerCase()), `${label} ${scheme}`)
      .toBe(consoleColor[scheme]);
    // The colours move for a moment after the switch: axe would measure one in between.
    const rest = await settle(page);
    // Seen a few times beside other runs, never alone: transitions that had not ended after 5 s. The next time names them.
    if (rest.finished.length > 0) console.warn(`${label} ${scheme}: brought to rest: ${rest.finished.join(", ")}`);
    expect(rest.fading, `${label} ${scheme}: text that would not come to rest`).toEqual([]);
    expect(await axe(page), `${label} ${scheme}`).toEqual([]);
  }
}

/** Nothing in the page or the sheet reaches past the window's edges. */
async function noSidewaysScroll(form: Locator, label: string) {
  const found = await form.evaluate((dialog) => {
    const width = window.innerWidth;
    const outside = [...dialog.querySelectorAll("*")]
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

test.describe("tour dates in the dashboard (demo)", () => {
  test.skip(realEnabled, "Demo build only (no Supabase settings).");

  test("1. Add → Events: search, connect, focus on the name, the blank row gone; the page draws the artist's dates", async ({ page, isMobile }) => {
    const m = MESSAGES.en;
    await signedIn(page);
    await page.goto("/en/app/editor");
    const form = await addEvents(page);
    const panel = panelOf(form);
    await expect(showRows(form)).toHaveCount(1);
    await expect(panel.locator("legend").getByText(m.app.feeds.sample, { exact: true })).toBeVisible();

    await search(form, "Nacht");
    const result = panel.getByRole("listitem").filter({ hasText: "Nachtfalter" });
    await expect(result).toHaveCount(1);
    await result.getByRole("button", { name: feedLabel("en", "connectName", { name: "Nachtfalter" }), exact: true }).click();

    await expect(form.getByRole("status").filter({ hasText: feedLabel("en", "connected", { name: "Nachtfalter", count: NACHTFALTER_DAYS.length }) })).toHaveCount(1);
    await expect(panel.locator("p[tabindex='-1']", { hasText: "Nachtfalter" })).toBeFocused();
    await expect(showRows(form)).toHaveCount(0);
    await expect(panel.getByRole("switch")).toHaveCount(NACHTFALTER_DAYS.length);
    await expect(form.getByText(m.app.feeds.ownTitle, { exact: true })).toBeVisible();

    await visibleButton(form, m.app.edit.add).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlocks(page)).filter((block) => block.type === "events").map((block) => [block.feed, block.items])).toEqual([[NACHTFALTER, []]]);

    const view = await visitorView(page, isMobile);
    await expect.poll(() => drawnDays(view)).toEqual(sorted(NACHTFALTER_DAYS));
    await expect(view.getByText(fill(m.creator.events.feedSource.replace(/<\/?bdi>/g, ""), { name: PROVIDER }), { exact: true })).toBeAttached();
  });

  test("2. an own date among the synced ones, one synced date hidden, an empty row left out; the row says Ticketmaster", async ({ page, isMobile }) => {
    const m = MESSAGES.en;
    const f = fields("en");
    await signedIn(page);
    await seed(page, [eventsBlock("ev-1", [], NACHTFALTER)], [NACHTFALTER]);
    const form = await editSheet(page, "en", "ev-1");
    const panel = panelOf(form);
    await expect(showRows(form)).toHaveCount(0);

    // Bremen, between Hamburg (+5) and Leipzig (+14).
    await form.getByRole("button", { name: f("addShow"), exact: true }).click();
    await showRows(form).nth(0).getByLabel(f("date"), { exact: true }).fill(dayFromNow(8));
    await showRows(form).nth(0).getByLabel(f("city"), { exact: true }).fill("Bremen");
    await showRows(form).nth(0).getByLabel(f("tickets")).fill("https://tickets.example.com/bremen");
    // Wien (+25) off the page.
    const wien = panel.getByRole("listitem").filter({ hasText: "Wien" });
    await wien.getByRole("switch").click();
    await expect(wien.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    await expect(wien.getByText(m.app.feeds.hiddenRow, { exact: true })).toBeVisible();
    // An empty row: Save leaves it out instead of asking for it.
    await form.getByRole("button", { name: f("addShow"), exact: true }).click();
    await expect(showRows(form)).toHaveCount(2);

    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlock(page, "ev-1"))?.items?.map((item) => [item.date, item.city])).toEqual([[dayFromNow(8), "Bremen"]]);
    expect((await storedBlock(page, "ev-1"))?.feed).toEqual({ ...NACHTFALTER, hidden: ["sample-nachtfalter-3"] });
    await expect(rowOf(page, "ev-1").getByText(PROVIDER, { exact: true })).toBeVisible();

    const view = await visitorView(page, isMobile);
    await expect.poll(() => drawnDays(view)).toEqual(sorted([...NACHTFALTER_DAYS.filter((day) => day !== 25), 8]));
    await expect(view).toContainText("Bremen");
    await expect(view).not.toContainText("Wien");
  });

  test("3. an own date on a synced show's day and city is marked Duplicate; Remove your duplicate removes it and says so", async ({ page }) => {
    const m = MESSAGES.en;
    await signedIn(page);
    await seed(page, [eventsBlock("ev-1", [own(5, "Hamburg")], NACHTFALTER)], [NACHTFALTER]);
    const form = await editSheet(page, "en", "ev-1");
    const panel = panelOf(form);
    await expect(showRows(form)).toHaveCount(1);
    const hamburg = panel.getByRole("listitem").filter({ hasText: "Hamburg" });
    await expect(hamburg.getByText(m.app.feeds.duplicate, { exact: true })).toBeVisible();
    // The own one is shown: the synced copy has no switch.
    await expect(hamburg.getByRole("switch")).toHaveCount(0);

    await panel.getByRole("button", { name: feedText("en", "removeDuplicates", { count: 1 }), exact: true }).click();
    await expect(showRows(form)).toHaveCount(0);
    await expect(form.getByRole("status").filter({ hasText: feedLabel("en", "duplicatesRemoved", { count: 1 }) })).toHaveCount(1);
    await expect(panel.getByRole("heading", { name: feedText("en", "syncedTitle"), exact: true })).toBeFocused();
    await expect(hamburg.getByRole("switch")).toHaveCount(1);

    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlock(page, "ev-1"))?.items).toEqual([]);
    expect((await storedBlock(page, "ev-1"))?.feed).toEqual(NACHTFALTER);
  });

  test("4. Disconnect: focus in the search field; after Save the page has only the own date; Undo brings the artist back", async ({ page, isMobile }) => {
    const m = MESSAGES.en;
    await signedIn(page);
    await seed(page, [eventsBlock("ev-1", [own(8, "Bremen")], NACHTFALTER)], [NACHTFALTER]);
    const form = await editSheet(page, "en", "ev-1");
    const panel = panelOf(form);
    await panel.getByRole("button", { name: feedLabel("en", "disconnectName", { name: "Nachtfalter" }), exact: true }).click();
    await expect(searchField(form)).toBeFocused();
    await expect(form.getByRole("status").filter({ hasText: feedLabel("en", "disconnected") })).toHaveCount(1);
    await expect(panel.getByRole("switch")).toHaveCount(0);
    await expect(showRows(form)).toHaveCount(1);

    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlock(page, "ev-1"))?.feed).toBeUndefined();
    expect((await storedBlock(page, "ev-1"))?.items?.map((item) => item.city)).toEqual(["Bremen"]);
    await expect(rowOf(page, "ev-1").getByText(PROVIDER, { exact: true })).toHaveCount(0);
    if (!isMobile) await expect.poll(() => drawnDays(page.locator("[data-preview-aside] [role=region]"))).toEqual([dayFromNow(8)]);

    // The connection is part of the page: one undo puts it back.
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await storedBlock(page, "ev-1"))?.feed).toEqual(NACHTFALTER);
    await expect(rowOf(page, "ev-1").getByText(PROVIDER, { exact: true })).toBeVisible();
    const view = await visitorView(page, isMobile);
    await expect.poll(() => drawnDays(view)).toEqual(sorted([...NACHTFALTER_DAYS, 8]));
  });

  test("5. a pasted artist link: the row holding it, the panel's search run for it, and Connect takes the row over", async ({ page }) => {
    const m = MESSAGES.en;
    const f = fields("en");
    await signedIn(page);
    await page.goto("/en/app/editor");
    const form = await addEvents(page, ARTIST_LINK);
    const panel = panelOf(form);
    // As before the panel: one undated row with the link, and the line about what a ticket link does not say.
    await expect(showRows(form)).toHaveCount(1);
    await expect(showRows(form).nth(0).getByLabel(f("tickets"))).toHaveValue(ARTIST_LINK);
    await expect(showRows(form).nth(0).getByLabel(f("date"), { exact: true })).toHaveValue("");
    await expect(form.getByText(createTranslator({ locale: "en", messages: en, namespace: "app.add" })("ticketNotice", { count: 1 }))).toBeVisible();
    // The panel searched for the link's artist by itself, and marks it.
    await expect(panel.getByText(feedText("en", "fromLink"))).toBeVisible();
    await expect(searchField(form)).toHaveValue(ARTIST_LINK);
    const result = panel.getByRole("listitem").filter({ hasText: "Nachtfalter" });
    await expect(result.getByText(m.app.feeds.matchesLink, { exact: true })).toBeVisible();

    await result.getByRole("button", { name: feedLabel("en", "connectName", { name: "Nachtfalter" }), exact: true }).click();
    await expect(showRows(form)).toHaveCount(0);
    await expect(form.getByRole("status").filter({ hasText: feedLabel("en", "linksTakenOver", { count: 1 }) })).toHaveCount(1);
    await visibleButton(form, m.app.edit.add).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlocks(page)).filter((block) => block.type === "events").map((block) => [block.feed, block.items])).toEqual([[NACHTFALTER, []]]);

    // An artist the demo does not know: nothing found, and the row with the link stays.
    const second = await addEvents(page, UNKNOWN_LINK);
    await expect(panelOf(second).getByText(m.app.feeds.noResults, { exact: true })).toBeVisible();
    await expect(showRows(second)).toHaveCount(1);
    await expect(showRows(second).nth(0).getByLabel(f("tickets"))).toHaveValue(UNKNOWN_LINK);
  });

  test("6. neither an own date nor an artist: Save says what to do; with an artist alone it saves", async ({ page }) => {
    const m = MESSAGES.en;
    await signedIn(page);
    await seed(page, [eventsBlock("ev-1", [])]);
    const form = await editSheet(page, "en", "ev-1");
    await visibleButton(form, m.app.edit.save).click();
    await expect(form.getByText(m.app.errors.eventsEmpty, { exact: true })).toBeVisible();
    await expect(form).toBeVisible();

    await search(form, "Kollektiv");
    await panelOf(form)
      .getByRole("button", { name: feedLabel("en", "connectName", { name: "Kollektiv Ostwind" }), exact: true })
      .click();
    await expect(form.getByText(m.app.errors.eventsEmpty, { exact: true })).toHaveCount(0);
    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlock(page, "ev-1"))?.feed).toEqual({ provider: "ticketmaster", id: "sample-kollektiv-ostwind", name: "Kollektiv Ostwind" });
    expect((await storedBlock(page, "ev-1"))?.items).toEqual([]);
  });

  test("7. a duplicated block: its sheet says the dates show further up, the page draws each date once, its row has no mark", async ({ page, isMobile }) => {
    const m = MESSAGES.en;
    await signedIn(page);
    await seed(page, [eventsBlock("ev-1", [], NACHTFALTER)], [NACHTFALTER]);
    await page.goto("/en/app/editor");
    await rowOf(page, "ev-1")
      .getByRole("button", { name: fill(m.app.editor.more, { title: "Tour" }), exact: true })
      .click();
    await page.getByRole("menuitem", { name: m.app.editor.duplicate, exact: true }).click();
    await expect.poll(async () => (await storedBlocks(page)).filter((block) => block.type === "events").length).toBe(2);
    const copy = (await storedBlocks(page)).find((block) => block.type === "events" && block.id !== "ev-1");
    expect(copy?.feed).toEqual(NACHTFALTER);
    const copyId = copy?.id ?? "";
    await expect(rowOf(page, "ev-1").getByText(PROVIDER, { exact: true })).toBeVisible();
    await expect(rowOf(page, copyId)).toBeVisible();
    await expect(rowOf(page, copyId).getByText(PROVIDER, { exact: true })).toHaveCount(0);

    const view = await visitorView(page, isMobile);
    await expect.poll(() => drawnDays(view)).toEqual(sorted(NACHTFALTER_DAYS));

    const form = await editSheet(page, "en", copyId);
    await expect(panelOf(form).getByText(feedText("en", "shownAbove", { name: "Nachtfalter" }))).toBeVisible();
    await expect(panelOf(form).getByRole("switch")).toHaveCount(0);
  });

  for (const locale of ["en", "ar"] as const) {
    test(`8. ${locale}: every state of the panel passes axe, light and dark; 390 px scrolls nowhere sideways; switches are named by their day`, async ({ page }) => {
      test.setTimeout(240_000);
      const m = MESSAGES[locale];
      const gone = { provider: "ticketmaster", id: "sample-verschwunden", name: "Verschwunden" } as const;
      await signedIn(page, locale);
      await seed(
        page,
        [
          eventsBlock("ev-feed", [own(5, "Hamburg")], NACHTFALTER),
          eventsBlock("ev-copy", [], NACHTFALTER),
          eventsBlock("ev-new", [own(30, "Leipzig")]),
          eventsBlock("ev-gone", [own(30, "Leipzig")], gone),
        ],
        [NACHTFALTER, gone],
      );

      // Search: results, then none.
      let form = await editSheet(page, locale, "ev-new");
      let panel = panelOf(form, locale);
      await search(form, "Nacht", locale);
      await expect(panel.getByRole("listitem").filter({ hasText: "Nachtfalter" })).toHaveCount(1);
      await axeBoth(page, `${locale} results`);
      await search(form, "Niemand", locale);
      await expect(panel.getByText(m.app.feeds.noResults, { exact: true })).toBeVisible();
      await axeBoth(page, `${locale} none found`);

      // A connect that could not be stored (a full demo storage) is a refusal, never "connected".
      await page.evaluate(() => {
        const setItem: (this: Storage, key: string, value: string) => void = Reflect.get(Storage.prototype, "setItem");
        Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
          if (value.includes("sample-kollektiv-ostwind")) throw new DOMException("full", "QuotaExceededError");
          setItem.call(this, key, value);
        };
      });
      await search(form, "Kollektiv", locale);
      await panel.getByRole("button", { name: feedLabel(locale, "connectName", { name: "Kollektiv Ostwind" }), exact: true }).click();
      await expect(panel.getByRole("alert").filter({ hasText: feedText(locale, "failed") })).toHaveCount(1);
      await expect(panel.getByRole("status").filter({ hasText: feedLabel(locale, "connected", { name: "Kollektiv Ostwind", count: 4 }) })).toHaveCount(0);
      await axeBoth(page, `${locale} not stored`);

      // Connected, with an own duplicate. The sample tour never adds a show, so the demo marks none new (ADR 0104,
      // "Follow-up: new shows"): no mark, no count of new dates, no switch described by one.
      form = await editSheet(page, locale, "ev-feed");
      panel = panelOf(form, locale);
      await expect(panel.getByText(m.app.feeds.duplicate, { exact: true })).toBeVisible();
      await expect(panel.getByText(m.app.feeds.fresh, { exact: true })).toHaveCount(0);
      await expect(panel.locator('[role="switch"][aria-describedby]')).toHaveCount(0);
      await axeBoth(page, `${locale} connected`);
      // Each switch is named first by its row's visible day, and last by what it does (WCAG 2.5.3).
      const switches = panel.getByRole("switch");
      await expect(switches).toHaveCount(NACHTFALTER_DAYS.length - 1);
      for (let index = 0; index < NACHTFALTER_DAYS.length - 1; index++) {
        const toggle = switches.nth(index);
        const day = (await toggle.locator("xpath=ancestor::li[1]").locator("span").first().innerText()).trim();
        expect(day).not.toBe("");
        await expect(toggle).toHaveAccessibleName(new RegExp(`^${escape(day)} .*${escape(m.app.feeds.showOnPage)}$`));
      }

      // Shown above, and an artist the provider no longer knows.
      form = await editSheet(page, locale, "ev-copy");
      await expect(panelOf(form, locale).getByText(feedText(locale, "shownAbove", { name: "Nachtfalter" }))).toBeVisible();
      await axeBoth(page, `${locale} shown above`);
      form = await editSheet(page, locale, "ev-gone");
      await expect(panelOf(form, locale).getByRole("alert").filter({ hasText: feedText(locale, "gone", { name: "Verschwunden" }) })).toHaveCount(1);
      await axeBoth(page, `${locale} gone`);

      // A 390 px phone: the connected sheet and the search with results.
      await page.setViewportSize({ width: 390, height: 844 });
      form = await editSheet(page, locale, "ev-feed");
      await expect(panelOf(form, locale).getByRole("switch").first()).toBeVisible();
      await noSidewaysScroll(form, `${locale} connected at 390`);
      form = await editSheet(page, locale, "ev-new");
      await search(form, "Nacht", locale);
      await expect(panelOf(form, locale).getByRole("listitem").filter({ hasText: "Nachtfalter" })).toBeVisible();
      await noSidewaysScroll(form, `${locale} results at 390`);
    });
  }

  // Review fixes (ADR 0104): at 320 px the search row and the result cards stay inside the panel, also in Arabic
  // (WCAG 1.4.10); the wrapped "Update now" and "Disconnect" keep their touch targets apart; the demo says its
  // connected dates are made up.
  for (const locale of ["de", "ar"] as const) {
    test(`10. ${locale} at 320 px: the search and its results stay inside the panel; Update now and Disconnect never share a touch`, async ({ page }) => {
      const m = MESSAGES[locale];
      await signedIn(page, locale);
      await seed(page, [eventsBlock("ev-feed", [own(5, "Hamburg")], NACHTFALTER), eventsBlock("ev-new", [own(30, "Leipzig")])], [NACHTFALTER]);
      await page.setViewportSize({ width: 320, height: 720 });

      let form = await editSheet(page, locale, "ev-new");
      let panel = panelOf(form, locale);
      await search(form, "Nacht", locale);
      await expect(panel.getByRole("listitem").filter({ hasText: "Nachtfalter" })).toBeVisible();
      const outside = await panel.evaluate((fieldset) => {
        const frame = fieldset.getBoundingClientRect();
        return [...fieldset.querySelectorAll("[role=search], [role=search] *, ul > li, ul > li button")]
          .map((element) => ({ element, box: element.getBoundingClientRect() }))
          .filter(({ box }) => box.width > 0 && (box.left < frame.left - 1 || box.right > frame.right + 1))
          .map(({ element, box }) => `${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 30)}": ${String(Math.round(box.left))}..${String(Math.round(box.right))} of ${String(Math.round(frame.left))}..${String(Math.round(frame.right))}`);
      });
      expect(outside, `${locale}: outside the panel at 320 px`).toEqual([]);
      await noSidewaysScroll(form, `${locale} results at 320`);

      form = await editSheet(page, locale, "ev-feed");
      panel = panelOf(form, locale);
      await expect(panel.getByText(feedText(locale, "sampleDates"), { exact: true })).toBeVisible();
      const refresh = await visibleButton(panel, m.app.feeds.refresh).boundingBox();
      const disconnect = await visibleButton(panel, feedLabel(locale, "disconnectName", { name: "Nachtfalter" })).boundingBox();
      if (!refresh || !disconnect) throw new Error("both buttons are drawn");
      // A small button's touch target reaches 8 px past its top and bottom edges: when the two wrap onto two rows, the
      // gap between them leaves those targets apart.
      const [upper, lower] = refresh.y <= disconnect.y ? [refresh, disconnect] : [disconnect, refresh];
      if (lower.y >= upper.y + upper.height - 1) expect(lower.y - (upper.y + upper.height)).toBeGreaterThanOrEqual(16);
      await noSidewaysScroll(form, `${locale} connected at 320`);
    });
  }

  test("9. search, connect, save and the page: nothing leaves the app's origin and no feed route is asked", async ({ page, isMobile, baseURL }) => {
    const m = MESSAGES.en;
    await signedIn(page);
    await page.goto("/en/app/editor");
    const form = await addEvents(page);
    await search(form, "Mira");
    await panelOf(form)
      .getByRole("button", { name: feedLabel("en", "connectName", { name: "Mira Sonnfeld" }), exact: true })
      .click();
    await expect(panelOf(form).getByRole("switch").first()).toBeVisible();
    await visibleButton(form, m.app.edit.add).click();
    await expect(form).toBeHidden();
    const view = await visitorView(page, isMobile);
    await expect.poll(async () => (await drawnDays(view)).length).toBe(5);

    const origin = new URL(baseURL ?? "http://localhost:3100").origin;
    const seen = requests.get(page) ?? [];
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((url) => url.origin !== origin).map((url) => url.href)).toEqual([]);
    expect(seen.filter((url) => url.pathname.startsWith("/api/event-feeds") || url.pathname.startsWith("/api/maintenance")).map((url) => url.pathname)).toEqual([]);
  });
});
