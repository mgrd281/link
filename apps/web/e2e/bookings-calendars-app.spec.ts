import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { bookingsOn } from "./bookings";
import {
  actions,
  focusAgain,
  gaps,
  openBooking,
  openDemo,
  PANE_PATH,
  PANES,
  PINNED,
  ready,
  sideways,
  smallTargets,
  toasts,
  visibleButton,
  withoutAgreement,
} from "./bookings-dashboard";
import {
  applyCell,
  axe,
  capture,
  heightFor,
  MATRIX_LOCALES,
  MATRIX_SCHEMES,
  MATRIX_WIDTHS,
  runningAnimations,
  settle,
  type Cell,
  type MatrixLocale,
} from "./matrix";
import { realEnabled } from "./real";

/**
 * Optionen › Kalender (ADR 0110 §13, §14; plan B7), with the demo's client: the bookings as an address the owner's
 * calendar app subscribes to, and up to three calendars whose busy times close the page's. The clock is pinned to Monday
 * 10 May 2027, 09:20 in Berlin, and a test moves it where a calendar has to grow old. The same acceptance with real
 * accounts and a calendar that is really read is in e2e/bookings-calendars-real-app.spec.ts.
 *
 * What the demo's calendars do (features/app/bookings/demo-client.ts): each read finds twelve busy times; one whose host
 * contains "fail" is read once and never again; once a calendar was read, every Thursday 16:30–17:30 and every whole
 * Saturday are busy.
 */

test.skip(
  realEnabled,
  "Demo accounts: the real build signs up through Supabase (e2e/bookings-calendars-real-app.spec.ts).",
);
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");

test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

const WORDS = {
  de: de.app.bookings.options.calendars,
  en: en.app.bookings.options.calendars,
  ar: ar.app.bookings.options.calendars,
} as const;
const EDIT = { de: de.app.edit, en: en.app.edit, ar: ar.app.edit } as const;
const MINUTE = 60_000;

const GOOGLE = "https://calendar.google.com/calendar/ical/geheim-4711/basic.ics";
const ICLOUD = "webcal://p42-caldav.icloud.com/published/2/geheim-4712";
const OUTLOOK = "https://outlook.office365.com/owa/calendar/geheim-4713/calendar.ics";
const FAILING = "https://fail.example.org/geheim-4714.ics";

/** "Gelesen um 09:20 · 12 belegte Zeiten", whatever the minute. */
const READ: Record<MatrixLocale, RegExp> = {
  de: /^Gelesen um \d{2}:\d{2} · 12 belegte Zeiten$/,
  en: /^Read at \d{1,2}:\d{2}(\s?[ap]m)? · 12 busy times$/i,
  ar: /^قُرئ في .*\d{1,2}:\d{2}.* · 12 وقتًا مشغولًا$/,
};

const group = (page: Page) => page.locator("#kalender");
const calendars = (page: Page) => group(page).locator("[data-calendar]");
const feed = (page: Page) => group(page).locator("[data-calendar-feed]");
const addButton = (page: Page, locale: MatrixLocale = "de") =>
  group(page).getByRole("button", { name: WORDS[locale].add, exact: true });
/** The browser's clock, moved on from where it stands. */
const later = async (page: Page, minutes: number) =>
  page.clock.setSystemTime(new Date((await page.evaluate(() => Date.now())) + minutes * MINUTE));

async function openOptions(page: Page, locale: MatrixLocale = "de"): Promise<void> {
  await page.goto(`/${locale}/app/bookings/options`);
  await ready(page, "options");
}

async function openAddSheet(page: Page, locale: MatrixLocale = "de"): Promise<Locator> {
  await addButton(page, locale).click();
  const sheet = page.getByRole("dialog", { name: WORDS[locale].sheet.title });
  await expect(sheet.locator("[data-calendar-add]")).toBeVisible();
  return sheet;
}
const addressField = (sheet: Locator, locale: MatrixLocale = "de") =>
  sheet.getByRole("textbox", { name: WORDS[locale].sheet.url });
const nameField = (sheet: Locator, locale: MatrixLocale = "de") =>
  sheet.getByRole("textbox", { name: WORDS[locale].sheet.label });

/** Adds a calendar and waits for its row, read once. */
async function addCalendar(
  page: Page,
  address: string,
  { label, locale = "de" }: { label?: string; locale?: MatrixLocale } = {},
): Promise<Locator> {
  const before = await calendars(page).count();
  const sheet = await openAddSheet(page, locale);
  await addressField(sheet, locale).fill(address);
  if (label !== undefined) await nameField(sheet, locale).fill(label);
  await visibleButton(sheet, WORDS[locale].sheet.submit).click();
  await expect(sheet).toBeHidden();
  await expect(calendars(page)).toHaveCount(before + 1);
  const row = calendars(page).last();
  await expect(row).toHaveAttribute("data-calendar-status", "read");
  return row;
}

