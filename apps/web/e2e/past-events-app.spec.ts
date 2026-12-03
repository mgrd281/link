import AxeBuilder from "@axe-core/playwright";
import type { Block } from "@linkyo/blocks";
import type { Locator, Page } from "@playwright/test";
import { createTranslator } from "next-intl";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { createRealAccount, expect, realEnabled, seedPage, test, uniqueName } from "./real";

/**
 * Past events leave the page by themselves (ADR 0097). Demo build, desktop and mobile, with axe:
 *
 * 1. Shows added through the Add sheet, one ended and one upcoming: the page (the live preview on a laptop, "View my
 *    page" everywhere) draws only the upcoming one, and the block's row in the Page list says "1 show over".
 * 2. The events sheet marks the ended show ("Past", the note, the date's hint); "Remove past show" says so, hands focus
 *    to "Add show", and after Save the row's mark is gone.
 * 3. "Copy as a new show" adds the copy at the end, at its date field, without date and ticket link; Save asks for
 *    both, and with both filled in it saves.
 * 4. A block whose shows have all ended: Save says the block is not on the page (a Save with nothing changed says
 *    nothing); the page leaves it out and its row says "All shows over"; a section title over nothing else leaves
 *    with it and its row says so; a title with its own action, or over anything else, stays.
 * 5. The fictional pages never draw an ended day: the Poster sample, the /directions overview, the prototype
 *    dashboard (without a hydration error) and one example per language.
 * 6. axe on the open sheet, in en and ar, light and dark.
 * 7. At 320 px in German every mark in the Page list keeps all its words ("Alle Shows vorbei" wraps inside its mark).
 * 8. At 320 px in Arabic a Latin show name beside "Past" keeps its first letters and its place at the row's start.
 * 9. limits × past-events (PLAN §9.3): 50 dates, 8 of them ended. The folded sheet marks the 8 inside their toggles;
 *    "Remove past shows" keeps the open show open where it moved to; the page draws the 42 ahead.
 *
 * `@real` (a build with Supabase, the local stack, MAINTENANCE_SECRET and CRON_SECRET as local dummies): a seeded
 * page draws only its upcoming show and no orphan section title; the same 50 dates fold as the 42 ahead ("Show all
 * 42 dates"); the daily refresh answers 404 without a secret and 200 with either one.
 *
 * Every show date is computed from the test's own clock (`dayFromNow`): three days back has always ended under the
 * 36-hour rule, thirty days ahead never has while a test runs. No literal show date, so no test turns into a time bomb.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const STORAGE_KEY = "linkyo.demo.v1";
/** A ticket address the Add sheet knows (it opens the Events form with one show). */
const TICKET = "https://www.eventbrite.de/e/release-night-tickets-123456789";
/** React's hydration complaints, spelled out (development) or minified (production builds). */
const HYDRATION = /hydrat|Minified React error #(418|423|425)\b/i;

/** A day `days` from the test's own clock (YYYY-MM-DD, UTC). */
const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
/** Mirrors `EVENT_END_HOURS` (packages/blocks/src/events.ts): a day has ended 36 h after its UTC midnight. */
const hasEnded = (day: string) => Date.parse(`${day.slice(0, 10)}T00:00:00Z`) + 36 * 3_600_000 <= Date.now();

const fields = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.fields" });
const shows = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.shows" });
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

const visibleButton = (scope: Locator, name: string) => scope.getByRole("button", { name, exact: true }).locator("visible=true").first();
/** The toasts on screen. A modal sheet hides the page from screen readers, so they are found by markup. */
const toasts = (page: Page) => page.locator("[role=region][aria-label$='(F8)'] li[data-state=open]");
const rowOf = (page: Page, id: string) => page.locator(`li[data-row="${id}"]`);
const showRows = (form: Locator) => form.locator("ol > li");

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

