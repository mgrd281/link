import { randomUUID } from "node:crypto";

import type { Browser, Locator, Page, Response } from "@playwright/test";

import { COMPANY } from "../src/features/legal/company";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import {
  arrowThroughTimes,
  bookingByReference,
  bookingRequest,
  bookingSecretKnown,
  bookingsOn,
  chooseWholeDay,
  hourIn,
  inOrder,
  nextAddress,
  outboxOf,
  ownPage,
  receiptFor,
  removeBookingAccount,
  seedBookingAccount,
  seedChiliAccount,
  type BookingAccount,
  type ChiliAccount,
  type SeedOptions,
} from "./bookings";
import { field, literal, session, sleeping } from "./db";
import { axe } from "./matrix";
import { expect, realEnabled, test } from "./real";

const MESSAGES = { de, en, ar } as const;

/**
 * The visitor's booking flow in the browser (ADR 0110 §8, §18, §19; plan B4 items 1 and 1a), against the local stack:
 * the steps from the creator page with and without JavaScript, by keyboard, in Arabic, at 320 and 360 px, in forced
 * colours and both motion settings; the code screen, the success view and the error states; no cookie, no request to
 * another host and no storage write. Each test seeds an account of its own in SQL (e2e/bookings.ts: one service with
 * one free option, open around the clock, or Chili Massage's six services) and deletes it again; the fixture gives each
 * test a client address of its own, and each booking a visitor address of its own, so the limits count per test.
 *
 * The demo half of the plan's spec waits for the demo flows (plan B4 item 3: /[locale]/termin and the examples'
 * /[locale]/p/<slug>/termin), and the e-mail-dependent assertions for the sender (plan B5): until then the confirmation
 * stays queued, and the code of a hurried form is set by the test (the hash the server would store).
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");

// A visitor in Berlin, the accounts' own zone, unless a test says otherwise: the zone line shows only where it applies.
test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

let seeded: BookingAccount[] = [];

test.afterEach(async () => {
  for (const account of seeded) await removeBookingAccount(account);
  seeded = [];
});

async function account(options: SeedOptions = {}): Promise<BookingAccount> {
  const made = await seedBookingAccount(options);
  seeded.push(made);
  return made;
}

async function chili(): Promise<ChiliAccount> {
  const made = await seedChiliAccount();
  seeded.push(made);
  return made;
}

/** Runs SQL on the local stack and fails the test when it fails. */
async function sql(script: string): Promise<Awaited<ReturnType<typeof session>>> {
  const ran = await session(script);
  expect(ran.code, ran.messages).toBe(0);
  return ran;
}

/** A visitor address of its own per booking (one address books at most 3 upcoming times with one creator). */
const visitorEmail = (tag = "besuch") => `${tag}-${randomUUID().slice(0, 8)}@example.org`;

/** A calendar day plus `days`. */
function addDays(day: string, days: number): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

/** Today in Berlin, the accounts' zone. */
const berlinToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** Months from one day's month to another's. */
const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

/** The visitor's taps: every click on a link, a card, a time or a button (typing into a field is not a tap). */
class Taps {
  count = 0;
  async on(target: Locator): Promise<void> {
    this.count += 1;
    await target.click();
  }
}

/** Waits until React has hydrated the element (it carries React's fiber): before that, a click is the browser's alone. */
async function hydrated(page: Page, selector = "[data-booking-times]"): Promise<void> {
  await page.waitForFunction((which) => {
    const element = document.querySelector(which);
    return element !== null && Object.keys(element).some((key) => key.startsWith("__reactFiber"));
  }, selector);
}

interface Watch {
  foreign: string[];
  writes: string[];
}

/** Records what creator pages must never do (CLAUDE.md "Privacy"): a request to another host, a cookie, a storage write. */
async function watchPrivacy(page: Page, baseURL: string | undefined): Promise<Watch> {
  const origin = new URL(baseURL ?? "http://localhost:3100").origin;
  const watch: Watch = { foreign: [], writes: [] };
  page.on("request", (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin) watch.foreign.push(url);
  });
  await page.exposeFunction("__bookingWrite", (what: string) => {
    watch.writes.push(what);
  });
  await page.addInitScript(() => {
    const write = (what: string) => {
      void (window as unknown as { __bookingWrite: (what: string) => Promise<void> }).__bookingWrite(what);
    };
    const setItem = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")?.value as (this: Storage, key: string, value: string) => void;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      write(`storage ${key}`);
      setItem.call(this, key, value);
    };
    const open = Object.getOwnPropertyDescriptor(IDBFactory.prototype, "open")?.value as (this: IDBFactory, name: string, version?: number) => IDBOpenDBRequest;
    IDBFactory.prototype.open = function (this: IDBFactory, name: string, version?: number) {
      write(`indexedDB ${name}`);
      return open.call(this, name, version);
    };
    const cookie = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
    Object.defineProperty(Document.prototype, "cookie", {
      configurable: true,
      get(this: Document) {
        return cookie?.get?.call(this) as string;
      },
      set(this: Document, value: string) {
        write(`cookie ${value.split("=")[0] ?? ""}`);
        cookie?.set?.call(this, value);
      },
    });
  });
  return watch;
}

/** Nothing of a creator page's chrome on the flow: no dock, no privacy bar, no desktop QR panel (§8). */
async function expectNoPageChrome(page: Page): Promise<void> {
  await expect(page.locator("[data-dock], [data-privacy-notice], [data-desktop-qr]")).toHaveCount(0);
}

const title = (page: Page) => page.locator("#flow-title");
const times = (page: Page) => page.locator("[data-booking-times] label");
const bar = (page: Page) => page.locator("[data-booking-bar]");
const details = (page: Page) => page.locator("form#booking-details");
/** The creator's own terms at the end of the summary. */
const terms = (page: Page) => page.locator("main [data-booking-terms]");
const submitDetails = (page: Page) => details(page).locator("button[type=submit]:not([name])");
const chosenDay = (page: Page) => page.locator("[data-booking-strip] a[aria-current=date]");
const chosenRow = (page: Page, text: string) => page.locator("main a[aria-current=true]", { hasText: text });
const successLine = (page: Page) => page.locator("[data-booking-success] p[role=status]");
const referenceOf = async (page: Page) => /LY-[0-9A-Z]{6}/.exec(await page.locator("[data-booking-success]").innerText())?.[0] ?? "";

/**
 * The creator page's booking action (the visible one: each layout draws its own), not the top bar's copy: the bar slides
 * in and out, so it can be visible as the locator resolves and hidden by the click (seen once without JavaScript).
 */
const bookingAction = (page: Page) => page.locator('[data-block="booking-action"]:not([data-bar-action])').locator("visible=true").first();

/** The answer to the next POST to `path` (a route of B3's, or the flow's own address when a form is sent natively). */
const postTo = (page: Page, path: string): Promise<Response> =>
  page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname === path);

/** Picks the first free time and goes on with the bar (JavaScript) or the form's own button (none); answers its start. */
async function firstTime(page: Page, taps: Taps, js = true): Promise<string> {
  if (js) await hydrated(page);
  const label = times(page).first();
  const start = (await label.locator("input").getAttribute("value")) ?? "";
  expect(start).not.toBe("");
  await taps.on(label);
  if (js) {
    await expect(bar(page)).toBeVisible();
    await taps.on(bar(page).getByRole("button"));
  } else {
    await expect(bar(page)).toHaveCount(0);
    await taps.on(page.locator("[data-booking-times] button[type=submit]"));
  }
  await expect(details(page)).toBeVisible();
  return start;
}

/**
 * axe on what a browser without JavaScript shows. axe runs in the page, so it cannot run where JavaScript is off: the
 * page's own markup (a POST's answer included) is served again at its address to a page with JavaScript, with the
 * scripts left out, so the styles, the fonts and the markup are the ones the visitor without JavaScript gets.
 */
async function axeWithoutScripts(page: Page, browser: Browser): Promise<string[]> {
  const html = (await page.content()).replace(/<script\b[\s\S]*?<\/script>/gi, "");
  const address = page.url();
  const viewport = page.viewportSize();
  // JavaScript on by name: a context made in a test takes the test's options, `javaScriptEnabled: false` included.
  const copy = await browser.newContext({ javaScriptEnabled: true, locale: "de-DE", timezoneId: "Europe/Berlin", ...(viewport ? { viewport } : {}) });
  try {
    const shown = await copy.newPage();
    await shown.route(
      (url) => url.href === address,
      (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }),
    );
    await shown.goto(address);
    expect(await shown.locator("script").count(), "the copy runs none of the page's scripts").toBe(0);
    return await axe(shown);
  } finally {
    await copy.close();
  }
}

/** Fills step 3 as a person does, and waits until the form is old enough to be one (§10: at least 3 s). */
async function fill(page: Page, email: string, more: { address?: string; name?: string } = {}): Promise<void> {
  await page.locator("#field-name").fill(more.name ?? "Vera Besucherin");
  await page.locator("#field-email").fill(email);
  if (more.address !== undefined) await page.locator("#field-address").fill(more.address);
  await page.waitForTimeout(3_500);
}

/** The step-3 address of the first free time on a step-2 address (the GET form's own answer). */
async function step3Of(page: Page, path: string): Promise<string> {
  await page.goto(path);
  const start = (await times(page).first().locator("input").getAttribute("value")) ?? "";
  const address = new URL(page.url());
  address.searchParams.set("start", start);
  return `${address.pathname}${address.search}`;
}