/** One calendar as the demo keeps it; the times are minutes before now. */
interface DemoCalendar {
  label: string;
  host: string;
  state: "ok" | "stale" | "broken";
  read: number;
  ok: number;
  error: string | null;
}

/** Three calendars at once: one read, one that has not answered for 40 minutes, one whose address no longer works. */
const THREE: Record<MatrixLocale, readonly DemoCalendar[]> = {
  de: [
    { label: "Arbeit", host: "calendar.google.com", state: "ok", read: 2, ok: 2, error: null },
    {
      label: "Familie und Vereinstermine am Wochenende",
      host: "p42-caldav.icloud.com",
      state: "stale",
      read: 5,
      ok: 40,
      error: "timeout",
    },
    { label: "Outlook", host: "outlook.office365.com", state: "broken", read: 5, ok: 2_900, error: "gone" },
  ],
  en: [
    { label: "Work", host: "calendar.google.com", state: "ok", read: 2, ok: 2, error: null },
    {
      label: "Family and the club's weekend events",
      host: "p42-caldav.icloud.com",
      state: "stale",
      read: 5,
      ok: 40,
      error: "timeout",
    },
    { label: "Outlook", host: "outlook.office365.com", state: "broken", read: 5, ok: 2_900, error: "gone" },
  ],
  ar: [
    { label: "العمل", host: "calendar.google.com", state: "ok", read: 2, ok: 2, error: null },
    {
      label: "العائلة ومواعيد النادي في نهاية الأسبوع",
      host: "p42-caldav.icloud.com",
      state: "stale",
      read: 5,
      ok: 40,
      error: "timeout",
    },
    { label: "Outlook", host: "outlook.office365.com", state: "broken", read: 5, ok: 2_900, error: "gone" },
  ],
};

/** Writes the demo's calendars and ends its feed, then opens Optionen on them. */
async function withCalendars(
  page: Page,
  list: readonly DemoCalendar[],
  locale: MatrixLocale = "de",
): Promise<void> {
  await page.evaluate((entries) => {
    const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as {
      session?: { accountId?: string };
    };
    const key = `linkyo.demoBookings.${demo.session?.accountId ?? ""}`;
    const data = JSON.parse(localStorage.getItem(key) ?? "{}") as {
      calendars: unknown[];
      settings: Record<string, unknown>;
    };
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    data.calendars = entries.map((entry, index) => ({
      id: `00000000-0000-4000-8000-00000000000${String(index)}`,
      label: entry.label,
      host: entry.host,
      mark: `mark-${String(index)}`,
      state: entry.state,
      lastReadAt: ago(entry.read),
      lastOkAt: ago(entry.ok),
      lastError: entry.error,
      events: 12,
      createdAt: ago(10_000),
    }));
    data.settings = { ...data.settings, feed: false, feedSince: null };
    localStorage.setItem(key, JSON.stringify(data));
  }, list);
  await openOptions(page, locale);
  await expect(calendars(page)).toHaveCount(list.length);
}

/** Whether a text stands anywhere this browser keeps or shows things: the page's HTML, its storage. */
const keeps = (page: Page, text: string) =>
  page.evaluate(
    (needle) =>
      document.documentElement.outerHTML.includes(needle) ||
      [localStorage, sessionStorage].some((store) =>
        Object.values(store).some((value) => String(value).includes(needle)),
      ),
    text,
  );

test.describe("Kalender in de, en and ar", () => {
  for (const locale of MATRIX_LOCALES) {
    test(`${locale}: #kalender leads to the group; a calendar is added, read at once and shown with its name and server, never with its address`, async ({
      page,
    }) => {
      const words = WORDS[locale];
      await openDemo(page, { locale });
      await page.goto(`/${locale}/app/bookings/options#kalender`);
      await ready(page, "options");
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      // The e-mail about a calendar leads here: the group's title is in view with the focus, and a reload starts afresh.
      const title = group(page).getByRole("heading", { name: words.title, level: 2, exact: true });
      await expect(title).toBeFocused();
      await expect(title).toBeInViewport();
      await expect.poll(() => new URL(page.url()).hash).toBe("");
      for (const name of [words.feedTitle, words.busyTitle])
        await expect(group(page).getByRole("heading", { name, level: 3, exact: true })).toBeVisible();
      await expect(group(page).locator("[data-calendars-empty]")).toHaveText(words.empty);
      for (const setting of [words.feedNames, words.allDay])
        await expect(group(page).getByRole("switch", { name: setting })).toBeVisible();

      const row = await addCalendar(page, GOOGLE, { locale, label: locale === "ar" ? "العمل" : "Büro" });
      await expect(toasts(page).filter({ hasText: words.added })).toBeVisible();
      await expect(row.getByText(READ[locale])).toBeVisible();
      await expect(row.getByText(locale === "ar" ? "العمل" : "Büro", { exact: true })).toBeVisible();
      // The server reads left to right in every language, and is all that is left of the address.
      const host = row.getByText("calendar.google.com", { exact: true });
      await expect(host).toBeVisible();
      expect(await host.evaluate((element) => getComputedStyle(element).direction)).toBe("ltr");
      expect(await keeps(page, "geheim-4711")).toBe(false);
      await page.reload();
      await ready(page, "options");
      await expect(calendars(page).getByText(READ[locale])).toBeVisible();
      expect(await keeps(page, "geheim-4711")).toBe(false);
    });
  }
});