async function signedIn(page: Page, locale: Locale = "en") {
  const name = `past-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Pasted links ask our server for a title; these tests need none (and no request leaves the machine).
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

/** The page's blocks in the demo store, replaced by these (read at the next navigation). */
async function seed(page: Page, blocks: readonly Record<string, unknown>[]) {
  await page.evaluate(
    ([key, next]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { blocks: unknown[] } }> };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      site.page.blocks = [...next];
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, blocks] as const,
  );
}

interface StoredBlock {
  id: string;
  type: string;
  items?: { date: string; city: string; url: string; name?: string }[];
}

/** The blocks of the demo account's page, as stored. */
const storedBlocks = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session?: { accountId: string }; sites?: Record<string, { page: { blocks: StoredBlock[] } }> };
    return db.session && db.sites ? (db.sites[db.session.accountId]?.page.blocks ?? []) : [];
  }, STORAGE_KEY);

interface ShowSeed {
  days: number;
  city: string;
  name?: string;
}

const show = ({ days, city, name }: ShowSeed) => ({
  date: dayFromNow(days),
  time: "20:00",
  ...(name ? { name } : {}),
  city,
  venue: "Halle am Fluss",
  url: `https://tickets.example.com/${city.toLowerCase()}`,
  status: "onsale",
});
const eventsBlock = (id: string, items: readonly ShowSeed[], title?: string) => ({ id, type: "events", visible: true, highlight: false, ...(title ? { title } : {}), items: items.map(show) });
const header = (id: string, title: string, action?: { label: string; url: string }) => ({ id, type: "header", visible: true, highlight: false, title, ...(action ? { action } : {}) });
const link = (id: string, title: string) => ({ id, type: "link", visible: true, highlight: false, title, url: `https://example.com/${id}` });

/** One show that ended three days ago (Rostock, "Release night") and one a month ahead (Leipzig). */
const MIXED = eventsBlock("ev-1", [
  { days: -3, city: "Rostock", name: "Release night" },
  { days: 30, city: "Leipzig" },
]);

/**
 * limits × past-events (PLAN §9.3): 50 shows ("Show 1" to "Show 50", a day apart), the first eight ended (ten to three
 * days back), the other 42 from three days ahead.
 */
const FIFTY = eventsBlock(
  "ev-50",
  Array.from({ length: 50 }, (_, index) => ({ days: index < 8 ? index - 10 : index - 5, city: `City ${String(index + 1)}`, name: `Show ${String(index + 1)}` })),
  "Tour",
);
/** A folded list's row toggles (ADR 0096), and which of them are open. */
const toggles = (form: Locator) => form.locator("ol > li > div > button[aria-expanded]");
const expanded = (form: Locator) => toggles(form).evaluateAll((buttons) => buttons.flatMap((button, index) => (button.getAttribute("aria-expanded") === "true" ? [index] : [])));

/** The Edit sheet of a seeded block, opened by its address (`?edit=`, ADR 0087). */
async function editSheet(page: Page, locale: Locale, id: string) {
  await page.goto(`/${locale}/app/editor?edit=${id}`);
  const form = page.getByRole("dialog", { name: fill(MESSAGES[locale].app.edit.editTitle, { type: MESSAGES[locale].dashboard.types.events }) });
  await expect(form).toBeVisible();
  return form;
}

/**
 * The page as visitors get it: the live preview beside the list on a laptop; on a phone, "View my page" (the
 * dashboard's own full page, which goes through the same renderer). The preview is inert, so it is read by text and
 * markup, not by roles.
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

/** The `[data-events]` days drawn in `scope`, and those of them that have ended. */
async function drawnDays(scope: Locator) {
  const days = await scope.locator("[data-events] time[datetime]").evaluateAll((times) => times.map((time) => time.getAttribute("datetime") ?? ""));
  return { days, ended: days.filter(hasEnded) };
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id} (${violation.impact ?? ""}): ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