test.describe("the flow with JavaScript @real", () => {
  test("one service with one option: at most 6 taps from the creator page at 390 px; axe 0 on every step; no cookie, no other host, no storage @real", async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const studio = await account();
    const watch = await watchPrivacy(page, baseURL);
    const status: { method: string; url: string; body: string }[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.endsWith("/status")) status.push({ method: request.method(), url: request.url(), body: request.postData() ?? "" });
    });
    const taps = new Taps();
    await page.goto(`/${studio.username}`);
    await taps.on(bookingAction(page));

    // One service: step 1 is shown done with "Ändern", and the steps keep their numbers.
    await expect(title(page)).toHaveText("Wann passt es dir?");
    await expect(page.locator("main ol li")).toHaveCount(3);
    await expect(page.locator("main ol li").first()).toContainText("erledigt");
    await expect(page.locator("main ol li[aria-current=step]")).toContainText("Zeit");
    await expect(page.getByRole("link", { name: "Leistung ändern" })).toBeVisible();
    await expectNoPageChrome(page);
    await hydrated(page);
    expect(await axe(page)).toEqual([]);

    await firstTime(page, taps);
    await expect(title(page)).toHaveText("Deine Angaben");
    await expect(page.locator("#field-name")).toHaveAttribute("autocomplete", "name");
    await expect(page.locator("#field-name")).toHaveAttribute("dir", "auto");
    await expect(page.locator("#field-email")).toHaveAttribute("type", "email");
    await expect(page.locator("#field-email")).toHaveAttribute("autocomplete", "email");
    await expect(page.locator("#field-email")).toHaveAttribute("dir", "ltr");
    // The honeypot no person sees or reaches; the notice in the creator's name; the button inline, no sticky bar.
    await expect(page.locator("input[name=homepage]")).toHaveAttribute("tabindex", "-1");
    await expect(page.locator("[data-booking-notice]")).toContainText("Deine Angaben gehen an Mara Seebach, Musterstraße 1, 10115 Berlin");
    await expect(page.locator("[data-booking-notice] details summary")).toHaveText("Mehr zum Datenschutz");
    await expect(page.locator("[data-booking-notice] a[href$='/datenschutz#terminbuchung']")).toHaveAttribute("href", "/de/datenschutz#terminbuchung");
    await expect(bar(page)).toHaveCount(0);
    await expect(submitDetails(page)).toHaveText("Termin buchen");
    await expectNoPageChrome(page);
    await hydrated(page, "form#booking-details");
    expect(await axe(page)).toEqual([]);

    const email = visitorEmail();
    await fill(page, email);
    await taps.on(submitDetails(page));
    await expect(page.locator("#success-title")).toHaveText("Gebucht");
    await expect(page.locator("#success-title")).toBeFocused();
    await expect(page).toHaveURL(/[?&]receipt=/);
    await expect(successLine(page)).toContainText(`Bestätigung wird an ${email} gesendet`);
    // No language switch, no progress and no "Termin ändern oder absagen" (the manage page is plan B4 item 2).
    await expect(page.getByRole("navigation", { name: "Sprache" })).toBeHidden();
    await expect(page.locator("main ol")).toBeHidden();
    await expect(page.getByText("Termin ändern oder absagen")).toHaveCount(0);
    await expectNoPageChrome(page);
    expect(await axe(page)).toEqual([]);

    expect(taps.count, "taps from the creator page to the booking").toBeLessThanOrEqual(6);
    // The island asks for the state by POST, the key in the body, never in the address.
    await expect.poll(() => status.length, { timeout: 10_000 }).toBeGreaterThan(0);
    for (const call of status) {
      expect(call.method).toBe("POST");
      expect(new URL(call.url).search).toBe("");
      expect(JSON.parse(call.body)).toHaveProperty("key");
    }
    expect(watch.foreign).toEqual([]);
    expect(watch.writes).toEqual([]);
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, ""]);
  });

  test("Chili: a home visit of 90 minutes as a request in at most 8 taps at 390 px; the rows mark the choice and keep the day @real", async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const massage = await chili();
    const watch = await watchPrivacy(page, baseURL);
    const taps = new Taps();
    await page.goto(`/${massage.username}`);
    await taps.on(bookingAction(page));

    // Step 1: six link cards in the creator tone; no radio group, no "Weiter".
    await expect(title(page)).toHaveText("Was möchtest du buchen?");
    await expect(page.locator("main ol li[aria-current=step]")).toContainText("Leistung");
    const cards = page.locator("main ul > li > a");
    await expect(cards).toHaveCount(6);
    await expect(page.locator("main input[type=radio]")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Weiter" })).toHaveCount(0);
    // A service with one option links straight on, with its place and minutes.
    const hotStone = new URL((await cards.filter({ hasText: "Hot-Stone-Massage" }).getAttribute("href")) ?? "", "http://flow.test");
    expect(hotStone.searchParams.get("place")).toBe(massage.places.studio);
    expect(hotStone.searchParams.get("minutes")).toBe("90");
    await expect(cards.filter({ hasText: "Hot-Stone-Massage" })).toContainText("90 Min.");
    expect(await axe(page)).toEqual([]);

    await taps.on(cards.filter({ hasText: "Klassische Ganzkörpermassage" }));
    await expect(title(page)).toHaveText("Wann passt es dir?");
    await expect(chosenRow(page, "Studio")).toBeVisible();
    await expect(chosenRow(page, "Studio").locator("svg")).toHaveCount(1);
    await hydrated(page);
    // A whole day: towards evening today has room for a short visit to the studio, not for 90 minutes and the way there.
    await chooseWholeDay(page);
    await hydrated(page);
    const day = (await chosenDay(page).getAttribute("data-day")) ?? "";
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    await taps.on(page.getByRole("link", { name: "Hausbesuch" }));
    await expect(chosenRow(page, "Hausbesuch")).toBeVisible();
    await expect(chosenRow(page, "Hausbesuch").locator("svg")).toHaveCount(1);
    const note = page.locator("main p", { hasText: "Anfahrt wird eingeplant" });
    await expect(note).toHaveText("Berlin innerhalb des S-Bahn-Rings · Anfahrt wird eingeplant · Chili Massage bestätigt Hausbesuche nach deiner Anfrage");
    await taps.on(page.getByRole("link", { name: "90 Min." }));
    await expect(chosenRow(page, "90 Min.")).toBeVisible();
    // Changing either row keeps the day.
    await expect(chosenDay(page)).toHaveAttribute("data-day", day);
    await expect(page).toHaveURL(new RegExp(`[?&]day=${day}`));
    await hydrated(page);
    expect(await axe(page)).toEqual([]);

    await firstTime(page, taps);
    // § 312j: a price of 129 € and the creator's approval.
    await expect(submitDetails(page)).toHaveText("Zahlungspflichtig anfragen");
    const address = page.locator("#field-address");
    await expect(page.locator("label[for=field-address]")).toHaveText("Adresse für den Hausbesuch");
    await expect(address).toHaveAttribute("autocomplete", "street-address");
    await expect(address).toHaveAttribute("dir", "auto");
    await expect(page.locator("#summary-title + dl")).toContainText("129");
    await expect(page.locator("[data-booking-order]").getByText("Bezahlt wird direkt bei Chili Massage, nicht über Linkyo.")).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await fill(page, visitorEmail(), { address: "Kastanienallee 1, 10435 Berlin" });
    // The early start is the visitor's own yes (§ 356 (5) BGB): one tap more than without a price.
    await taps.on(page.locator("label", { has: page.locator("#field-early") }));
    await taps.on(submitDetails(page));

    await expect(page.locator("#success-title")).toHaveText("Anfrage gesendet, noch nicht bestätigt");
    await expect(page.locator("[data-booking-success=requested]")).toContainText("Chili Massage antwortet bis");
    // A request's first e-mail says it arrived: no "Bestätigung" under "noch nicht bestätigt" (DW9).
    await expect(successLine(page)).toContainText("E-Mail zu deiner Anfrage");
    await expect(page.locator("[data-booking-success]")).not.toContainText("Bestätigung");
    await expect(page.getByRole("button", { name: "In den Kalender" })).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    expect(taps.count, "taps from the creator page to the request").toBeLessThanOrEqual(8);
    expect(watch.foreign).toEqual([]);
    expect(watch.writes).toEqual([]);
    expect(await context.cookies()).toEqual([]);
  });

  test("Chili at 360×640: with the home visit of 90 minutes only the line about payment pushes the first time down; step 3 asks for the address @real", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const massage = await chili();
    await page.goto(`/${massage.username}/termin?service=${massage.services.classic}&place=${massage.places.visit}&minutes=90`);
    await hydrated(page);
    await expect(chosenRow(page, "Hausbesuch")).toBeVisible();
    await expect(chosenRow(page, "90 Min.")).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const box = await times(page).first().boundingBox();
    expect(box, "a first time").not.toBeNull();
    // A price brings the ways to pay to the top of the step (§ 312j (1) BGB). Beside that line, and the 4 px over it, the
    // first time still ends inside the screen, as without a price.
    const pay = await page.locator("[data-booking-pay]").boundingBox();
    expect(pay, "the line about payment").not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0) - (pay?.height ?? 0) - 4, "without that line the first time ends inside the 640 px screen").toBeLessThanOrEqual(640);
    await firstTime(page, new Taps());
    // Step 3 at 360 px: its summary comes first, so the field is a scroll away on the step that asks for it.
    await page.locator("#field-address").scrollIntoViewIfNeeded();
    await expect(page.locator("#field-address")).toBeInViewport();
  });

  for (const width of [390, 1024]) {
    test(`a date six weeks out at ${String(width)} px: the month (a sheet on a phone), one tap per month, the day @real`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const phone = width < 768;
      const studio = await account();
      const today = berlinToday();
      const target = addDays(today, 42);
      const months = monthsBetween(today, target);
      const taps = new Taps();
      await page.goto(`/${studio.username}/termin`);
      await hydrated(page);
      let month = page.locator("[data-booking-month]");
      if (phone) {
        await taps.on(page.locator("[data-booking-strip]").getByRole("button", { name: "Datum wählen" }));
        month = page.getByRole("dialog", { name: "Datum wählen" });
      } else {
        // From md the server's table of links stands until its first tap (§19: nothing beyond the island loads before),
        // which turns the page to the arrow's month in the kit's date grid: still one tap per month.
        await expect(month.locator("table")).toBeVisible();
        await expect(month.getByRole("grid")).toHaveCount(0);
      }
      await expect(month).toBeVisible();
      for (let step = 0; step < months; step += 1) {
        await taps.on(month.getByRole("link", { name: "Nächster Monat" }));
        if (!phone) await expect(month.getByRole("grid")).toBeVisible();
      }
      await taps.on(month.locator(`a[data-day="${target}"]`));
      if (phone) await expect(month).toBeHidden();
      await expect(chosenDay(page)).toHaveAttribute("data-day", target);
      await expect(times(page).first()).toBeVisible();
      // Open (a phone), one tap per month ahead, the day: three taps when six weeks out is next month on a phone, and
      // whenever it is at most two months ahead from 768 px (ADR 0110 §8).
      expect(taps.count).toBe((phone ? 1 : 0) + months + 1);
      if (months <= (phone ? 1 : 2)) expect(taps.count).toBeLessThanOrEqual(3);
    });
  }

  test("deep links choose the service, the place and the minutes; a closed day is struck through and offers the next free one @real", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const massage = await chili();
    const today = berlinToday();
    // The next Sunday: Chili's studio and visits are closed.
    const sunday = addDays(today, (7 - new Date(`${today}T12:00:00Z`).getUTCDay()) % 7 || 7);
    await page.goto(`/${massage.username}/termin?service=${massage.services.classic}&place=${massage.places.visit}&minutes=90&day=${sunday}`);
    await hydrated(page);
    await expect(chosenRow(page, "Hausbesuch")).toBeVisible();
    await expect(chosenRow(page, "90 Min.")).toBeVisible();
    await expect(chosenDay(page)).toHaveAttribute("data-day", sunday);
    await expect(page.getByText("An diesem Tag ist nichts frei.")).toBeVisible();
    // Struck through with an en dash, and the legend line.
    await expect(page.locator(`[data-booking-strip] a[data-day="${sunday}"] .line-through`)).toBeVisible();
    // The name begins with what the day shows ("So 27") and says why it cannot be chosen (WCAG 2.5.3).
    await expect(page.locator(`[data-booking-strip] a[data-day="${sunday}"]`)).toHaveAccessibleName(/^So\.? \d+ \S+, geschlossen$/);
    const legend = page.locator("[data-booking-strip] p", { hasText: "ausgebucht oder geschlossen" });
    await expect(legend).toBeVisible();
    await expect(legend.locator("[aria-hidden]")).toHaveText(/^–\s*$/);
    await page.getByRole("link", { name: "Nächster freier Termin" }).click();
    await expect(chosenDay(page)).not.toHaveAttribute("data-day", sunday);
    await expect(chosenRow(page, "Hausbesuch")).toBeVisible();
    await expect(times(page).first()).toBeVisible();
  });

  test("TimeSlotGroup: a day open around the clock groups its times as Vormittag, Nachmittag and Abend @real", async ({ page }) => {
    const studio = await account();
    await page.goto(`/${studio.username}/termin?day=${addDays(berlinToday(), 2)}`);
    for (const part of ["Vormittag", "Nachmittag", "Abend"]) await expect(page.getByRole("group", { name: part })).toBeVisible();
    await expect(page.getByRole("group", { name: "Vormittag" }).locator("label").first()).toHaveText("00:00");
    await expect(page.getByRole("group", { name: "Abend" }).locator("label").last()).toHaveText("23:00");
  });

  test("one service: back on step 1 the card is marked and checked; the steps never renumber @real", async ({ page }) => {
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await expect(title(page)).toHaveText("Wann passt es dir?");
    await expect(page.locator("main ol li").first()).toContainText("erledigt");
    await page.getByRole("link", { name: "Leistung ändern" }).click();
    await expect(title(page)).toHaveText("Was möchtest du buchen?");
    await expect(page.locator("main ol li")).toHaveCount(3);
    await expect(page.locator("main ol li[aria-current=step]")).toContainText("Leistung");
    const card = page.locator("main ul > li > a");
    await expect(card).toHaveCount(1);
    await expect(card).toHaveAttribute("aria-current", "true");
    await expect(card).toContainText("Gewählt");
    await expect(card.locator("svg")).toHaveCount(1);
    expect(await axe(page)).toEqual([]);
    await card.click();
    await expect(title(page)).toHaveText("Wann passt es dir?");
  });

  test("keyboard only: from the creator page to the booking by Tab, the arrows and Enter @real", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const studio = await account();
    await page.goto(`/${studio.username}`);
    const tabTo = async (matches: string, limit = 80) => {
      for (let press = 0; press < limit; press += 1) {
        await page.keyboard.press("Tab");
        if (await page.evaluate((selector) => document.activeElement?.matches(selector) ?? false, matches)) return;
      }
      throw new Error(`Tab never reached ${matches}`);
    };
    await tabTo('a[data-block="booking-action"], [data-block="booking-action"] a');
    await page.keyboard.press("Enter");
    await expect(title(page)).toHaveText("Wann passt es dir?");
    await hydrated(page);
    await tabTo("[data-booking-times] input[type=radio]");
    // The arrows choose a time in the group (the radios' own keys); the bar's button follows in the order. Late in the
    // evening one time is left of the day, and Space chooses it.
    await page.keyboard.press((await page.locator("[data-booking-times] input[type=radio]").count()) > 1 ? "ArrowRight" : "Space");
    await expect(bar(page)).toBeVisible();
    await tabTo("[data-booking-bar] button");
    await page.keyboard.press("Enter");
    await expect(title(page)).toHaveText("Deine Angaben");
    await hydrated(page, "form#booking-details");
    await tabTo("#field-name");
    await page.keyboard.type("Vera Tastatur");
    await page.keyboard.press("Tab");
    await expect(page.locator("#field-email")).toBeFocused();
    await page.keyboard.type(visitorEmail("tastatur"));
    await page.waitForTimeout(3_500);
    await tabTo("form#booking-details button[type=submit]:not([name])");
    await page.keyboard.press("Enter");
    await expect(page.locator("#success-title")).toHaveText("Gebucht");
    await expect(page.locator("#success-title")).toBeFocused();
  });

  test("the code screen of a hurried form (DG2g): one-time-code, paste, a clock time, „Mehr Zeit“ keeps focus, 3 resends, another address @real", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await firstTime(page, new Taps());
    await hydrated(page, "form#booking-details");
    const email = visitorEmail("eilig");
    await page.locator("#field-name").fill("Vera Eilig");
    await page.locator("#field-email").fill(email);
    // Sent within 3 s of the step: the time is held for a code (§10).
    await submitDetails(page).click();
    await expect(page.locator("#code-title")).toHaveText("Bestätige deine E-Mail-Adresse");
    const code = page.locator("#booking-code");
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute("autocomplete", "one-time-code");
    await expect(code).toHaveAttribute("inputmode", "numeric");
    // Paste is the field's own: nothing cancels it.
    expect(await code.evaluate((input) => input.dispatchEvent(new Event("paste", { bubbles: true, cancelable: true })))).toBe(true);
    await expect(page.locator("#booking-code-valid")).toHaveText(/^Gültig bis \d{2}:\d{2}$/);
    await expect(page.locator("main")).toContainText(email);
    await expect(page.getByRole("navigation", { name: "Sprache" })).toBeHidden();
    expect(await axe(page)).toEqual([]);

    const reference = await page.locator("input[name=reference]").inputValue();
    expect((await bookingByReference(reference)).status).toBe("pending_code");
    const codeRoute = `/api/bookings/${studio.username}/code`;

    // "Mehr Zeit": the new time announced politely, the focus where it was, then the button goes (focus to the field).
    const more = page.getByRole("button", { name: "Mehr Zeit" });
    const said = page.locator("section[aria-labelledby=code-title] p[role=status]");
    await more.focus();
    const extended = postTo(page, codeRoute);
    await page.keyboard.press("Enter");
    expect((await extended).status()).toBe(200);
    await expect(said).toHaveText(/^Jetzt gültig bis \d{2}:\d{2}$/);
    await expect(more).toBeFocused();
    await expect(more).toHaveCount(0, { timeout: 8_000 });
    await expect(code).toBeFocused();

    // "Code erneut senden": three times, then no more (the first code and three new ones).
    const resend = page.getByRole("button", { name: "Code erneut senden" });
    for (let time = 0; time < 3; time += 1) {
      const answered = postTo(page, codeRoute);
      await resend.click();
      expect((await answered).status()).toBe(200);
      await expect(said).toHaveText("Ein neuer Code ist unterwegs.");
      await expect(resend).toBeFocused();
    }
    const refused = postTo(page, codeRoute);
    await resend.click();
    expect((await refused).status()).toBe(429);
    await expect(said).toHaveText("Mehr Codes können wir nicht senden.");
    await expect(resend).toHaveCount(0);

    // "Andere E-Mail-Adresse": step 3 again with every field, the hold released.
    await page.getByRole("button", { name: "Andere E-Mail-Adresse" }).click();
    await expect(details(page)).toBeVisible();
    await expect(page.locator("#field-name")).toHaveValue("Vera Eilig");
    await expect(page.locator("#field-email")).toHaveValue(email);
    await expect(title(page)).toBeFocused();
    await expect.poll(async () => (await bookingByReference(reference)).status).not.toBe("pending_code");
  });

  test("a hurried form confirmed with its code: a wrong code says how many tries are left, the right one books @real", async ({ page }) => {
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await firstTime(page, new Taps());
    await hydrated(page, "form#booking-details");
    await page.locator("#field-name").fill("Vera Eilig");
    await page.locator("#field-email").fill(visitorEmail("eilig"));
    await submitDetails(page).click();
    await expect(page.locator("#code-title")).toBeVisible();
    const reference = await page.locator("input[name=reference]").inputValue();
    const { id } = await bookingByReference(reference);
    // The e-mail with the code is plan B5's: the test stores its own code's hash, as the server would.
    await sql(`update public.bookings set hold_code_hash = public.booking_code_hash(${literal(id)}, '482913') where id = ${literal(id)};`);
    await page.locator("#booking-code").fill("111111");
    await page.getByRole("button", { name: "Bestätigen" }).click();
    await expect(page.locator("section[aria-labelledby=code-title] p[role=status]")).toHaveText(/^Der Code stimmt nicht\. Noch \d+ Versuche?\.$/);
    await page.locator("#booking-code").fill("482913");
    await page.getByRole("button", { name: "Bestätigen" }).click();
    await expect(page.locator("#success-title")).toHaveText("Gebucht");
    await expect(page.locator("#success-title")).toBeFocused();
    expect((await bookingByReference(reference)).status).toBe("confirmed");
  });

  test("the success view: the full address first, masked on a reload after 2 minutes; one correction; the calendar file; the foot @real", async ({ page }) => {
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await firstTime(page, new Taps());
    await hydrated(page, "form#booking-details");
    const email = visitorEmail("erfolg");
    await fill(page, email);
    await submitDetails(page).click();
    await expect(page.locator("#success-title")).toHaveText("Gebucht");
    await expect(successLine(page)).toContainText(`Bestätigung wird an ${email} gesendet`);
    const shown = await page.request.get(page.url());
    expect(shown.headers()["referrer-policy"]).toBe("strict-origin");
    expect(shown.headers()["cache-control"]).toContain("no-store");

    // The calendar file: a POST with the manage token, never an address that names it.
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "In den Kalender" }).click();
    expect((await download).suggestedFilename()).toMatch(/^LY-[0-9A-Z]{6}\.ics$/);

    // "Falsche Adresse? Korrigieren": once, with the token the island holds from the create answer.
    const corrected = visitorEmail("korrektur");
    await page.getByText("Falsche Adresse? Korrigieren").click();
    await page.locator("#booking-new-email").fill(corrected);
    await page.getByRole("button", { name: "Adresse korrigieren" }).click();
    await expect(page.getByText("Adresse korrigiert.")).toBeVisible();
    await expect(successLine(page)).toContainText(corrected);
    await expect(page.getByText("Falsche Adresse? Korrigieren")).toHaveCount(0);

    // A reload after two minutes: the receipt shows the booking with the address masked, and no correction.
    const reference = await referenceOf(page);
    const { id, key } = await bookingByReference(reference);
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    const receiptUrl = `/${studio.username}/termin?receipt=${encodeURIComponent(receiptFor(id, 180))}`;
    await page.goto(receiptUrl);
    await expect(page.locator("#success-title")).toHaveText("Gebucht");
    await expect(successLine(page)).toContainText("k•••@e•••");
    // The receipt authorises nothing: neither its HTML nor its RSC payload carries the idempotency key, which would
    // replay the create (review of B4 and B6).
    const receiptPage = await page.request.get(receiptUrl);
    expect(await receiptPage.text()).not.toContain(key);
    expect(await page.content()).not.toContain(key);
    await expect(page.locator("[data-booking-success]")).not.toContainText(corrected);
    await expect(page.getByText("Falsche Adresse? Korrigieren")).toHaveCount(0);
    await expectNoPageChrome(page);
    expect(await axe(page)).toEqual([]);

    // The foot: the creator's legal notice, the privacy notice, the report, "Link erneut senden".
    const foot = page.locator("footer");
    await expect(foot.getByRole("link", { name: "Impressum" })).toHaveAttribute("href", `/${studio.username}#imprint`);
    await expect(foot.getByRole("link", { name: "Datenschutz" })).toBeVisible();
    await expect(foot.getByRole("link", { name: "Melden" })).toBeVisible();
    await foot.getByText("Schon gebucht?").click();
    await foot.locator("#booking-link-email").fill(corrected);
    await foot.getByRole("button", { name: "Link erneut senden" }).click();
    await expect(foot.getByText("Wenn es zu dieser Adresse eine Buchung gibt, ist der Link unterwegs.")).toBeVisible();

    // "Weiteren Termin buchen" leads back to the start.
    await page.getByRole("link", { name: "Weiteren Termin buchen" }).click();
    await expect(title(page)).toHaveText("Wann passt es dir?");
    expect(new URL(page.url()).search).toBe("");
  });

  test("Enter in a field sends a free appointment and never changes the language; the languages work on a form that came back from the code screen @real", async ({ page }) => {
    const studio = await account();
    await page.goto(await step3Of(page, `/${studio.username}/termin`));
    await hydrated(page, "form#booking-details");
    const email = visitorEmail();
    await page.locator("#field-name").fill("Vera Besucherin");
    await page.locator("#field-email").fill(email);
    // Too fast for a person: the code. Then another address, and the same step in the other language, all kept.
    await page.locator("#field-email").press("Enter");
    await page.getByRole("button", { name: "Andere E-Mail-Adresse" }).click();
    await expect(details(page)).toBeVisible();
    const phone = (page.viewportSize()?.width ?? 0) < 640;
    if (phone) await page.locator("header nav summary").click();
    await page.locator('button[value="lang:en"]').locator("visible=true").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("#field-name")).toHaveValue("Vera Besucherin");
    await expect(page.locator("#field-email")).toHaveValue(email);
    await hydrated(page, "form#booking-details");
    await page.waitForTimeout(3_000);
    await page.locator("#field-email").press("Enter");
    await expect(page.locator("[data-booking-success=confirmed]")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("§ 312j: the button names what the visitor commits to, by price and approval, in de, en and ar @real", async ({ page }) => {
    const massage = await chili();
    const request = await account({ approval: "manual" });
    const label = async (path: string) => {
      await page.goto(await step3Of(page, path));
      return (await submitDetails(page).innerText()).trim();
    };
    const classic = (place: string, minutes: number, lang = "") => `/${massage.username}/termin?service=${massage.services.classic}&place=${place}&minutes=${String(minutes)}${lang}`;
    expect(await label(classic(massage.places.studio, 60))).toBe("Zahlungspflichtig buchen");
    expect(await label(classic(massage.places.visit, 90))).toBe("Zahlungspflichtig anfragen");
    expect(await label(classic(massage.places.studio, 60, "&lang=en"))).toBe("Book with obligation to pay");
    expect(await label(classic(massage.places.visit, 90, "&lang=en"))).toBe("Request with obligation to pay");
    expect(await label(classic(massage.places.visit, 90, "&lang=ar"))).toBe("أرسل طلب الحجز مع الالتزام بالدفع عند التأكيد");
    expect(await label(`/${request.username}/termin`)).toBe("Anfrage senden");
    expect(await label(`/${request.username}/termin?lang=en`)).toBe("Send request");
    expect(await label(`/${request.username}/termin?lang=ar`)).toBe("أرسل طلب الحجز");
  });

  test("step 3 says with whom the appointment is, with and without a price, and the right to object, without anything opened, in de, en and ar; axe 0 @real", async ({ page }) => {
    test.slow();
    const studio = await account();
    const massage = await chili();
    for (const lang of ["de", "en", "ar"] as const) {
      const words = MESSAGES[lang].booking.flow;
      const apart = (text: string) => (lang === "ar" ? `\u2068${text}\u2069` : text);
      for (const [path, trader] of [
        [`/${studio.username}/termin?lang=${lang}`, words.details.traderFree.replaceAll("{name}", apart("Mara Seebach"))],
        [`/${massage.username}/termin?service=${massage.services.classic}&place=${massage.places.studio}&minutes=60&lang=${lang}`, words.details.traderPaid.replaceAll("{name}", apart("Chili Massage"))],
      ] as const) {
        await page.goto(await step3Of(page, path));
        await hydrated(page, "form#booking-details");
        const notice = page.locator("[data-booking-notice]");
        await expect(notice.locator("details")).not.toHaveAttribute("open");
        await expect(notice.locator("[data-booking-trader]")).toBeVisible();
        await expect(notice.locator("[data-booking-trader]")).toHaveText(trader);
        await expect(notice.locator("[data-booking-object]")).toBeVisible();
        await expect(notice.locator("[data-booking-object]")).toContainText(words.notice.object.split(/[:：]/)[0] ?? "");
        // The rest is behind the summary, with the way to the part of the privacy policy about bookings.
        await notice.locator("summary").click();
        await expect(notice.getByText(words.notice.own.replace("{contact}", apart(COMPANY.email)))).toBeVisible();
        await expect(notice.getByRole("link", { name: words.notice.privacy })).toHaveAttribute("href", `/${lang}/datenschutz#terminbuchung`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${lang}: no sideways scroll`).toBe(true);
        expect(await axe(page), `${lang} ${trader}`).toEqual([]);
      }
    }
  });

  test("a long e-mail address breaks inside the notice at 320 px, in de, en and ar @real", async ({ page }) => {
    const studio = await account();
    const address = "terminvereinbarung@physiotherapie-am-stadtpark-winterhude.example.com";
    await sql(`update public.sites set legal = legal || jsonb_build_object('email', ${literal(address)}) where profile_id = ${literal(studio.id)};`);
    await page.setViewportSize({ width: 320, height: 568 });
    for (const lang of ["de", "en", "ar"] as const) {
      await page.goto(await step3Of(page, `/${studio.username}/termin?lang=${lang}`));
      await hydrated(page, "form#booking-details");
      const notice = page.locator("[data-booking-notice]");
      await notice.locator("summary").click();
      await expect(notice.locator("[data-booking-object]")).toContainText(address);
      expect(await notice.evaluate((element) => [element, ...element.querySelectorAll("p")].filter((each) => each.scrollWidth > each.clientWidth + 1 || each.getBoundingClientRect().right > window.innerWidth).length), lang).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${lang}: no sideways scroll`).toBe(true);
    }
  });

  test("„Dein Termin“ reads nothing the browser keeps but the chosen look, and writes nothing @real", async ({ page, context }) => {
    await page.addInitScript(() => {
      const seen: string[] = [];
      Object.assign(window, { __storage: seen });
      for (const name of ["getItem", "setItem", "removeItem", "key"] as const) {
        const real = Object.getOwnPropertyDescriptor(Storage.prototype, name)?.value as (this: Storage, ...values: unknown[]) => unknown;
        Object.defineProperty(Storage.prototype, name, {
          configurable: true,
          value(this: Storage, ...values: unknown[]) {
            seen.push(`${name} ${String(values[0])}`);
            return real.apply(this, values);
          },
        });
      }
    });
    for (const lang of ["de", "en", "ar"] as const) {
      const response = await page.goto(`/${lang}/termin`);
      expect(response?.status()).toBe(200);
      await page.waitForLoadState("networkidle");
      const seen = await page.evaluate(() => (window as unknown as { __storage: string[] }).__storage);
      expect([...new Set(seen)], lang).toEqual(["getItem ly-theme"]);
    }
    expect(await context.cookies()).toEqual([]);
  });

  test("step 3 asks for a phone number and a note when the creator does; errors stand beside their fields and the summary takes focus @real", async ({ page }) => {
    const studio = await account();
    await sql(`update public.booking_settings set phone_field = 'required', note_field = true, policy = 'Bitte 10 Minuten vorher da sein.' where profile_id = ${literal(studio.id)};`);
    await page.goto(`/${studio.username}/termin`);
    await firstTime(page, new Taps());
    await hydrated(page, "form#booking-details");
    await expect(page.locator("#field-phone")).toHaveAttribute("type", "tel");
    await expect(page.locator("#field-phone")).toHaveAttribute("autocomplete", "tel");
    await expect(page.locator("#field-phone")).toHaveAttribute("dir", "ltr");
    await expect(page.locator("#field-note-hint")).toHaveText("Bitte keine Gesundheitsangaben.");
    await expect(page.locator("#field-note")).toHaveAttribute("aria-describedby", "field-note-hint");
    // The creator's terms stand open before the form; the cut-off in words (a day by default).
    await expect(terms(page).getByRole("heading", { name: "Bedingungen von Studio Seebach" })).toBeVisible();
    await expect(terms(page).getByText("Bitte 10 Minuten vorher da sein.")).toBeVisible();
    await expect(page.getByText("Absagen oder verschieben kannst du bis 1 Tag vor dem Termin.")).toBeVisible();

    await submitDetails(page).click();
    const summary = page.locator("form#booking-details [role=alert]");
    await expect(summary).toBeFocused();
    await expect(summary).toContainText("Bitte prüfe deine Angaben");
    for (const name of ["name", "email", "phone"]) {
      await expect(page.locator(`#field-${name}`)).toHaveAttribute("aria-invalid", "true");
      await expect(page.locator(`#field-${name}`)).toHaveAttribute("aria-describedby", new RegExp(`field-${name}-error`));
      await expect(page.locator(`#field-${name}-error`)).toBeVisible();
    }
    await expect(page.locator("#field-note")).not.toHaveAttribute("aria-invalid", "true");
    expect(await axe(page)).toEqual([]);
  });

  test("the creator's terms are read before the button in de, en and ar: never folded, whole at 500 characters and 320 px @real", async ({ page }) => {
    const studio = await account();
    // As long as they may be, in the creator's own language, with a line break and a word no line holds.
    const text = `Bei Absage am selben Tag berechne ich 50 % des Preises.\nMehr: ${"x".repeat(90)}\n${"Bitte komm pünktlich und sag früh Bescheid. ".repeat(12)}`.slice(0, 500).trim();
    await sql(`update public.booking_settings set policy = ${literal(text)} where profile_id = ${literal(studio.id)};`);
    await page.setViewportSize({ width: 320, height: 568 });
    for (const [lang, title] of [["", "Bedingungen von Studio Seebach"], ["?lang=en", "Terms of Studio Seebach"], ["?lang=ar", "شروط \u2068Studio Seebach\u2069"]] as const) {
      await page.goto(await step3Of(page, `/${studio.username}/termin${lang}`));
      await hydrated(page, "form#booking-details");
      await expect(terms(page).getByRole("heading"), lang).toHaveText(title);
      const shown = terms(page).locator("p");
      await expect(shown, lang).toBeVisible();
      expect((await shown.innerText()).trim(), lang).toBe(text);
      // Not behind anything that has to be opened, and above the button that books.
      expect(await terms(page).evaluate((element) => element.closest("details") === null), lang).toBe(true);
      const [above, button] = await Promise.all([shown.boundingBox(), submitDetails(page).boundingBox()]);
      expect((above?.y ?? Infinity) + (above?.height ?? 0), lang).toBeLessThan(button?.y ?? 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), lang).toBe(true);
      expect(await axe(page), lang).toEqual([]);
    }
  });

  test("a studio and a visitor in the creator's zone: no zone line @real", async ({ page }) => {
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await hydrated(page);
    await times(page).first().click();
    await expect(bar(page)).toBeVisible();
    await expect(page.getByText(/^Zeitzone:/)).toHaveCount(0);
    await expect(page.getByText(/^= /)).toHaveCount(0);
  });

  test("errors: a time taken meanwhile leads to step 2 with the choices and three nearest times (EG5); a stale start says so (DG2c) @real", async ({ page, request, baseURL }) => {
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    const start = await firstTime(page, new Taps());
    await hydrated(page, "form#booking-details");
    const step3 = page.url();
    // Another visitor books the same time first.
    const other = await request.post(`/api/bookings/${studio.username}`, { headers: ownPage(baseURL, nextAddress()), data: bookingRequest(studio, { startsAt: start }) });
    expect(other.status()).toBe(201);
    await fill(page, visitorEmail());
    await submitDetails(page).click();
    await expect(title(page)).toHaveText("Wann passt es dir?");
    const note = page.locator("main [role=status]", { hasText: "Diese Zeit ist nicht mehr frei." });
    await expect(note).toBeVisible();
    await expect(note).toContainText("Diese Zeiten sind frei:");
    await expect(note.getByRole("link")).toHaveCount(3);
    await expect(page).toHaveURL(/[?&]service=.*[?&]minutes=60/);
    expect(await axe(page)).toEqual([]);
    // A stale ?start= opened again: checked without writing, and step 2 says so.
    await page.goto(step3);
    await expect(title(page)).toHaveText("Wann passt es dir?");
    await expect(page.locator("main [role=status]", { hasText: "Diese Zeit ist nicht mehr frei." })).toBeVisible();
    const made = await sql(`select 'made', count(*) from public.bookings where profile_id = ${literal(studio.id)};`);
    expect(field(made, "made")).toBe("1");
  });

  test("errors: times that fail to load keep the day links working (DG2b); nothing free in the window gives the contact ways (DG2a) @real", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await hydrated(page);
    // A flag ends the failure, not unroute (see the key-reuse test below).
    let failing = true;
    await page.route(new RegExp(`/api/bookings/${studio.username}/slots(?:[?#]|$)`), (route) =>
      failing ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.fallback(),
    );
    await page.locator("[data-booking-strip]").getByRole("link", { name: "Nächste Woche" }).click();
    const failed = page.locator("[data-booking-times] [role=status]", { hasText: "Zeiten konnten nicht geladen werden" });
    await expect(failed).toBeVisible();
    await expect(failed.getByRole("button", { name: "Erneut versuchen" })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    // The new week's days stay links: a tap loads the day as a page.
    failing = false;
    const day = page.locator("[data-booking-strip] a[data-day]").nth(2);
    const chosen = (await day.getAttribute("data-day")) ?? "";
    await day.click();
    await expect(page).toHaveURL(new RegExp(`[?&]day=${chosen}`));
    await expect(chosenDay(page)).toHaveAttribute("data-day", chosen);
    await expect(times(page).first()).toBeVisible();

    const closed = await account();
    await sql(`delete from public.booking_hours where profile_id = ${literal(closed.id)};`);
    await page.goto(`/${closed.username}/termin`);
    await expect(page.getByText(/^Bis .+ ist nichts frei\.$/)).toBeVisible();
    await expect(page.getByText("So erreichst du Studio Seebach:")).toBeVisible();
    await expect(page.getByRole("link", { name: /E-Mail schreiben/ })).toHaveAttribute("href", `mailto:${closed.email}`);
    expect(await axe(page)).toEqual([]);
  });

  test("errors: bookings off answer 200 with the contact ways; a failing render shows the flow's own error view (DG2e) @real", async ({ page }) => {
    const off = await account();
    await sql(`update public.booking_settings set enabled = false where profile_id = ${literal(off.id)};`);
    const answer = await page.goto(`/${off.username}/termin`);
    expect(answer?.status()).toBe(200);
    await expect(title(page)).toHaveText("Buchungen sind gerade nicht möglich.");
    await expect(page.getByText("Du kannst Studio Seebach direkt erreichen.")).toBeVisible();
    await expect(page.getByRole("link", { name: /E-Mail schreiben/ })).toHaveAttribute("href", `mailto:${off.email}`);
    await expect(page.getByRole("link", { name: "Zur Seite von Studio Seebach" })).toHaveAttribute("href", `/${off.username}`);
    await expectNoPageChrome(page);
    expect(await axe(page)).toEqual([]);

    // A zone the database takes (a POSIX rule) and the browser's Intl does not: the render fails, error.tsx answers.
    const broken = await account();
    await sql(`update public.booking_settings set time_zone = 'XYZ+3' where profile_id = ${literal(broken.id)};`);
    await page.goto(`/${broken.username}/termin`);
    await expect(page.getByRole("heading", { name: "Das hat gerade nicht geklappt" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Erneut versuchen" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Zurück zur Seite" })).toHaveAttribute("href", `/${broken.username}`);
    await expectNoPageChrome(page);
    expect(await axe(page)).toEqual([]);
  });
});