test.describe("Belegte Zeiten aus deinen Kalendern", () => {
  const words = WORDS.de;

  test("a calendar that stops answering says since when after 30 minutes and what that means for the page, whichever way the owner chose; closed, no time is offered", async ({
    page,
  }) => {
    await openDemo(page);
    await openOptions(page);
    const row = await addCalendar(page, FAILING);
    // Without a name of its own it carries its server's, once.
    await expect(row.getByText("fail.example.org", { exact: true })).toHaveCount(1);
    const open = group(page).getByRole("radio", { name: words.staleChoiceOpen });
    const closed = group(page).getByRole("radio", { name: words.staleChoiceClosed });
    await expect(open).toBeChecked();

    // 20 minutes on its first read still holds.
    await later(page, 20);
    await focusAgain(page);
    await expect(row.getByText(READ.de)).toBeVisible();
    await expect(row).toHaveAttribute("data-calendar-status", "read");

    await later(page, 11);
    await focusAgain(page);
    await expect(row).toHaveAttribute("data-calendar-status", "unread");
    await expect(row.getByText(/^Kalender seit 10\. Mai um 09:2\d nicht gelesen$/)).toBeVisible();
    await expect(row.getByText(words.staleOpen)).toBeVisible();
    await expect(row.getByText(words.errors.timeout)).toBeVisible();
    await expect(row.getByText(READ.de)).toHaveCount(0);

    await closed.check();
    await expect(toasts(page).filter({ hasText: words.saved })).toBeVisible();
    await expect(closed).toBeChecked();
    await expect(row.getByText(words.staleClosed)).toBeVisible();
    await expect(row.getByText(words.staleOpen)).toHaveCount(0);
    await page.reload();
    await ready(page, "options");
    await expect(row.getByText(words.staleClosed)).toBeVisible();

    // Moving a booking is offered no time now; with "Weiter Zeiten anbieten" there are times again.
    const times = async () => {
      await page.goto("/de/app/bookings");
      await ready(page, "overview");
      const sheet = await openBooking(page, "Sara Haddad");
      await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
      return sheet.locator("[data-move-view]");
    };
    await expect((await times()).getByText("An diesem Tag ist keine Zeit frei.")).toBeVisible();
    await openOptions(page);
    await open.check();
    await expect(row.getByText(words.staleOpen)).toBeVisible();
    await expect((await times()).locator("input[name=move-times]").first()).toBeAttached();
  });

  test("Neu lesen reads at once, at most once a minute; Entfernen asks first and takes the calendar and its times away", async ({
    page,
  }) => {
    await openDemo(page);
    await openOptions(page);
    const row = await addCalendar(page, GOOGLE, { label: "Büro" });
    const again = row.getByRole("button", { name: words.readAgain, exact: true });
    await again.click();
    await expect(toasts(page).filter({ hasText: words.readTooSoon })).toBeVisible();
    const minute = (await row.getByText(READ.de).textContent()) ?? "";
    await later(page, 5);
    await again.click();
    await expect(row.getByText(READ.de)).not.toHaveText(minute);
    // Said for screen readers too.
    await expect(page.locator("[data-bookings-live]")).toHaveText(READ.de);

    const remove = row.getByRole("button", { name: words.remove, exact: true });
    await expect(remove).toHaveAccessibleDescription(/Büro/);
    await remove.click();
    const dialog = page.getByRole("alertdialog", { name: words.removeTitle.replace("{label}", "Büro") });
    await expect(dialog).toContainText(words.removeText);
    await dialog.getByRole("button", { name: EDIT.de.cancel, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(calendars(page)).toHaveCount(1);
    await remove.click();
    await dialog.getByRole("button", { name: words.remove, exact: true }).click();
    await expect(toasts(page).filter({ hasText: words.removed })).toBeVisible();
    await expect(calendars(page)).toHaveCount(0);
    await expect(group(page).locator("[data-calendars-empty]")).toBeVisible();
    // The button that asked is gone with its row: the focus goes on from the group's title.
    await expect(page.locator("#bookings-calendars-busy")).toBeFocused();
  });

  test("three calendars at most: the fourth is not offered, and why stands beside the button", async ({
    page,
  }) => {
    await openDemo(page);
    await openOptions(page);
    const add = addButton(page);
    await addCalendar(page, GOOGLE);
    await addCalendar(page, ICLOUD);
    await expect(add).toBeEnabled();
    await expect(group(page).getByText(words.max, { exact: true })).toHaveCount(0);
    await addCalendar(page, OUTLOOK);
    // Each carries the name of the service its address belongs to.
    for (const [index, name] of ["Google", "iCloud", "Outlook"].entries())
      await expect(calendars(page).nth(index).getByText(name, { exact: true })).toBeVisible();
    await expect(add).toBeDisabled();
    await expect(add).toHaveAccessibleDescription(words.max);
    await expect(group(page).getByText(words.max, { exact: true })).toBeVisible();
    // The button can take the focus, but a press opens nothing.
    await add.focus();
    await expect(add).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await calendars(page).first().getByRole("button", { name: words.remove, exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: words.remove, exact: true }).click();
    await expect(calendars(page)).toHaveCount(2);
    await expect(add).toBeEnabled();
  });

  test("the add sheet refuses at the field what cannot work, warns about an iCloud link, and forgets the address when it closes", async ({
    page,
  }) => {
    await openDemo(page);
    await openOptions(page);
    await addCalendar(page, GOOGLE);
    const sheet = await openAddSheet(page);
    const field = addressField(sheet);
    const submit = visibleButton(sheet, words.sheet.submit);
    const warning = sheet.getByText(words.sheet.icloudWarning);
    for (const wrong of ["", "http://example.org/kalender.ics", "calendar.google.com/basic.ics"]) {
      await field.fill(wrong);
      await submit.click();
      await expect(field, wrong).toHaveAttribute("aria-invalid", "true");
      await expect(field, wrong).toBeFocused();
      await expect(sheet.getByText(words.sheet.errors.url), wrong).toBeVisible();
    }
    // The same calendar again, by its other scheme.
    await field.fill(GOOGLE.replace("https://", "webcal://"));
    await expect(warning).toHaveCount(0);
    await submit.click();
    await expect(sheet.getByText(words.sheet.errors.duplicate)).toBeVisible();
    await expect(field).toBeFocused();

    // Only a host of icloud.com is one.
    await field.fill("https://p42-caldav.icloud.com.example.org/x.ics");
    await expect(warning).toHaveCount(0);
    await field.fill("https://example.org/icloud.com/x.ics");
    await expect(warning).toHaveCount(0);
    await field.fill(ICLOUD);
    await expect(warning).toBeVisible();

    // Where the address is, for each service.
    const where = sheet.getByRole("button", { name: words.sheet.where });
    await expect(where).toHaveAttribute("aria-expanded", "false");
    await where.click();
    for (const text of [words.sheet.whereGoogle, words.sheet.whereOutlook, words.sheet.whereIcloud])
      await expect(sheet.getByText(text)).toBeVisible();

    // A typed address does not go without a word.
    await visibleButton(sheet, EDIT.de.cancel).click();
    await page.getByRole("alertdialog", { name: EDIT.de.discardTitle }).getByRole("button", { name: EDIT.de.discard, exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(addButton(page)).toBeFocused();
    await expect(calendars(page)).toHaveCount(1);
    await openAddSheet(page);
    await expect(field).toHaveValue("");
    expect(await keeps(page, "geheim-4712")).toBe(false);
  });

  test("the week and the offered times leave the busy times out; whole days only while they block the day", async ({
    page,
    isMobile,
  }) => {
    await openDemo(page);
    const busy = page.locator("[data-time-grid] [data-cell=busy]");
    const week = async () => {
      await page.goto("/de/app/bookings");
      await ready(page, "overview");
      if (!isMobile) await expect(page.locator("[data-time-grid]")).toBeVisible();
    };
    /** Thursday 13 May's times for Sara's half hour, as wall clocks in Berlin. */
    const thursday = async () => {
      const sheet = await openBooking(page, "Sara Haddad");
      await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
      const times = sheet.locator("[data-move-view] input[name=move-times]");
      await expect(times.first()).toBeAttached();
      return times.evaluateAll((inputs) =>
        inputs.map((input) =>
          new Date((input as HTMLInputElement).value).toLocaleTimeString("de-DE", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Europe/Berlin",
          }),
        ),
      );
    };
    // A phone has no week (it reads the agenda alone); its offered times say the same.
    if (!isMobile) await expect(busy).toHaveCount(0);
    expect(await thursday()).toEqual(expect.arrayContaining(["16:00", "16:30", "17:00", "17:30"]));

    await openOptions(page);
    await addCalendar(page, GOOGLE);
    await week();
    if (!isMobile) {
      await expect(busy).toHaveCount(2);
      await expect(
        page.getByRole("group", { name: "Donnerstag, 13. Mai" }).locator("[data-cell=busy]"),
      ).toHaveText("Belegt 16:30–17:30");
      await expect(
        page.getByRole("group", { name: "Samstag, 15. Mai" }).locator("[data-cell=busy]"),
      ).toContainText("Belegt");
      // The legend names the same fill.
      await expect(
        page.locator("[data-week-view]").getByRole("listitem").filter({ hasText: "Belegt" }),
      ).toBeVisible();
      await capture(page, "b7", "calendars-week", {
        width: 1440,
        height: 900,
        locale: "de",
        scheme: "light",
        motion: "no-preference",
      });
    }
    const offered = await thursday();
    expect(offered).toEqual(expect.arrayContaining(["16:00", "17:30"]));
    for (const taken of ["16:15", "16:30", "17:00", "17:15"]) expect(offered).not.toContain(taken);

    await openOptions(page);
    const allDay = group(page).getByRole("switch", { name: words.allDay });
    await expect(allDay).toBeChecked();
    await allDay.click();
    await expect(toasts(page).filter({ hasText: words.saved })).toBeVisible();
    await expect(allDay).not.toBeChecked();
    if (!isMobile) {
      await week();
      await expect(busy).toHaveCount(1);
      await expect(busy).toHaveText("Belegt 16:30–17:30");
    }
  });
});

test.describe("Before the contract for data processing and the health answer (§17)", () => {
  test("no calendar can be added, why stands beside the button, and it leads to where both are given; the calendars that are there stay", async ({
    page,
  }) => {
    await openDemo(page, { pane: "options" });
    await addCalendar(page, GOOGLE, { label: "Büro" });
    await withoutAgreement(page);
    await page.reload();
    await ready(page, "options");
    const add = addButton(page);
    await expect(add).toHaveAttribute("aria-disabled", "true");
    await expect(add).toHaveAccessibleDescription(
      "Bevor du einen Kalender hinzufügst: Vertrag zur Auftragsverarbeitung (AVV) akzeptieren Frage nach Gesundheitsleistungen beantworten",
    );
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The one that is there: read again and removed as before.
    await later(page, 2);
    await calendars(page).getByRole("button", { name: WORDS.de.readAgain }).click();
    await expect(calendars(page).getByText(READ.de)).toBeVisible();
    await expect(calendars(page).getByRole("button", { name: WORDS.de.remove })).toBeEnabled();

    // To the pane's top, with the focus, so the next Tab is at the first of the two.
    await gaps(group(page)).getByRole("button", { name: "Zu „Was noch fehlt“" }).click();
    const missing = page.getByRole("heading", { name: "Was noch fehlt" });
    await expect(missing).toBeFocused();
    await expect(missing).toBeInViewport();
    // Below the bar at the top, not behind it.
    expect(
      await missing.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }),
    ).toBe(true);
    await page.locator("[data-gate-reason=dpa]").getByRole("button", { name: "Akzeptieren", exact: true }).click();
    await expect(gaps(group(page))).toHaveAttribute("data-agreement", "health");
    await page.locator("[data-gate-reason=health]").getByRole("radio", { name: "Nein" }).click();
    await expect(gaps(group(page))).toHaveCount(0);
    await expect(add).not.toHaveAttribute("aria-disabled", "true");
    await addCalendar(page, OUTLOOK);
    await expect(calendars(page)).toHaveCount(2);
  });

  for (const locale of MATRIX_LOCALES) {
    test(`${locale}: the group that waits, on a small phone and a desk: axe 0, 24 px targets, no sideways scroll`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "the test sets its own sizes; the desktop project runs it once");
      await openDemo(page, { locale });
      await withoutAgreement(page);
      for (const width of [320, 390, 1440]) {
        for (const scheme of MATRIX_SCHEMES) {
          const cell: Cell = { width, height: heightFor(width), locale, scheme, motion: "reduce" };
          await applyCell(page, cell);
          await openOptions(page, locale);
          await gaps(group(page)).scrollIntoViewIfNeeded();
          await settle(page);
          await capture(page, "b7", "calendars-wait", cell, { fullPage: false });
          expect(await axe(page), `${String(width)} ${scheme}`).toEqual([]);
          expect(await smallTargets(page), `${String(width)} ${scheme}`).toEqual([]);
          if (width === 320) expect(await sideways(page)).toEqual({ page: false, sheet: false });
        }
      }
    });
  }
});