test.describe("past shows in the dashboard (demo)", () => {
  test.skip(realEnabled, "Demo build only (no Supabase settings).");

  test("1. an ended and an upcoming show added: the page draws only the upcoming one, the row says 1 show over", async ({ page, isMobile }) => {
    const m = MESSAGES.en;
    const f = fields("en");
    await signedIn(page);
    await page.getByRole("button", { name: m.app.nav.add, exact: true }).locator("visible=true").first().click();
    const sheet = page.getByRole("dialog", { name: m.app.add.title });
    await sheet.getByLabel(m.app.add.pasteLabel).fill(TICKET);
    await sheet.getByRole("button", { name: m.app.add.addButton, exact: true }).click();
    const form = page.getByRole("dialog", { name: fill(m.app.edit.addTitle, { type: m.dashboard.types.events }) });
    await expect(form).toBeVisible();

    // The pasted show, three days back; then a second one a month ahead.
    await showRows(form).nth(0).getByLabel(f("date"), { exact: true }).fill(dayFromNow(-3));
    await showRows(form).nth(0).getByLabel(f("city"), { exact: true }).fill("Rostock");
    await form.getByRole("button", { name: f("addShow"), exact: true }).click();
    await expect(showRows(form)).toHaveCount(2);
    await showRows(form).nth(1).getByLabel(f("date"), { exact: true }).fill(dayFromNow(30));
    await showRows(form).nth(1).getByLabel(f("city"), { exact: true }).fill("Leipzig");
    await showRows(form).nth(1).getByLabel(f("tickets")).fill(`${TICKET}-leipzig`);
    // Marked before it is added: the past show's own badge.
    await expect(showRows(form).nth(0).getByText(f("showPast"), { exact: true })).toBeVisible();
    await visibleButton(form, m.app.edit.add).click();
    await expect(form).toBeHidden();
    // One show is upcoming: no "not on your page" note.
    await expect(toasts(page).filter({ hasText: f("savedAllPast") })).toHaveCount(0);

    await page.getByRole("link", { name: m.app.nav.page, exact: true }).locator("visible=true").first().click();
    await page.waitForURL("**/en/app/editor");
    // The store is written a moment after the sheet closes.
    await expect.poll(async () => (await storedBlocks(page)).find((block) => block.type === "events")?.items?.map((item) => item.city)).toEqual(["Rostock", "Leipzig"]);
    const stored = (await storedBlocks(page)).find((block) => block.type === "events");
    const row = rowOf(page, stored?.id ?? "");
    await expect(row.getByText(shows("en")("showsPast", { count: 1 }), { exact: true })).toBeVisible();
    // The row's summary names the upcoming city only.
    await expect(row).toContainText("Leipzig");
    await expect(row).not.toContainText("Rostock");

    const view = await visitorView(page, isMobile);
    await expect(view).toContainText("Leipzig");
    await expect(view).not.toContainText("Rostock");
    const { days, ended } = await drawnDays(view);
    expect(days).toEqual([dayFromNow(30)]);
    expect(ended).toEqual([]);
  });

  test("2. the sheet marks the ended show; Remove past show says so, focuses Add show, and Save clears the row's mark", async ({ page }) => {
    const m = MESSAGES.en;
    const f = fields("en");
    await signedIn(page);
    await seed(page, [MIXED]);
    const form = await editSheet(page, "en", "ev-1");

    await expect(showRows(form)).toHaveCount(2);
    await expect(form.getByText(f("pastShowsNote"))).toBeVisible();
    await expect(showRows(form).nth(0).getByText(f("showPast"), { exact: true })).toBeVisible();
    await expect(showRows(form).nth(1).getByText(f("showPast"), { exact: true })).toHaveCount(0);
    await expect(showRows(form).nth(0).getByText(f("datePast"))).toBeVisible();
    await expect(showRows(form).nth(1).getByText(f("datePast"))).toHaveCount(0);

    await form.getByRole("button", { name: f("removePastShows", { count: 1 }), exact: true }).click();
    await expect(showRows(form)).toHaveCount(1);
    await expect(form.getByRole("status").filter({ hasText: f("pastShowsRemoved", { count: 1 }) })).toHaveCount(1);
    await expect(form.getByRole("button", { name: f("addShow"), exact: true })).toBeFocused();
    // Nothing ended is left: no note, no badge, no Remove.
    await expect(form.getByText(f("pastShowsNote"))).toHaveCount(0);
    await expect(form.getByRole("button", { name: f("removePastShows", { count: 1 }), exact: true })).toHaveCount(0);

    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlocks(page)).find((block) => block.id === "ev-1")?.items?.map((item) => item.city)).toEqual(["Leipzig"]);
    await expect(rowOf(page, "ev-1")).toBeVisible();
    await expect(rowOf(page, "ev-1").getByText(shows("en")("showsPast", { count: 1 }), { exact: true })).toHaveCount(0);
  });

  test("3. Copy as a new show: the copy opens at its date, without date and ticket link; Save asks for both, then saves", async ({ page }) => {
    const m = MESSAGES.en;
    const f = fields("en");
    await signedIn(page);
    await seed(page, [MIXED]);
    const form = await editSheet(page, "en", "ev-1");

    await form.getByRole("button", { name: f("reuseShowFor", { name: "Release night" }), exact: true }).click();
    await expect(showRows(form)).toHaveCount(3);
    const copy = showRows(form).nth(2);
    const date = copy.getByLabel(f("date"), { exact: true });
    const ticket = copy.getByLabel(f("tickets"));
    await expect(date).toBeFocused();
    await expect(date).toHaveValue("");
    await expect(ticket).toHaveValue("");
    // The rest of the show comes along.
    await expect(copy.getByLabel(f("showName"))).toHaveValue("Release night");
    await expect(copy.getByLabel(f("city"), { exact: true })).toHaveValue("Rostock");
    await expect(copy.getByText(f("showPast"), { exact: true })).toHaveCount(0);

    // Save asks for both at once, and saves nothing yet.
    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeVisible();
    await expect(date).toHaveAttribute("aria-invalid", "true");
    await expect(ticket).toHaveAttribute("aria-invalid", "true");
    expect((await storedBlocks(page)).find((block) => block.id === "ev-1")?.items).toHaveLength(2);

    await date.fill(dayFromNow(60));
    await ticket.fill(`${TICKET}-encore`);
    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect
      .poll(async () => (await storedBlocks(page)).find((block) => block.id === "ev-1")?.items?.map((item) => [item.date, item.city, item.url]))
      .toEqual([
        [dayFromNow(-3), "Rostock", "https://tickets.example.com/rostock"],
        [dayFromNow(30), "Leipzig", "https://tickets.example.com/leipzig"],
        [dayFromNow(60), "Rostock", `${TICKET}-encore`],
      ]);
  });

  test("4. a block whose shows have all ended: the note after Save, the rows' marks, and the section titles", async ({ page, isMobile }) => {
    const m = MESSAGES.en;
    const f = fields("en");
    const s = shows("en");
    await signedIn(page);
    await seed(page, [
      header("h-tour", "On tour"),
      eventsBlock("ev-past", [
        { days: -3, city: "Rostock" },
        { days: -5, city: "Kiel" },
      ]),
      header("h-merch", "Merch", { label: "Shop", url: "https://shop.example.com" }),
      eventsBlock("ev-merch", [{ days: -4, city: "Bremen" }]),
      header("h-links", "Links"),
      link("l-press", "Press kit"),
    ]);
    const form = await editSheet(page, "en", "ev-past");
    await expect(form.getByText(f("allShowsPastNote"))).toBeVisible();
    // A block keeps one show: nothing to remove in one tap when every show has ended.
    await expect(form.getByRole("button", { name: f("removePastShows", { count: 2 }), exact: true })).toHaveCount(0);

    // A change saved: the note says the block is not on the page (and never says "saved").
    await showRows(form).nth(0).getByLabel(f("time"), { exact: true }).fill("21:00");
    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect(toasts(page).filter({ hasText: f("savedAllPast") })).toHaveCount(1);

    // Opened again and saved with nothing changed: no note.
    const row = rowOf(page, "ev-past");
    await row.locator("[data-row-edit]").click();
    await expect(form).toBeVisible();
    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeHidden();
    // Toasts come in a frame or two after a save; give a late one the time to show before saying there is none.
    await page.waitForTimeout(800);
    await expect(toasts(page).filter({ hasText: f("savedAllPast") })).toHaveCount(0);

    // The rows: the block says why it is not on the page, and so does the title over it; the titles with an action
    // or with something else under them say nothing.
    await expect(row.getByText(s("showsAllPast"), { exact: true })).toBeVisible();
    await expect(rowOf(page, "ev-merch").getByText(s("showsAllPast"), { exact: true })).toBeVisible();
    await expect(rowOf(page, "h-tour").getByText(s("headerShowsPast"), { exact: true })).toBeVisible();
    await expect(rowOf(page, "h-merch").getByText(s("headerShowsPast"), { exact: true })).toHaveCount(0);
    await expect(rowOf(page, "h-links").getByText(s("headerShowsPast"), { exact: true })).toHaveCount(0);
    // The row's summary still names every city: the mark explains.
    await expect(row).toContainText("Rostock");

    const view = await visitorView(page, isMobile);
    await expect(view.locator("[data-events]")).toHaveCount(0);
    await expect(view).not.toContainText("Rostock");
    await expect(view).not.toContainText("Bremen");
    const headings = view.locator("h2");
    await expect(headings.filter({ hasText: "On tour" })).toHaveCount(0);
    await expect(view).not.toContainText("On tour");
    await expect(headings.filter({ hasText: "Merch" }).first()).toBeAttached();
    await expect(view.getByText("Shop", { exact: true }).first()).toBeAttached();
    await expect(headings.filter({ hasText: "Links" }).first()).toBeAttached();
    await expect(view).toContainText("Press kit");
  });

  for (const locale of ["en", "ar"] as const) {
    test(`6. ${locale}: the open sheet with a past show passes axe, light and dark`, async ({ page }) => {
      test.setTimeout(120_000);
      const f = fields(locale);
      await signedIn(page, locale);
      await seed(page, [MIXED]);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        const form = await editSheet(page, locale, "ev-1");
        await expect(form.getByText(f("pastShowsNote"))).toBeVisible();
        await expect(showRows(form).nth(0).getByText(f("showPast"), { exact: true })).toBeVisible();
        await expect(form.getByRole("button", { name: f("removePastShows", { count: 1 }), exact: true })).toBeVisible();
        expect(await axe(page), `${locale} ${scheme}`).toEqual([]);
      }
    });
  }

  test("7. de at 320 px: every mark keeps all its words, wrapped inside the mark where even its own line is too narrow", async ({ page }) => {
    const s = shows("de");
    await signedIn(page, "de");
    await seed(page, [
      header("h-tour", "Tour"),
      eventsBlock("ev-past", [
        { days: -3, city: "Rostock" },
        { days: -5, city: "Kiel" },
      ]),
      eventsBlock("ev-old", [{ days: -4, city: "Bremen" }], "Alte Termine"),
      MIXED,
    ]);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/de/app/editor");
    await expect(rowOf(page, "h-tour").getByText(s("headerShowsPast"), { exact: true })).toBeVisible();
    await expect(rowOf(page, "ev-past").getByText(s("showsAllPast"), { exact: true })).toBeVisible();
    await expect(rowOf(page, "ev-old").getByText(s("showsAllPast"), { exact: true })).toBeVisible();
    await expect(rowOf(page, "ev-1").getByText(s("showsPast", { count: 1 }), { exact: true })).toBeVisible();
    // Nothing is cut: no badge, nothing inside one and no line of marks is wider than its own box (1 px for rounding).
    const clipped = await page.locator("li[data-row] span.inline-flex").evaluateAll((badges) =>
      badges
        .flatMap((badge) => [badge, ...Array.from(badge.querySelectorAll("*")), ...(badge.parentElement ? [badge.parentElement] : [])])
        .filter((element) => element.scrollWidth > element.clientWidth + 1)
        .map((element) => `${element.textContent}: ${String(element.scrollWidth)} > ${String(element.clientWidth)}`),
    );
    expect(clipped).toEqual([]);
  });

  test("9. limits × past-events: 50 dates, 8 of them ended, in the folded sheet, after Remove past shows and on the page", async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    const m = MESSAGES.en;
    const f = fields("en");
    await signedIn(page);
    await seed(page, [FIFTY]);
    const form = await editSheet(page, "en", "ev-50");

    // Folded (ADR 0096): one toggle per show and none open; the eight ended ones say Past inside their toggles.
    await expect(toggles(form)).toHaveCount(50);
    expect(await expanded(form)).toEqual([]);
    const marked = await toggles(form).evaluateAll((buttons, past) => buttons.flatMap((button, index) => (button.textContent.includes(past) ? [index] : [])), f("showPast"));
    expect(marked).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    await expect(form.getByText(f("pastShowsNote"))).toBeVisible();

    // Show 21 open; the past ones go in one tap, and the open show stays open where it moved to.
    await toggles(form).nth(20).click();
    await expect(toggles(form).nth(20)).toContainText("Show 21");
    await form.getByRole("button", { name: f("removePastShows", { count: 8 }), exact: true }).click();
    await expect(toggles(form)).toHaveCount(42);
    await expect(form.getByRole("status").filter({ hasText: f("pastShowsRemoved", { count: 8 }) })).toHaveCount(1);
    await expect(form.getByRole("button", { name: f("addShow"), exact: true })).toBeFocused();
    expect(await expanded(form)).toEqual([12]);
    await expect(toggles(form).nth(12)).toContainText("Show 21");
    await expect(toggles(form).filter({ hasText: f("showPast") })).toHaveCount(0);

    await visibleButton(form, m.app.edit.save).click();
    await expect(form).toBeHidden();
    await expect.poll(async () => (await storedBlocks(page)).find((block) => block.id === "ev-50")?.items?.length).toBe(42);
    await expect(rowOf(page, "ev-50")).toBeVisible();
    await expect(rowOf(page, "ev-50").getByText(shows("en")("showsPast", { count: 8 }), { exact: true })).toHaveCount(0);

    // The page draws the 42 upcoming dates. "View my page" folds them as visitors get them; the inert preview does not.
    const view = await visitorView(page, isMobile);
    const { days, ended } = await drawnDays(view);
    expect(days).toHaveLength(42);
    expect(days[0]).toBe(dayFromNow(3));
    expect(ended).toEqual([]);
    const summary = view.locator("[data-events] summary");
    if (isMobile) await expect(summary).toHaveText(fill(MESSAGES.en.creator.events.showAll, { count: 42 }));
    else await expect(summary).toHaveCount(0);
  });

  test("8. ar at 320 px: a Latin show name beside its Past mark keeps its first letters and sits at the row's start", async ({ page }) => {
    const f = fields("ar");
    await signedIn(page, "ar");
    await seed(page, [MIXED]);
    await page.setViewportSize({ width: 320, height: 800 });
    const form = await editSheet(page, "ar", "ev-1");
    const row = showRows(form).nth(0);
    const name = row.locator("[data-row-name]");
    await expect(name).toHaveText("Release night");
    await expect(row.getByText(f("showPast"), { exact: true })).toBeVisible();
    // Its own direction: cut, if at all, at the end of its Latin words ("Release n…"), never at their start.
    expect(await name.evaluate((element) => getComputedStyle(element).direction)).toBe("ltr");
    // At the row's start, which is its right edge in Arabic (the row's padding and border apart).
    const [nameBox, rowBox] = await Promise.all([name.boundingBox(), row.boundingBox()]);
    expect(nameBox && rowBox ? rowBox.x + rowBox.width - (nameBox.x + nameBox.width) : Number.NaN).toBeLessThanOrEqual(24);
  });
});

