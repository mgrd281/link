import type { Locator, Page } from "@playwright/test";

import { sitePath } from "../src/i18n/pathnames";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import {
  bookingSecretKnown,
  bookingsOn,
  nextAddress,
  removeBookingAccount,
  seedBookingAccount,
  type BookingAccount,
} from "./bookings";
import { focusAgain, ready, toasts, visibleButton } from "./bookings-dashboard";
import {
  ageCalendar,
  berlinEvent,
  book,
  busyRows,
  calendarMode,
  calendarsMocked,
  connection,
  dayAhead,
  letSignIn,
  mockCalendar,
  offeredTimes,
  serveCalendar,
  sql,
} from "./calendars";
import { field, literal } from "./db";
import { expect, realEnabled, signIn, test } from "./real";

/**
 * Optionen › Kalender with a real account (ADR 0110 §13, §14; plan phase B7): the owner's own functions as the signed-in
 * user, the first read and "Neu lesen" through `POST /api/bookings/owner`, and calendars at the local stand-in
 * (e2e/mocks/calendar.handler.mjs). Each step is checked where it counts: in the database and in the times a visitor is
 * offered. The same screens with the demo's client, in three languages and at every width, are in
 * e2e/bookings-calendars-app.spec.ts.
 *
 * The clock is the real one, so a test makes a calendar old by setting its row back. A run of the job in another
 * worker (e2e/bookings-calendars-real.spec.ts) may read this spec's calendar first: it finds the same, and the owner's
 * own read then says "Gerade erst gelesen", so a step that reads tries again until the row says what came of it.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");
test.skip(!calendarsMocked, "Needs E2E_MOCKS=1 and BOOKING_CALENDAR_TEST_PORT on the stand-in's port.");

test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

const WORDS = de.app.bookings.options.calendars;

const accounts: BookingAccount[] = [];
test.afterEach(async () => {
  for (const account of accounts.splice(0)) await removeBookingAccount(account);
});

/** Signs in a fresh account whose bookings are on, and opens Optionen. */
async function openOptions(page: Page): Promise<BookingAccount> {
  const account = await seedBookingAccount({ prefix: "calapp" });
  accounts.push(account);
  await letSignIn(account);
  await signIn(page, account.email, "/de/app/bookings/options");
  await page.waitForURL("**/de/app/bookings/options");
  await ready(page, "options");
  return account;
}

const group = (page: Page) => page.locator("#kalender");
const row = (page: Page) => group(page).locator("[data-calendar]");
const feed = (page: Page) => group(page).locator("[data-calendar-feed]");