test.describe("a visitor in another zone @real", () => {
  test.use({ timezoneId: "America/New_York" });

  test("a video call names the creator's zone and the visitor's time, and offers „In meiner Zeitzone anzeigen“ (tz=visitor) @real", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const video = await account({ place: "video" });
    await page.goto(`/${video.username}/termin?day=${addDays(berlinToday(), 3)}`);
    await hydrated(page);
    const line = page.locator("[data-booking-times] p", { hasText: "Zeitzone:" });
    await expect(line).toHaveText("Zeitzone: Mitteleuropäische Zeit (UTC+1) · In meiner Zeitzone anzeigen");
    await times(page).first().click();
    await expect(page.locator("[data-booking-times]")).toContainText(/= \d{2}:\d{2} in New York \(UTC−5\)/);
    await page.getByRole("link", { name: "In meiner Zeitzone anzeigen" }).click();
    await expect(page).toHaveURL(/[?&]tz=visitor/);
    await hydrated(page);
    await expect(page.locator("[data-booking-times] p", { hasText: "Zeitzone:" })).toHaveText(/^Zeitzone: .+ \(UTC−5\)$/);
    await expect(page.getByRole("link", { name: "In meiner Zeitzone anzeigen" })).toHaveCount(0);
  });

  test("the code's validity is on the visitor's clock, and the success view adds their own time under the creator's (review of B4 and B6) @real", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const studio = await account();
    await page.goto(`/${studio.username}/termin?day=${addDays(berlinToday(), 2)}`);
    // The day's first time, 00:00 in Berlin, is the evening before in New York.
    const start = await firstTime(page, new Taps());
    await hydrated(page, "form#booking-details");
    await page.locator("#field-name").fill("Vera Eilig");
    await page.locator("#field-email").fill(visitorEmail("newyork"));
    // Sent within 3 s of the step: the code screen.
    await submitDetails(page).click();
    await expect(page.locator("#code-title")).toBeVisible();
    const reference = await page.locator("input[name=reference]").inputValue();
    const expires = await sql(`select 'expires', to_char(expires_at at time zone 'America/New_York', 'HH24:MI') from public.bookings where reference = ${literal(reference)};`);
    await expect(page.locator("#booking-code-valid")).toHaveText(`Gültig bis ${field(expires, "expires")}`);
    const { id } = await bookingByReference(reference);
    await sql(`update public.bookings set hold_code_hash = public.booking_code_hash(${literal(id)}, '482913') where id = ${literal(id)};`);
    await page.locator("#booking-code").fill("482913");
    await page.getByRole("button", { name: "Bestätigen" }).click();
    await expect(page.locator("#success-title")).toHaveText("Gebucht");
    const newYork = (options: Intl.DateTimeFormatOptions) => (at: number) => new Intl.DateTimeFormat("de-DE", { timeZone: "America/New_York", ...options }).format(new Date(at));
    const clock = newYork({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const day = newYork({ weekday: "long", day: "numeric", month: "long" });
    const at = Date.parse(start);
    const yours = page.locator("[data-booking-success] [data-your-time]");
    await expect(yours).toContainText("In deiner Zeitzone:");
    // Another date there: the line names it.
    await expect(yours).toContainText(day(at));
    await expect(yours).toContainText(`${clock(at)}–${clock(at + 60 * 60_000)}`);
  });

  test("a studio names the zone once the visitor's differs, without the offer to switch @real", async ({ page }) => {
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await hydrated(page);
    await expect(page.locator("[data-booking-times] p", { hasText: "Zeitzone:" })).toHaveText("Zeitzone: Mitteleuropäische Zeit (UTC+1)");
    await times(page).first().click();
    await expect(page.locator("[data-booking-times]")).toContainText(/= \d{2}:\d{2} in New York \(UTC−5\)/);
  });
});