test.describe("fictional pages never draw an ended day (demo)", () => {
  test.skip(realEnabled, "Demo build only (no Supabase settings).");

  test("5. the Poster sample, the /directions overview and the prototype dashboard", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto("/en/directions/poster?chrome=0");
    let drawn = await drawnDays(page.locator("body"));
    expect(drawn.days.length).toBeGreaterThan(0);
    expect(drawn.ended).toEqual([]);

    await page.goto("/en/directions");
    drawn = await drawnDays(page.locator("body"));
    expect(drawn.days.length).toBeGreaterThan(0);
    expect(drawn.ended).toEqual([]);

    // The prototype dashboard's preview is server-rendered with the route's instant and hydrated with the same one.
    errors.length = 0;
    await page.goto("/en/directions/poster/dashboard");
    await page.waitForLoadState("networkidle");
    drawn = await drawnDays(page.locator(`aside[aria-label="${MESSAGES.en.dashboard.preview}"]`));
    expect(drawn.days.length).toBeGreaterThan(0);
    expect(drawn.ended).toEqual([]);
    expect(errors.filter((text) => HYDRATION.test(text))).toEqual([]);
  });

  // One example per language: German, English and Arabic.
  for (const path of ["/de/p/fc-kiezkicker", "/en/p/rafael-duarte", "/ar/p/karim-almansour"] as const) {
    test(`5. ${path}: its shows roll on, none ended`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      const drawn = await drawnDays(page.locator("body"));
      expect(drawn.days.length).toBeGreaterThan(0);
      expect(drawn.ended).toEqual([]);
    });
  }

  test("the daily refresh answers 404 without its secret", async ({ request }) => {
    test.skip(!!process.env.MAINTENANCE_SECRET || !!process.env.CRON_SECRET, "Runs where neither secret is set (the regular demo build).");
    for (const method of ["get", "post"] as const) {
      const response = await request[method]("/api/maintenance/refresh-pages", { headers: { authorization: "Bearer not-the-secret" } });
      expect(response.status(), method).toBe(404);
      expect(await response.text(), method).toBe("");
      expect(response.headers()["cache-control"], method).toContain("no-store");
    }
  });
});