test.describe("Deine Buchungen in deinem Kalender", () => {
  const words = WORDS.de;

  test("the address is shown this once and copied; a reload only says since when it runs; a new one and the end are confirmed", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openDemo(page);
    await openOptions(page);
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "none");
    await feed(page).getByRole("button", { name: words.feedCreate, exact: true }).click();
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "new");
    const field = feed(page).getByRole("textbox", { name: words.feedAddress });
    await expect(field).toBeFocused();
    const address = await field.inputValue();
    expect(address).toMatch(
      new RegExp(`^https://${new URL(page.url()).host}/api/booking-feed/[0-9a-f]{64}$`),
    );
    await expect(field).toHaveAccessibleDescription(words.feedOnce);
    await expect(field).not.toBeEditable();
    expect(await field.evaluate((element) => getComputedStyle(element).direction)).toBe("ltr");
    // All of it is in view: nothing to scroll in the field, at any width.
    expect(
      await field.evaluate(
        (element) =>
          element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1,
      ),
    ).toBe(true);
    // Copied with https; only the link that opens a calendar app has webcal.
    await expect(feed(page).getByRole("link", { name: words.feedOpen, exact: true })).toHaveAttribute(
      "href",
      address.replace(/^https:/, "webcal:"),
    );
    await feed(page).getByRole("button", { name: words.feedCopy, exact: true }).click();
    await expect(page.locator("[data-bookings-live]")).toHaveText(words.feedCopied);
    await expect(feed(page).locator("[data-feed-copied]")).toHaveText(words.feedCopied);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);

    // The token was only ever in this page: gone with it.
    const token = address.slice(-64);
    await page.reload();
    await ready(page, "options");
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "active");
    await expect(
      feed(page).getByText(words.feedActive.replace("{date}", "10. Mai 2027"), { exact: true }),
    ).toBeVisible();
    await expect(field).toHaveCount(0);
    expect(await keeps(page, token)).toBe(false);

    // A new address: the old one's end is said first, and Abbrechen leaves everything as it is.
    const rotate = feed(page).getByRole("button", { name: words.feedRotate, exact: true });
    await rotate.click();
    const asks = page.getByRole("alertdialog", { name: words.feedRotateTitle });
    await expect(asks).toContainText(words.feedRotateText);
    await asks.getByRole("button", { name: EDIT.de.cancel, exact: true }).click();
    await expect(asks).toBeHidden();
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "active");
    await rotate.click();
    await asks.getByRole("button", { name: words.feedRotate, exact: true }).click();
    await expect(field).toBeFocused();
    const second = await field.inputValue();
    expect(second).toMatch(/\/api\/booking-feed\/[0-9a-f]{64}$/);
    expect(second).not.toBe(address);

    await page.reload();
    await ready(page, "options");
    await feed(page).getByRole("button", { name: words.feedStop, exact: true }).click();
    const ends = page.getByRole("alertdialog", { name: words.feedStopTitle });
    await expect(ends).toContainText(words.feedStopText);
    await ends.getByRole("button", { name: words.feedStop, exact: true }).click();
    await expect(feed(page)).toHaveAttribute("data-calendar-feed", "none");
    await expect(page.locator("#bookings-calendar-feed")).toBeFocused();
    await expect(feed(page).getByRole("button", { name: words.feedCreate, exact: true })).toBeVisible();
  });

  test("names are left out until the owner switches them on", async ({ page }) => {
    await openDemo(page);
    await openOptions(page);
    const names = group(page).getByRole("switch", { name: words.feedNames });
    await expect(names).not.toBeChecked();
    await expect(names).toHaveAccessibleDescription(words.feedNamesHelp);
    await names.click();
    await expect(toasts(page).filter({ hasText: words.saved })).toBeVisible();
    await page.reload();
    await ready(page, "options");
    await expect(names).toBeChecked();
  });
});