test.describe("the flow without JavaScript @real", () => {
  test.use({ javaScriptEnabled: false });

  test("the whole flow: an inline „Weiter“, the server action's 200 no-store answer, the manage token only in hidden fields; a reload sends the same key @real", async ({ page, browser }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const studio = await account();
    const taps = new Taps();
    await page.goto(`/${studio.username}`);
    await taps.on(bookingAction(page));
    await expect(title(page)).toHaveText("Wann passt es dir?");
    // Without JavaScript only a video or phone call names a zone (the browser's zone is unknown).
    await expect(page.getByText(/^Zeitzone:/)).toHaveCount(0);
    await expect(page.locator("[data-booking-strip]").getByRole("link", { name: "Datum wählen" })).toHaveAttribute("href", /[?&]view=month/);
    expect(await axeWithoutScripts(page, browser)).toEqual([]);
    await firstTime(page, taps, false);
    const email = visitorEmail("ohne-js");
    await fill(page, email);
    const answered = postTo(page, `/${studio.username}/termin`);
    await taps.on(submitDetails(page));
    const answer = await answered;
    expect(answer.status()).toBe(200);
    expect(answer.headers()["cache-control"]).toContain("no-store");
    await expect(page.locator("#success-title")).toHaveText("Gebucht");
    await expect(successLine(page)).toContainText(`Bestätigung wird an ${email} gesendet`);
    expect(taps.count).toBeLessThanOrEqual(6);

    // The manage token: in hidden fields only, never in an address or a visible field.
    const token = await page.locator("form[data-refresh] input[type=hidden][name=token]").inputValue();
    expect(token.length).toBeGreaterThan(20);
    expect(page.url()).not.toContain(token);
    await expect(page.locator(`input[type=hidden][value="${token}"]`)).toHaveCount(3);
    await expect(page.locator(`input:not([type=hidden])[value="${token}"]`)).toHaveCount(0);
    await expect(page.locator(`[href*="${token}"], [action*="${token}"], [src*="${token}"], [formaction*="${token}"]`)).toHaveCount(0);
    expect(await axeWithoutScripts(page, browser)).toEqual([]);

    // A reload sends the same form, so the same key: the same booking, and no second confirmation.
    const reference = await referenceOf(page);
    const { id } = await bookingByReference(reference);
    const mails = (await outboxOf(id)).length;
    expect(mails).toBeGreaterThan(0);
    const again = postTo(page, `/${studio.username}/termin`);
    await page.reload();
    expect((await again).status()).toBe(200);
    await expect(page.locator("#success-title")).toHaveText("Gebucht");
    await expect(page.locator("[data-booking-success]")).toContainText(reference);
    expect((await outboxOf(id)).length).toBe(mails);
    const made = await sql(`select 'made', count(*) from public.bookings where profile_id = ${literal(studio.id)};`);
    expect(field(made, "made")).toBe("1");

    // "Aktualisieren" reads the state again; "Korrigieren" replaces the address once.
    await page.getByRole("button", { name: "Aktualisieren" }).click();
    await expect(page.locator("#success-title")).toHaveText("Gebucht");
    const corrected = visitorEmail("korrektur");
    await page.getByText("Falsche Adresse? Korrigieren").click();
    await page.locator("#booking-new-email").fill(corrected);
    await page.getByRole("button", { name: "Adresse korrigieren" }).click();
    await expect(page.getByText("Adresse korrigiert.")).toBeVisible();
    await expect(successLine(page)).toContainText(corrected);
    await expect(page.getByText("Falsche Adresse? Korrigieren")).toHaveCount(0);

    // The calendar file without JavaScript: the same POST form.
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "In den Kalender" }).click();
    expect((await download).suggestedFilename()).toBe(`${reference}.ics`);
  });

  for (const width of [390, 1024]) {
    test(`a date six weeks out at ${String(width)} px through the month as a page: one tap per month, the day @real`, async ({ page, browser }) => {
      await page.setViewportSize({ width, height: 844 });
      const phone = width < 768;
      const studio = await account();
      const today = berlinToday();
      const target = addDays(today, 42);
      const months = monthsBetween(today, target);
      const taps = new Taps();
      await page.goto(`/${studio.username}/termin`);
      if (phone) {
        await taps.on(page.locator("[data-booking-strip]").getByRole("link", { name: "Datum wählen" }));
        await expect(page).toHaveURL(/[?&]view=month/);
      }
      const month = page.locator("[data-booking-month]");
      await expect(month.locator("table")).toBeVisible();
      for (let step = 0; step < months; step += 1) await taps.on(month.getByRole("link", { name: "Nächster Monat" }));
      await taps.on(month.locator(`a[data-day="${target}"]`));
      await expect(chosenDay(page)).toHaveAttribute("data-day", target);
      await expect(times(page).first()).toBeAttached();
      expect(taps.count).toBe((phone ? 1 : 0) + months + 1);
      if (months <= (phone ? 1 : 2)) expect(taps.count).toBeLessThanOrEqual(3);
      expect(await axeWithoutScripts(page, browser)).toEqual([]);
    });
  }

  test("a video call names its zone without JavaScript; a studio does not @real", async ({ page }) => {
    const video = await account({ place: "video" });
    await page.goto(`/${video.username}/termin`);
    await expect(page.locator("[data-booking-times] p", { hasText: "Zeitzone:" })).toHaveText("Zeitzone: Mitteleuropäische Zeit (UTC+1)");
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await expect(page.getByText(/^Zeitzone:/)).toHaveCount(0);
  });

  test("a reused key (422) and a busy database (503) show step 3 again with every field and a fresh key @real", async ({ page, request, baseURL }) => {
    test.setTimeout(90_000);
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await firstTime(page, new Taps(), false);
    // A key another booking already used: the server action's create answers 422 key_reuse.
    const used = randomUUID();
    const first = await request.post(`/api/bookings/${studio.username}`, { headers: ownPage(baseURL, nextAddress()), data: bookingRequest(studio, { idempotencyKey: used, startsAt: hourIn(9) }) });
    expect(first.status()).toBe(201);
    const key = await page.locator("input[name=idempotencyKey]").inputValue();
    // The swap ends with a flag, not with unroute: removing a page's last route while a request is in flight lets
    // Playwright continue that request itself, and the context's own route (real.ts) then finds it handled.
    let swapping = true;
    await page.route(new RegExp(`/${studio.username}/termin(?:[?#]|$)`), async (route) => {
      if (!swapping || route.request().method() !== "POST") return route.fallback();
      return route.fallback({ postData: (route.request().postData() ?? "").replaceAll(key, used) });
    });
    const email = visitorEmail("wieder");
    await fill(page, email, { name: "Vera Wieder" });
    const reused = postTo(page, `/${studio.username}/termin`);
    await submitDetails(page).click();
    expect((await reused).status()).toBe(200);
    await expect(page.locator("form#booking-details [role=alert]")).toContainText("Bitte noch einmal senden.");
    await expect(page.locator("#field-name")).toHaveValue("Vera Wieder");
    await expect(page.locator("#field-email")).toHaveValue(email);
    const fresh = await page.locator("input[name=idempotencyKey]").inputValue();
    expect(fresh).not.toBe(key);
    expect(fresh).not.toBe(used);
    swapping = false;

    // A held settings row: the create waits 3 s and answers 503 busy_retry; step 3 again, the fields kept, a new key.
    await page.waitForTimeout(3_500);
    const marker = `flow-busy-${randomUUID()}`;
    const holder = session(`
begin;
select 'held', profile_id from public.booking_settings where profile_id = ${literal(studio.id)} for update;
select 'slept', pg_sleep(8), ${literal(marker)};
commit;
`);
    await sleeping(marker);
    const busy = postTo(page, `/${studio.username}/termin`);
    await submitDetails(page).click();
    expect((await busy).status()).toBe(200);
    await expect(page.locator("form#booking-details [role=alert]")).toContainText("Bitte noch einmal senden.");
    await expect(page.locator("#field-name")).toHaveValue("Vera Wieder");
    await expect(page.locator("#field-email")).toHaveValue(email);
    expect(await page.locator("input[name=idempotencyKey]").inputValue()).not.toBe(fresh);
    const held = await holder;
    expect(held.code, held.messages).toBe(0);
    const made = await sql(`select 'made', count(*) from public.bookings where profile_id = ${literal(studio.id)};`);
    expect(field(made, "made"), "only the other visitor's booking").toBe("1");
  });
});