test.describe("past shows on a real page @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

  test("draws only the upcoming show and no orphan section title @real", async ({ page }) => {
    const { username, email } = uniqueName("past");
    const blocks = [
      header("h-tour", "On tour"),
      eventsBlock("ev-past", [{ days: -3, city: "Rostock" }]),
      eventsBlock(
        "ev-dates",
        [
          { days: -4, city: "Kiel" },
          { days: 30, city: "Leipzig" },
        ],
        "Tour dates",
      ),
    ] as unknown as Block[];
    await createRealAccount({ email, username, locale: "en", onboarded: true, page: seedPage(username, "en", { displayName: "Mira Okafor" }, blocks) });
    const response = await page.goto(`/${username}`);
    expect(response?.status()).toBe(200);
    const body = page.locator("body");
    const drawn = await drawnDays(body);
    expect(drawn.days).toEqual([dayFromNow(30)]);
    await expect(page.getByRole("heading", { name: "Tour dates" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "On tour" })).toHaveCount(0);
    await expect(body).toContainText("Leipzig");
    await expect(body).not.toContainText("Rostock");
    await expect(body).not.toContainText("Kiel");
  });

  test("limits × past-events: 50 dates, 8 of them ended, fold as the 42 ahead @real", async ({ page }) => {
    const { username, email } = uniqueName("past-fold");
    await createRealAccount({ email, username, locale: "en", onboarded: true, page: seedPage(username, "en", { displayName: "Mira Okafor" }, [FIFTY] as unknown as Block[]) });
    const response = await page.goto(`/${username}`);
    expect(response?.status()).toBe(200);
    const events = page.locator("[data-events]");
    const drawn = await drawnDays(page.locator("body"));
    expect(drawn.days).toHaveLength(42);
    expect(drawn.days[0]).toBe(dayFromNow(3));
    expect(drawn.ended).toEqual([]);
    // Ten dates, then the rest behind the summary, which counts the upcoming ones only.
    await expect(events.locator("summary")).toHaveText(fill(MESSAGES.en.creator.events.showAll, { count: 42 }));
    await expect(events.locator("time[datetime]").locator("visible=true")).toHaveCount(10);
    await expect(page.locator("body")).not.toContainText("Show 8");
    await expect(page.locator("body")).toContainText("Show 9");
  });

  test("the daily refresh: 404 without a secret, 200 with MAINTENANCE_SECRET @real", async ({ request }) => {
    const secret = process.env.MAINTENANCE_SECRET ?? "";
    test.skip(secret === "", "Needs MAINTENANCE_SECRET (a local dummy).");
    // A page whose show ended inside the job's 26-hour window: the UTC day of 36 hours ago always has.
    const { username, email } = uniqueName("past-due");
    const day = new Date(Date.now() - 36 * 3_600_000).toISOString().slice(0, 10);
    const blocks = [{ ...eventsBlock("ev-due", [{ days: 0, city: "Kiel" }]), items: [{ ...show({ days: 0, city: "Kiel" }), date: day }] }] as unknown as Block[];
    await createRealAccount({ email, username, locale: "en", onboarded: true, page: seedPage(username, "en", {}, blocks) });

    const without = await request.post("/api/maintenance/refresh-pages");
    expect(without.status()).toBe(404);
    expect(await without.text()).toBe("");
    const wrong = await request.post("/api/maintenance/refresh-pages", { headers: { authorization: "Bearer not-the-secret" } });
    expect(wrong.status()).toBe(404);

    const response = await request.post("/api/maintenance/refresh-pages", { headers: { authorization: `Bearer ${secret}` } });
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    const answer = (await response.json()) as { ok: boolean; pages: number; capped: boolean; creators?: string };
    expect(answer.ok).toBe(true);
    expect(answer.creators).toBeUndefined();
    expect(answer.capped).toBe(false);
    // At least the page seeded above (other tests' pages may be due as well).
    expect(answer.pages).toBeGreaterThanOrEqual(1);
  });

  test("the daily refresh: Vercel Cron's GET with CRON_SECRET answers 200 @real", async ({ request }) => {
    const secret = process.env.CRON_SECRET ?? "";
    test.skip(secret === "", "Needs CRON_SECRET (a local dummy).");
    expect((await request.get("/api/maintenance/refresh-pages")).status()).toBe(404);
    const response = await request.get("/api/maintenance/refresh-pages", { headers: { authorization: `Bearer ${secret}` } });
    expect(response.status()).toBe(200);
    expect(((await response.json()) as { ok: boolean }).ok).toBe(true);
  });
});