test.describe('No "Verbinden" for Google or Microsoft', () => {
  const OFFER =
    /(google|microsoft|outlook).*(verbinden|connect|ربط)|(verbinden|connect|ربط).*(google|microsoft|outlook)/i;
  const SIGN_IN = ["accounts.google.com", "login.microsoftonline.com", "login.live.com"];

  /** The controls that offer to link an account there, by what they are called or where they lead. */
  async function offers(page: Page): Promise<string[]> {
    const found: string[] = [];
    for (const role of ["button", "link", "switch", "radio", "tab", "menuitem"] as const) {
      for (const control of await page.getByRole(role, { name: OFFER, includeHidden: true }).all())
        found.push(`${role}: ${(await control.textContent()) ?? ""}`);
    }
    for (const host of SIGN_IN)
      if ((await page.locator(`[href*="${host}"], form[action*="${host}"]`).count()) > 0) found.push(host);
    return found;
  }

  for (const locale of MATRIX_LOCALES) {
    test(`${locale}: on no pane, with calendars of both, nor in the sheet that adds one`, async ({
      page,
    }) => {
      await openDemo(page, { locale });
      await withCalendars(page, THREE[locale].slice(0, 2), locale);
      for (const pane of PANES) {
        await page.goto(`/${locale}/app/bookings${PANE_PATH[pane]}`);
        await ready(page, pane);
        expect(await page.getByRole("button").count(), pane).toBeGreaterThan(0);
        expect(await offers(page), pane).toEqual([]);
      }
      const sheet = await openAddSheet(page, locale);
      await sheet.getByRole("button", { name: WORDS[locale].sheet.where }).click();
      await expect(sheet.getByText(WORDS[locale].sheet.whereGoogle)).toBeVisible();
      expect(await offers(page), "sheet").toEqual([]);
      // The search above finds such a control where there is one.
      await page
        .locator("#main")
        .evaluate((main) =>
          main.insertAdjacentHTML(
            "beforeend",
            '<button>Google Kalender verbinden</button><a href="https://accounts.google.com/o/oauth2">x</a>',
          ),
        );
      expect(await offers(page), "control").toHaveLength(2);
    });
  }
});