test.describe("an Arabic visitor @real", () => {
  test.use({ locale: "ar-EG" });

  test("DG1: an Arabic visitor of a German page books in Arabic; lang and dir follow, step 3 keeps every field across the switch, no cookie @real", async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const studio = await account();
    await page.goto(`/${studio.username}/termin`);
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    // At 320 px the avatar, the name and the language `<details>` share one row.
    const header = page.locator("[data-booking-frame] > header");
    const boxes = await Promise.all([header.locator("a > span").first(), header.locator("a bdi"), header.locator("details")].map((part) => part.boundingBox()));
    for (const box of boxes) expect(box).not.toBeNull();
    const [avatar, name, menu] = boxes.map((box) => ({ top: box?.y ?? 0, bottom: (box?.y ?? 0) + (box?.height ?? 0) }));
    for (const other of [name, menu]) expect(Math.max(avatar?.top ?? 0, other?.top ?? 0)).toBeLessThan(Math.min(avatar?.bottom ?? 0, other?.bottom ?? 0));
    await expect(header.locator("details summary")).toHaveText("DE");
    await expect(header.locator("details summary")).toHaveAttribute("aria-label", "Sprache: Deutsch, DE");

    await header.locator("details summary").click();
    const arabic = header.locator("details a[hreflang=ar]");
    await expect(arabic).toHaveAttribute("lang", "ar");
    await arabic.click();
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(title(page)).toHaveText("متى يناسبك؟");
    await firstTime(page, new Taps());
    await expect(title(page)).toHaveText("بياناتك");
    const email = visitorEmail("arabisch");
    await page.locator("#field-name").fill("ليلى حسن");
    await page.locator("#field-email").fill(email);

    // The switch on step 3 sends the step's own form: the same step in English, every field kept.
    await header.locator("details summary").click();
    await header.locator("details button[value='lang:en']").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(title(page)).toHaveText("Your details");
    await expect(page.locator("#field-name")).toHaveValue("ليلى حسن");
    await expect(page.locator("#field-email")).toHaveValue(email);
    await header.locator("details summary").click();
    await header.locator("details button[value='lang:ar']").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(title(page)).toHaveText("بياناتك");
    await expect(page.locator("#field-name")).toHaveValue("ليلى حسن");
    await expect(page.locator("#field-email")).toHaveValue(email);
    await hydrated(page, "form#booking-details");
    await page.waitForTimeout(3_500);
    await submitDetails(page).click();
    await expect(page.locator("#success-title")).toHaveText("تم الحجز");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("navigation", { name: "اللغة" })).toBeHidden();
    expect(await axe(page)).toEqual([]);
    expect(await context.cookies()).toEqual([]);
  });
});