/** "Neu lesen" until the row holds `text`: a read of another worker's job counts as well. */
async function readUntil(page: Page, status: "read" | "unread", text: string): Promise<void> {
  await expect(async () => {
    await row(page).getByRole("button", { name: WORDS.readAgain }).click();
    await expect(row(page)).toHaveAttribute("data-calendar-status", status, { timeout: 3_000 });
    await expect(row(page)).toContainText(text, { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
}

/** The choice of what the page does while a calendar cannot be read. */
const staleChoice = (page: Page, label: string): Locator =>
  group(page).locator("label").filter({ hasText: label });

const settingsOf = async (account: BookingAccount) => {
  const read = await sql(
    `select 'stale', busy_stale from public.booking_settings where profile_id = ${literal(account.id)};
select 'feed', feed_token_hash is not null from public.booking_settings where profile_id = ${literal(account.id)};`,
  );
  return { stale: field(read, "stale"), feed: field(read, "feed") === "t" };
};

test.describe("Optionen › Kalender with a real account @real", () => {
  test("add, read, stale note, busy_stale, remove @real", async ({ page, request, baseURL, isMobile }) => {
    test.setTimeout(120_000);
    const account = await openOptions(page);
    const day = dayAhead(3);
    const calendar = mockCalendar();
    await serveCalendar(
      calendar,
      berlinEvent(dayAhead(0), "10:00", "11:00", "RRULE:FREQ=DAILY;COUNT=10", "SUMMARY:Zahnarzt"),
    );
    await expect(group(page).locator("[data-calendars-empty]")).toHaveText(WORDS.empty);

    // Added with its webcal address and a name; the first read follows by itself.
    await group(page).getByRole("button", { name: WORDS.add }).click();
    const sheet = page.getByRole("dialog", { name: WORDS.sheet.title });
    await sheet
      .getByRole("textbox", { name: WORDS.sheet.url })
      .fill(calendar.url.replace("https:", "webcal:"));
    await sheet.getByRole("textbox", { name: WORDS.sheet.label }).fill("Privat");
    await visibleButton(sheet, WORDS.sheet.submit).click();
    await expect(sheet).toBeHidden();
    await expect(toasts(page).filter({ hasText: WORDS.added })).toBeVisible();
    await expect(row(page)).toHaveCount(1);
    await expect(async () => {
      await focusAgain(page);
      await expect(row(page)).toHaveAttribute("data-calendar-status", "read", { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await expect(row(page)).toContainText("Privat");
    await expect(row(page)).toContainText(calendar.host);
    await expect(row(page)).toContainText(/Gelesen um \d{2}:\d{2} · 10 belegte Zeiten/);
    const id = (await row(page).getAttribute("data-calendar")) ?? "";
    expect(await connection(id)).toMatchObject({ state: "ok", events: 10 });
    // The visitor is offered nothing then; nobody is shown the address or what the event is.
    expect((await offeredTimes(request, account, day))[0]?.times).not.toContain("10:00");
    const html = await page.content();
    expect(html).not.toContain(`/c/${calendar.name}`);
    expect(html).not.toContain("Zahnarzt");

    // At once again: too soon.
    await row(page).getByRole("button", { name: WORDS.readAgain }).click();
    await expect(toasts(page).filter({ hasText: WORDS.readTooSoon })).toBeVisible();

    // The week shows the busy time beside a booking (from lg; a phone has the agenda, and an account without a booking
    // an empty one).
    if (!isMobile) {
      expect((await book(request, baseURL, account, day, "14:00")).response.status()).toBe(201);
      await page.goto("/de/app/bookings");
      await ready(page, "overview");
      const busy = page.locator("[data-time-grid] [data-cell=busy]");
      await expect(busy.first()).toContainText("Belegt 10:00–11:00");
      await page.goto("/de/app/bookings/options");
      await ready(page, "options");
    }

    // 45 minutes without a good read and a server that fails: the note says since when, why, and what it means.
    await calendarMode(calendar, { status: 500 });
    await ageCalendar(id, 45);
    const since = new Intl.DateTimeFormat("de-DE", {
      timeZone: "Europe/Berlin",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date((await connection(id))?.last_ok_at ?? ""));
    await readUntil(page, "unread", WORDS.errors.http_error);
    await expect(row(page).getByText(WORDS.stale.replace("{since}", since), { exact: true })).toBeVisible();
    await expect(row(page)).toContainText(WORDS.staleOpen);
    expect(await connection(id)).toMatchObject({ state: "stale", last_error: "http_error" });
    // The last copy holds meanwhile.
    const [open] = await offeredTimes(request, account, day);
    expect(open?.state).toBe("open");
    expect(open?.times).not.toContain("10:00");

    // "Keine Zeiten anbieten": saved, said in the note, and true for a visitor.
    await staleChoice(page, WORDS.staleChoiceClosed).click();
    await expect(toasts(page).filter({ hasText: WORDS.saved })).toBeVisible();
    await expect(row(page)).toContainText(WORDS.staleClosed);
    await expect(group(page).getByRole("radio", { name: WORDS.staleChoiceClosed })).toBeChecked();
    expect((await settingsOf(account)).stale).toBe("closed");
    expect(await offeredTimes(request, account, day)).toEqual([{ day, state: "full", times: [] }]);

    // The calendar answers again: read, and the times are back.
    await calendarMode(calendar, { status: 200 });
    await ageCalendar(id, 45);
    await readUntil(page, "read", "10 belegte Zeiten");
    const [back] = await offeredTimes(request, account, day);
    expect(back?.times).toContain("12:00");
    expect(back?.times).not.toContain("10:00");

    // Removed after a question: the row, the address and the times are gone.
    await row(page).getByRole("button", { name: WORDS.remove, exact: true }).click();
    const dialog = page.getByRole("alertdialog", { name: WORDS.removeTitle.replace("{label}", "Privat") });
    await expect(dialog).toContainText(WORDS.removeText);
    await dialog.getByRole("button", { name: WORDS.remove, exact: true }).click();
    await expect(toasts(page).filter({ hasText: WORDS.removed })).toBeVisible();
    await expect(row(page)).toHaveCount(0);
    await expect(group(page).locator("[data-calendars-empty]")).toBeVisible();
    expect(await connection(id)).toBeNull();
    expect(await busyRows(id)).toEqual([]);
    expect((await offeredTimes(request, account, day))[0]?.times).toContain("10:00");
  });

  test("the feed's address shows once, opens, is replaced and ends @real", async ({ page, request }) => {
    const account = await openOptions(page);
    const status = async (address: string) =>
      (
        await request.get(address.replace("https:", "http:"), {
          headers: { "x-forwarded-for": nextAddress() },
        })
      ).status();
    const address = async () => {
      const shown = feed(page).getByRole("textbox", { name: WORDS.feedAddress });
      await expect(shown).toHaveValue(/^https:\/\/[^/]+\/api\/booking-feed\/[0-9a-f]{64}$/);
      return shown.inputValue();
    };
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "none");
    await feed(page).getByRole("button", { name: WORDS.feedCreate }).click();
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "new");
    const first = await address();
    expect(await status(first)).toBe(200);
    expect((await settingsOf(account)).feed).toBe(true);

    // Never again after a reload: only that it runs, since when, and a new one.
    await page.reload();
    await ready(page, "options");
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "active");
    const today = new Intl.DateTimeFormat("de-DE", {
      timeZone: "Europe/Berlin",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date());
    await expect(feed(page)).toContainText(WORDS.feedActive.replace("{date}", today));
    expect(await page.content()).not.toContain(first.slice(-64));

    await feed(page).getByRole("button", { name: WORDS.feedRotate }).click();
    await page
      .getByRole("alertdialog", { name: WORDS.feedRotateTitle })
      .getByRole("button", { name: WORDS.feedRotate })
      .click();
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "new");
    const second = await address();
    expect(second).not.toBe(first);
    expect([await status(first), await status(second)]).toEqual([404, 200]);

    await page.reload();
    await ready(page, "options");
    await feed(page).getByRole("button", { name: WORDS.feedStop }).click();
    await page
      .getByRole("alertdialog", { name: WORDS.feedStopTitle })
      .getByRole("button", { name: WORDS.feedStop })
      .click();
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "none");
    expect(await status(second)).toBe(404);
    expect((await settingsOf(account)).feed).toBe(false);
  });

  test("the e-mail's link lands on Kalender; the help link leads to its article @real", async ({ page }) => {
    await openOptions(page);
    // From another page, as from the mail: the same page's address with another hash loads nothing.
    await page.goto("/de/app/bookings/hours");
    await ready(page, "hours");
    await page.goto("/de/app/bookings/options#kalender");
    await ready(page, "options");
    await expect(
      group(page).getByRole("heading", { level: 2, name: WORDS.title, exact: true }),
    ).toBeFocused();
    await expect(group(page)).toBeInViewport();
    const help = group(page).getByRole("link", { name: WORDS.helpLink });
    await expect(help).toHaveAttribute("href", "/de/hilfe#kalender");
    await help.click();
    await page.waitForURL("**/de/hilfe#kalender");
    await expect(page.locator("#kalender")).toContainText(de.help.articles.kalender.title);
  });

  test("the help lists the article in three languages and connects no Google or Microsoft account @real", async ({
    page,
  }) => {
    const services = "(google|microsoft|outlook|icloud)";
    const connect = "(verbinden|connect|ربط)";
    const offer = new RegExp(`${services}[^.]{0,40}${connect}|${connect}[^.]{0,40}${services}`, "i");
    for (const [locale, words] of [
      ["de", de],
      ["en", en],
      ["ar", ar],
    ] as const) {
      await page.goto(`/${locale}${sitePath(locale, "/hilfe#kalender")}`);
      const article = page.locator("#kalender");
      const { title, body } = words.help.articles.kalender;
      await expect(article, locale).toContainText(title);
      await expect(article.getByText(body[0] ?? "", { exact: true }), locale).toBeVisible();
      expect(await article.textContent(), locale).not.toMatch(offer);
      const links = await page
        .locator("a[href]")
        .evaluateAll((all) => all.map((link) => new URL((link as HTMLAnchorElement).href).host));
      for (const host of ["accounts.google.com", "login.microsoftonline.com", "login.live.com"])
        expect(links, locale).not.toContain(host);
    }
  });
});