test.describe("Kalender's screens (SA-2, SA-3, SA-4)", () => {
  /** The long words of a real life: a name and a server without a place to break. */
  const LONG: readonly DemoCalendar[] = [
    {
      label: "Mannschaftsmeisterschaftsterminkalender1",
      host: "kalender-der-kreismusikschule-sued.verwaltung.landkreis-musterhausen.example.org",
      state: "ok",
      read: 2,
      ok: 2,
      error: null,
    },
    {
      label: "kalender.kreismusikschule.example.org",
      host: "kalender.kreismusikschule.example.org",
      state: "broken",
      read: 5,
      ok: 2_900,
      error: "not_calendar",
    },
  ];

  for (const locale of MATRIX_LOCALES) {
    test(`${locale}: at 320 px the longest names, the new address, the questions and the sheet stay inside the screen`, async ({
      page,
      isMobile,
    }) => {
      const words = WORDS[locale];
      const cell: Cell = { width: 320, height: heightFor(320), locale, scheme: "light", motion: "reduce" };
      const picture = async (name: string, options: { fullPage: false } | { of: Locator }) => {
        await settle(page);
        if (!isMobile) await capture(page, "b7", name, cell, options);
      };
      await applyCell(page, cell);
      await openDemo(page, { locale });
      await withCalendars(page, LONG, locale);
      await feed(page).getByRole("button", { name: words.feedCreate, exact: true }).click();
      await expect(feed(page)).toHaveAttribute("data-calendar-feed", "new");
      expect(await sideways(page), "pane").toEqual({ page: false, sheet: false });
      // Nothing in the group hangs over the edge of the screen either, where an ancestor would only cut it off.
      const outside = await group(page).evaluate((section) =>
        [...section.querySelectorAll("p, button, a, label, textarea, span, bdi")]
          .filter((element) => {
            const box = element.getBoundingClientRect();
            return box.width > 1 && (box.left < 0 || box.right > window.innerWidth + 0.5);
          })
          .map((element) => element.textContent.slice(0, 60)),
      );
      expect(outside).toEqual([]);
      await picture("calendars-long", { of: group(page) });
      await calendars(page).first().getByRole("button", { name: words.remove, exact: true }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await picture("calendars-remove", { fullPage: false });
      expect(
        await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
        "the question",
      ).toBe(true);
      await dialog.getByRole("button", { name: EDIT[locale].cancel, exact: true }).click();
      await expect(dialog).toBeHidden();
      const sheet = await openAddSheet(page, locale);
      await addressField(sheet, locale).fill(`${ICLOUD}/${"a1b2c3".repeat(30)}`);
      await sheet.getByRole("button", { name: words.sheet.where }).click();
      expect(await sideways(page), "sheet").toEqual({ page: false, sheet: false });
      await picture("calendars-where", { fullPage: false });
    });
  }

  test.describe("the matrix", () => {
    test.skip(({ isMobile }) => isMobile, "the matrix sets its own sizes; the desktop project runs it once");

    for (const locale of MATRIX_LOCALES) {
      for (const scheme of MATRIX_SCHEMES) {
        test(`${locale} ${scheme}: empty, with a new address, with three calendars and with the sheet open, at every width: captured, axe 0 with motion both ways, 24 px targets, no sideways scroll`, async ({
          page,
        }) => {
          test.setTimeout(15 * MINUTE);
          const words = WORDS[locale];
          await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
          await openDemo(page, { locale });
          // Every picture shows the same times.
          await page.clock.setFixedTime(PINNED);
          for (const width of MATRIX_WIDTHS) {
            const cell: Cell = { width, height: heightFor(width), locale, scheme, motion: "reduce" };
            await applyCell(page, cell);
            const check = async (
              state: string,
              scope: string,
              picture: { fullPage: false } | { of: Locator },
            ) => {
              await settle(page);
              expect(await runningAnimations(page), `${state} at ${String(width)}`).toEqual([]);
              await capture(page, "b7", `calendars-${state}`, cell, picture);
              expect(await axe(page, scope), `${state} at ${String(width)}`).toEqual([]);
              expect(await smallTargets(page), `${state} at ${String(width)}`).toEqual([]);
              expect(await sideways(page), `${state} at ${String(width)}`).toEqual({
                page: false,
                sheet: false,
              });
              await page.emulateMedia({ reducedMotion: "no-preference" });
              await settle(page);
              expect(await axe(page, scope), `${state} at ${String(width)} with motion`).toEqual([]);
              await page.emulateMedia({ reducedMotion: "reduce" });
            };
            const pane = { of: group(page) };

            await withCalendars(page, [], locale);
            await expect(group(page).locator("[data-calendars-empty]")).toBeVisible();
            await check("empty", "#kalender", pane);

            await feed(page).getByRole("button", { name: words.feedCreate, exact: true }).click();
            await expect(feed(page).getByRole("textbox")).toBeFocused();
            await check("feed", "#kalender", pane);

            const sheet = await openAddSheet(page, locale);
            await addressField(sheet, locale).fill(ICLOUD);
            await expect(sheet.getByText(words.sheet.icloudWarning)).toBeVisible();
            await check("sheet", "[role=dialog]", { fullPage: false });

            await withCalendars(page, THREE[locale], locale);
            expect(
              await calendars(page).evaluateAll((rows) =>
                rows.map((row) => row.getAttribute("data-calendar-status")),
              ),
            ).toEqual(["read", "unread", "unread"]);
            await expect(group(page).getByText(words.errors.gone)).toBeVisible();
            await check("three", "#kalender", pane);
          }
        });
      }
    }

    for (const locale of ["de", "ar"] as const) {
      test(`${locale}, forced colours (SA-4): the chosen card keeps its dot and its thicker frame, a switch its knob's side, a warning its glyph and words`, async ({
        page,
      }) => {
        const words = WORDS[locale];
        const cell: Cell = {
          width: 390,
          height: 844,
          locale,
          scheme: "light",
          motion: "reduce",
          forcedColors: true,
        };
        await applyCell(page, cell);
        await openDemo(page, { locale });
        await withCalendars(page, THREE[locale], locale);
        // The system's palette is on: the group's words take its text colour, whatever the console's is.
        expect(
          await group(page).evaluate((section) => {
            const probe = section.appendChild(document.createElement("span"));
            probe.style.color = "CanvasText";
            const system = getComputedStyle(probe).color;
            probe.remove();
            const words = [...section.querySelectorAll("p")].map((text) => getComputedStyle(text).color);
            return words.length > 0 && words.every((color) => color === system);
          }),
        ).toBe(true);

        const cards = await group(page)
          .getByRole("radio")
          .evaluateAll((radios) =>
            radios.map((radio) => {
              const input = radio as HTMLInputElement;
              const card = input.closest("label") as HTMLElement;
              return {
                checked: input.checked,
                dot:
                  getComputedStyle(input).appearance !== "none" && input.getBoundingClientRect().width >= 16,
                frame: parseFloat(getComputedStyle(card).borderTopWidth),
                line: getComputedStyle(card).borderTopStyle,
              };
            }),
          );
        expect(cards).toEqual([
          { checked: true, dot: true, frame: 2, line: "solid" },
          { checked: false, dot: true, frame: 1, line: "solid" },
        ]);

        // On, the knob stands at the track's end, off at its start; both keep a line of their own.
        const knob = (name: string) =>
          group(page)
            .getByRole("switch", { name })
            .evaluate((element) => {
              const track = element.getBoundingClientRect();
              const thumb = (element.firstElementChild as HTMLElement).getBoundingClientRect();
              const before = thumb.left - track.left;
              const after = track.right - thumb.right;
              const lines = [element, element.firstElementChild as HTMLElement]
                .map((part) => getComputedStyle(part))
                .every(
                  (style) =>
                    style.borderTopStyle === "solid" &&
                    parseFloat(style.borderTopWidth) >= 1 &&
                    style.borderTopColor !== style.backgroundColor,
                );
              return {
                end: getComputedStyle(element).direction === "rtl" ? before < after : before > after,
                lines,
              };
            });
        expect(await knob(words.allDay)).toEqual({ end: true, lines: true });
        expect(await knob(words.feedNames)).toEqual({ end: false, lines: true });

        // Each warning keeps its own glyph beside its words: the box without a button, whose glyphs would count too.
        for (const [index, reason] of [words.errors.timeout, words.errors.gone].entries()) {
          const warning = calendars(page)
            .nth(index + 1)
            .locator("div")
            .filter({ hasText: words.staleOpen, hasNot: page.getByRole("button") })
            .filter({ has: page.locator("svg") })
            .first();
          await expect(warning).toContainText(reason);
          await expect(warning.locator("svg").first()).toBeVisible();
        }
        await capture(page, "b7", "calendars-three", cell, { of: group(page) });
        expect(await axe(page, "#kalender")).toEqual([]);
      });
    }
  });
});