test.describe("an Arabic visitor of a Latin title @real", () => {
  test.use({ locale: "ar-EG" });

  test("„1:1 Session“ keeps its order in Arabic in the progress and step 3's summary (review of B4 and B6) @real", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const studio = await account({ title: "1:1 Session" });
    await page.goto(`/${studio.username}/termin`);
    const header = page.locator("[data-booking-frame] > header");
    await header.locator("details summary").click();
    await header.locator("details a[hreflang=ar]").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const progress = page.locator("div[data-booking-hide-after]");
    expect(await inOrder(progress, "1:1 Session", "1:1", "Session"), "the progress, step 2").toBe(true);
    await firstTime(page, new Taps());
    expect(await inOrder(progress, "1:1 Session", "1:1", "Session"), "the progress, step 3").toBe(true);
    expect(await inOrder(page.locator("main dl").first(), "1:1 Session", "1:1", "Session"), "step 3's summary").toBe(true);
  });
});

test.describe("widths, motion and colours @real", () => {
  test("the progress at 360 px with an 80-character title: the steps stay one line in de, en and ar, the title wraps in its summary line @real", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const long = "Ausführliche Erstberatung zu Ernährung, Bewegung und Schlaf mit einem Wochenplan";
    expect(long).toHaveLength(80);
    const studio = await account({ title: long });
    for (const lang of ["de", "en", "ar"]) {
      await page.goto(`/${studio.username}/termin${lang === "de" ? "" : `?lang=${lang}`}`);
      const steps = page.locator("main ol").first();
      const measure = await steps.evaluate((list) => {
        const labels = [...list.querySelectorAll("li > span:not([aria-hidden])")].map((label) => {
          const box = label.getBoundingClientRect();
          return { top: Math.round(box.top), height: box.height, line: Number.parseFloat(getComputedStyle(label).lineHeight) };
        });
        return { labels, overflow: list.scrollWidth - list.clientWidth };
      });
      expect(measure.labels, `${lang}: three labels`).toHaveLength(3);
      expect(new Set(measure.labels.map((label) => label.top)).size, `${lang}: the three steps on one line`).toBe(1);
      for (const label of measure.labels) expect(Math.round(label.height / label.line), `${lang}: a label stays on one line`).toBe(1);
      expect(measure.overflow, `${lang}: nothing of the steps overflows`).toBeLessThanOrEqual(0);
      const line = page.locator("main p", { hasText: long });
      await expect(line).toBeVisible();
      const lines = await line.evaluate((element) => ({ lines: Math.round(element.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(element).lineHeight)), overflow: element.scrollWidth - element.clientWidth }));
      expect(lines.lines, `${lang}: the title wraps in its summary line`).toBeGreaterThanOrEqual(2);
      expect(lines.overflow, `${lang}: the title never runs out sideways`).toBeLessThanOrEqual(0);
    }
  });

  test("44 px days: seven columns from 360 px, five below with the row scrolling; Arabic mirrors the week chevrons once and names the weekdays narrowly @real", async ({ page }) => {
    const studio = await account();
    for (const width of [360, 320]) {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(`/${studio.username}/termin`);
      const days = page.locator("[data-booking-strip] a[data-day]");
      await expect(days).toHaveCount(7);
      const boxes = await days.evaluateAll((links) => links.map((link) => link.getBoundingClientRect()).map((box) => ({ width: box.width, height: box.height, right: box.right })));
      for (const box of boxes) {
        expect(box.width, `${String(width)} px: a day is at least 44 px wide`).toBeGreaterThanOrEqual(44);
        expect(box.height, `${String(width)} px: a day is at least 44 px high`).toBeGreaterThanOrEqual(44);
      }
      const row = await page.locator("[data-booking-strip] ul").evaluate((list) => ({ scroll: list.scrollWidth, client: list.clientWidth, right: list.getBoundingClientRect().right }));
      if (width >= 360) {
        expect(row.scroll, "seven columns fit").toBeLessThanOrEqual(row.client);
      } else {
        expect(row.scroll, "the row scrolls").toBeGreaterThan(row.client);
        expect(boxes.filter((box) => box.right <= row.right + 0.5), "five columns in view").toHaveLength(5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${String(width)} px: no sideways scrolling`).toBe(true);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/${studio.username}/termin?lang=ar`);
    await hydrated(page);
    await times(page).first().click();
    await expect(bar(page)).toBeVisible();
    const flips = await page.evaluate(() => {
      const mirrors = (element: Element) => {
        const style = getComputedStyle(element);
        let matrix = new DOMMatrix();
        if (style.scale && style.scale !== "none") {
          const [sx = 1, sy = sx] = style.scale.split(" ").map(Number);
          matrix = matrix.scale(sx, sy);
        }
        if (style.transform && style.transform !== "none") matrix = matrix.multiply(new DOMMatrix(style.transform));
        return matrix.a * matrix.d - matrix.b * matrix.c < 0;
      };
      return [...document.querySelectorAll("[data-booking-strip] svg[data-icon-dir], [data-booking-bar] svg[data-icon-dir]")].map((svg) => {
        let count = 0;
        for (let element: Element | null = svg; element; element = element.parentElement) if (mirrors(element)) count += 1;
        const control = svg.closest("a, button");
        return { where: control?.getAttribute("aria-label") ?? control?.textContent ?? "", dir: svg.getAttribute("data-icon-dir"), count };
      });
    });
    expect(flips.length, "the week's chevron and the bar's arrow").toBeGreaterThanOrEqual(2);
    for (const glyph of flips) expect(glyph.count, `${glyph.where} (${String(glyph.dir)})`).toBe(glyph.dir === "fixed" ? 0 : 1);
    // Narrow weekdays in Arabic: one letter each.
    const heads = await page.locator("[data-booking-strip] a[data-day] > span:first-child").allTextContents();
    expect(heads).toHaveLength(7);
    const letters = new Intl.Segmenter("ar", { granularity: "grapheme" });
    for (const head of heads) expect(Array.from(letters.segment(head.trim())), head).toHaveLength(1);
  });

  test("focus is never hidden under the step-2 bar on an iPhone with a safe area @real", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const studio = await account();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
    await page.goto(`/${studio.username}/termin`);
    await hydrated(page);
    // A whole day of 24 times: today's end at the clock, and an afternoon's few fit the window.
    await chooseWholeDay(page);
    await hydrated(page);
    await times(page).first().click();
    await expect(bar(page)).toBeVisible();
    // The bar's row (a size token) between two spacing-3, the home indicator's 34 px below.
    expect(await bar(page).evaluate((element) => getComputedStyle(element).paddingBottom)).toBe("46px");
    expect(await bar(page).evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      (document.activeElement as HTMLElement | null)?.blur();
    });
    // A click on nothing at the top left starts the Tab walk at the top of the page (a blur keeps the old start).
    await page.mouse.click(1, 1);
    const hidden: string[] = [];
    let reached = 0;
    for (let press = 0; press < 80; press += 1) {
      await page.keyboard.press("Tab");
      const step = await page.evaluate(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || active === document.body) return null;
        const barElement = document.querySelector("[data-booking-bar]");
        if (!barElement || barElement.contains(active)) return { name: active.tagName, covered: 0 };
        const barBox = barElement.getBoundingClientRect();
        // A time's radio is drawn by its label: the label is what must stay in view.
        const target = active.closest("label") ?? active;
        const box = target.getBoundingClientRect();
        const overlap = Math.max(0, Math.min(box.bottom, barBox.bottom) - Math.max(box.top, barBox.top));
        const named = active.getAttribute("aria-label") ?? target.textContent;
        return { name: `${target.tagName.toLowerCase()} "${named.trim().slice(0, 30)}"`, covered: box.height > 0 ? overlap / box.height : 0 };
      });
      if (!step) break;
      reached += 1;
      if (step.covered > 0) hidden.push(`${step.name}: ${String(Math.round(step.covered * 100))} % under the bar`);
    }
    expect(reached).toBeGreaterThan(10);
    expect(hidden).toEqual([]);
    // The times are one radio group, one Tab stop: the arrow keys go through the day's 24 (review of B4 and B6). Forced
    // mutation, checked when written: with flow.css's `scroll-padding-bottom` set to 0 this fails.
    const walk = await arrowThroughTimes(page);
    expect(walk.below, "the day is longer than the window: the walk has to scroll").toBe(true);
    expect(walk.reached).toBe((await times(page).count()) - 1);
    expect(walk.hidden).toEqual([]);
  });

  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`motion (${reducedMotion}): ${reducedMotion === "reduce" ? "no fade and a still skeleton" : "one cross-fade into the success view and no slide; the skeleton pulses"} @real`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ reducedMotion });
      const studio = await account();
      // Every view transition the page starts, with what its animations change between their keyframes.
      await page.addInitScript(() => {
        const seen: string[][] = [];
        (window as unknown as { __fades: string[][] }).__fades = seen;
        const start = Object.getOwnPropertyDescriptor(Document.prototype, "startViewTransition")?.value as ((this: Document, update?: () => void) => ViewTransition) | undefined;
        if (!start) return;
        Document.prototype.startViewTransition = function (this: Document, update?: () => void) {
          const transition = start.call(this, update);
          void transition.ready.then(
            () => {
              seen.push(
                document.getAnimations().map((animation) => {
                  const effect = animation.effect as KeyframeEffect | null;
                  const frames = effect?.getKeyframes() ?? [];
                  const keys = new Set(frames.flatMap((frame) => Object.keys(frame).filter((key) => !["offset", "computedOffset", "easing", "composite"].includes(key))));
                  const changing = [...keys].filter((key) => new Set(frames.map((frame) => String(frame[key]))).size > 1).sort();
                  return `${effect?.pseudoElement ?? "element"}: ${changing.join(",")}`;
                }),
              );
            },
            () => seen.push(["skipped"]),
          );
          return transition;
        } as typeof Document.prototype.startViewTransition;
      });
      await page.goto(`/${studio.username}/termin`);
      await hydrated(page);
      // A week that loads slowly: its skeleton pulses only where motion is welcome.
      const slots = (url: URL) => url.pathname === `/api/bookings/${studio.username}/slots`;
      await page.route(slots, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        await route.fallback();
      });
      await page.locator("[data-booking-strip]").getByRole("link", { name: "Nächste Woche" }).click();
      const skeleton = page.locator("[data-booking-times] [aria-busy=true] > span:not(.sr-only)").first();
      await expect(skeleton).toBeVisible();
      const pulse = await skeleton.evaluate((element) => getComputedStyle(element).animationName);
      if (reducedMotion === "reduce") expect(pulse).toBe("none");
      else expect(pulse).not.toBe("none");
      await expect(times(page).first()).toBeVisible();

      await firstTime(page, new Taps());
      await hydrated(page, "form#booking-details");
      await fill(page, visitorEmail("bewegung"));
      await submitDetails(page).click();
      await expect(page.locator("#success-title")).toBeFocused();
      const fades = await page.evaluate(() => (window as unknown as { __fades: string[][] }).__fades);
      if (reducedMotion === "reduce") {
        expect(fades, "no view transition").toEqual([]);
      } else {
        expect(fades, "one cross-fade").toHaveLength(1);
        const animations = fades[0] ?? [];
        expect(animations.some((entry) => /::view-transition-(old|new)\(root\): .*opacity/.test(entry)), `a fade: ${animations.join(" | ")}`).toBe(true);
        const moving = animations.filter((entry) => /transform|translate|left|top|right|bottom|inset|margin/.test(entry.split(": ")[1] ?? ""));
        expect(moving, "nothing slides").toEqual([]);
      }
    });
  }

  test("forced colours: the chosen day, place, duration and time keep a frame and a check, not colour alone @real", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ forcedColors: "active" });
    const massage = await chili();
    await page.goto(`/${massage.username}/termin?service=${massage.services.classic}&place=${massage.places.visit}&minutes=90`);
    await hydrated(page);
    await times(page).first().click();
    const framed = async (locator: Locator) =>
      locator.evaluate((element) => {
        const style = getComputedStyle(element);
        return Number.parseFloat(style.borderTopWidth) > 0 || (style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0);
      });
    const chosen = [chosenDay(page), chosenRow(page, "Hausbesuch"), chosenRow(page, "90 Min."), page.locator("[data-booking-times] label:has(input:checked)")];
    for (const item of chosen) {
      await expect(item).toHaveCount(1);
      expect(await framed(item)).toBe(true);
      await expect(item.locator("svg").first()).toBeVisible();
    }
    expect(await axe(page)).toEqual([]);
  });
});
