import { randomUUID } from "node:crypto";

import type { APIRequestContext, Browser, Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { largeText } from "./admin-bookings";
import {
  agreedOf,
  agreementOf,
  bookingByReference,
  bookingRequest,
  bookingSecretKnown,
  bookingsOn,
  hourIn,
  nextAddress,
  ownPage,
  PAYMENT_NOTE,
  removeBookingAccount,
  seedBookingAccount,
  withdrawalsOf,
  type BookingAccount,
  type SeedOptions,
} from "./bookings";
import { literal, session } from "./db";
import { axe } from "./matrix";
import { expect, realEnabled, test } from "./real";

/**
 * An appointment with a price and its contract, as a visitor meets them, on a computer and a phone, in de, en and ar, with
 * and without JavaScript, against the local stack: step 3 with the right to withdraw, the box for the early start and the
 * order right above the button; an offer that changes while it is read; and "Vertrag widerrufen" (§ 356a BGB) from the
 * booking page, from the creator's page, from /termin and from a personal link, down to what the visitor is told and what
 * the database holds. axe on every state, the keyboard alone, and letters at twice their size.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");

test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

const MESSAGES = { de, en, ar } as const;
type Lang = keyof typeof MESSAGES;
const LANGS = ["de", "en", "ar"] as const;
/** The law's words, in Arabic with the German ones beside them. */
const LINK = { de: "Vertrag widerrufen", en: "Withdraw from contract", ar: "الانسحاب من العقد (Vertrag widerrufen)" } as const;

let seeded: BookingAccount[] = [];
test.afterEach(async () => {
  for (const account of seeded) await removeBookingAccount(account);
  seeded = [];
});

/** A creator with one paid service, 60 €. */
async function studio(options: SeedOptions = {}): Promise<BookingAccount> {
  const made = await seedBookingAccount({ price: 6000, ...options });
  seeded.push(made);
  return made;
}

async function sql(script: string): Promise<void> {
  const ran = await session(script);
  expect(ran.code, ran.messages).toBe(0);
}

interface Booked {
  token: string;
  reference: string;
  email: string;
  startsAt: string;
}

/** One paid booking through the create route, with what the page sends: the offer it showed, and the ticked box where there is one. */
async function book(request: APIRequestContext, baseURL: string | undefined, creator: BookingAccount, box = true): Promise<Booked> {
  const email = `besuch-${randomUUID().slice(0, 8)}@example.org`;
  const startsAt = hourIn(3);
  const created = await request.post(`/api/bookings/${creator.username}`, { headers: ownPage(baseURL, nextAddress()), data: bookingRequest(creator, { startsAt, email, agreed: await agreedOf(creator), ...(box ? { early: true } : {}) }) });
  expect(created.status()).toBe(201);
  const answer = (await created.json()) as { booking: { reference: string }; manageToken: string };
  return { token: answer.manageToken, reference: answer.booking.reference, email, startsAt };
}

const details = (page: Page) => page.locator("form#booking-details");
const order = (page: Page) => page.locator("[data-booking-order]");
const screen = (page: Page) => page.locator("[data-manage-screen]");
const box = (page: Page) => page.locator("#field-early");
const submitDetails = (page: Page) => details(page).locator("button[type=submit]:not([name])");
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Waits until React has taken over the element: before that, a click is the browser's alone. */
async function hydrated(page: Page, selector: string): Promise<void> {
  await page.waitForFunction((which) => Object.keys(document.querySelector(which) ?? {}).some((key) => key.startsWith("__react")), selector);
}

/** Step 3 of the creator's first free time. */
async function step3(page: Page, creator: BookingAccount, lang: Lang = "de"): Promise<void> {
  await page.goto(`/${creator.username}/termin?lang=${lang}`);
  const start = (await page.locator("[data-booking-times] label input").first().getAttribute("value")) ?? "";
  const address = new URL(page.url());
  address.searchParams.set("start", start);
  await page.goto(`${address.pathname}${address.search}`);
  await expect(details(page)).toBeVisible();
}

/** The form's own address, whose POSTs a test lets fail as a dead spot does. */
const isTermin = (url: URL) => url.pathname === "/de/termin";
const offline = (page: Page) => page.route(isTermin, (route) => (route.request().method() === "POST" ? route.abort("connectionreset") : route.continue()));

/** The field and its label stand below the sticky header, and the field's first line above the window's end. */
async function inSight(page: Page, field: string): Promise<void> {
  const top = async (selector: string) => (await page.locator(selector).boundingBox())?.y ?? -1;
  const header = await page.locator("header").first().boundingBox();
  await expect.poll(() => top(`label[for=${field.slice(1)}]`), { message: field }).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));
  expect(await top(field), field).toBeLessThan(page.viewportSize()?.height ?? 0);
}

/** A person's name and address, and the three seconds a person needs at least (§10). */
async function fill(page: Page, email: string): Promise<void> {
  await page.locator("#field-name").fill("Vera Besucherin");
  await page.locator("#field-email").fill(email);
  await page.waitForTimeout(3_500);
}

const visitor = () => `besuch-${randomUUID().slice(0, 8)}@example.org`;

/** The page's own markup, as a browser without JavaScript shows it, checked in one with it (axe runs in the page). */
async function axeWithoutScripts(page: Page, browser: Browser): Promise<string[]> {
  const html = (await page.content()).replace(/<script\b[\s\S]*?<\/script>/gi, "");
  const address = page.url().replace(/#.*$/, "");
  const viewport = page.viewportSize();
  const copy = await browser.newContext({ javaScriptEnabled: true, locale: "de-DE", timezoneId: "Europe/Berlin", ...(viewport ? { viewport } : {}) });
  try {
    const shown = await copy.newPage();
    await shown.route(
      (url) => url.href === address,
      (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }),
    );
    await shown.goto(address);
    return await axe(shown);
  } finally {
    await copy.close();
  }
}

/** Goes on by Tab until the element has the focus, and says how many it took. */
async function tabTo(page: Page, selector: string, most = 60): Promise<void> {
  for (let press = 0; press < most; press += 1) {
    if (await page.evaluate((which) => document.activeElement?.matches(which) ?? false, selector)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${selector}`);
}

test.describe("step 3 of an appointment with a price @real", () => {
  test("says the right, the contract and the order in de, en and ar, folds only the law's text, and has no violation with it open @real", async ({ page }) => {
    test.slow();
    const creator = await studio();
    // As long as the database takes one, with a line break and a word no phone has room for.
    const described = `Eine Stunde zu deinem Vorhaben.\nMit ${"Vorbereitungs".repeat(6)}gespräch. `.padEnd(299, "Danach weißt du, wie es weitergeht. ").trimEnd().concat("!");
    await sql(`update public.booking_services set description = ${literal(described)} where profile_id = ${literal(creator.id)};`);
    // The words on paying hold an address without a place to break it.
    const paid = `${PAYMENT_NOTE} https://www.paypal.example/paypalme/studioseebachberlinprenzlauerberg`;
    await sql(`update public.booking_settings set payment_note = ${literal(paid)} where profile_id = ${literal(creator.id)};`);
    for (const lang of LANGS) {
      const flow = MESSAGES[lang].booking.flow;
      await page.goto(`/${creator.username}/termin?lang=${lang}`);
      await expect(page.locator("[data-booking-pay]")).toContainText(paid);
      expect(await axe(page), `${lang}: step 2`).toEqual([]);
      await step3(page, creator, lang);
      await hydrated(page, "form#booking-details");
      await expect(box(page)).not.toBeChecked();
      // Nothing between the order and the button (§ 312j (2) BGB): not in the page's tree, and nothing drawn there.
      expect(await order(page).evaluate((element) => element.nextElementSibling?.matches("button[type=submit]")), lang).toBe(true);
      const [above, button] = [await order(page).boundingBox(), await submitDetails(page).boundingBox()];
      expect((button?.y ?? 0) - ((above?.y ?? 0) + (above?.height ?? 0)), lang).toBeLessThan(40);
      await expect(order(page)).toContainText("60");
      await expect(order(page)).toContainText("Beratung");
      expect(await order(page).locator("dd bdi").allTextContents(), lang).toContain(described);
      // What stays for 13 months is said where the rest of the notice is, and the way out stands apart from the legal links.
      await expect(page.locator("[data-booking-notice] details")).toContainText(flow.notice.proof);
      const [out, imprint] = [page.locator("[data-booking-revoke]"), page.locator("footer ul a").first()];
      await expect(out).not.toHaveCSS("border-top-width", "0px");
      await expect(imprint).toHaveCSS("border-top-width", "0px");
      expect((await out.boundingBox())?.height ?? 0, lang).toBeGreaterThanOrEqual(44);
      const right = page.locator("[data-booking-withdrawal]");
      await expect(right.getByRole("heading").first()).toHaveText(flow.withdrawal.title);
      await right.locator("summary").click();
      const law = right.locator('div[lang="de"][dir="ltr"]');
      await expect(law).toContainText("Widerrufsbelehrung");
      await expect(law).toContainText("Muster-Widerrufsformular");
      await expect(law.locator("a")).toHaveAttribute("href", new RegExp(`/de/termin\\?widerruf=${creator.username}$`));
      expect(await axe(page), `${lang}: step 3`).toEqual([]);
      // The whole label takes the tap, and a finger finds it.
      const label = page.locator("label", { has: box(page) });
      expect((await label.boundingBox())?.height ?? 0, lang).toBeGreaterThanOrEqual(44);
      await label.locator("span").first().click();
      await expect(box(page)).toBeChecked();
      for (const width of [320, 360, page.viewportSize()?.width ?? 390]) {
        await page.setViewportSize({ width, height: 700 });
        expect(await noSideways(page), `${lang} at ${String(width)}`).toBeLessThanOrEqual(0);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await largeText(page);
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await noSideways(page), `${lang}: text at 200 % at ${String(width)}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test("asks for the box and keeps what is typed; with it the booking is made and what was agreed is kept @real", async ({ page }) => {
    const creator = await studio();
    await step3(page, creator);
    await hydrated(page, "form#booking-details");
    const email = visitor();
    await fill(page, email);
    await submitDetails(page).click();
    const summary = page.locator("form#booking-details [role=alert]");
    await expect(summary).toBeFocused();
    await expect(summary.getByRole("link")).toHaveText([de.booking.flow.early.error]);
    await expect(box(page)).toHaveAttribute("aria-invalid", "true");
    await expect(box(page)).toHaveAttribute("aria-describedby", "field-early-error");
    await expect(page.locator("#field-email")).toHaveValue(email);
    expect(await axe(page)).toEqual([]);
    await summary.getByRole("link").click();
    await expect(box(page)).toBeFocused();
    await page.keyboard.press("Space");
    await expect(box(page)).toBeChecked();
    await submitDetails(page).click();
    await expect(page.locator("#success-title")).toHaveText(de.booking.flow.success.booked);
    await expect(page.locator("[data-booking-revoke]")).toHaveText(LINK.de);
    const reference = /LY-[0-9A-Z]{6}/.exec(await page.locator("[data-booking-success]").innerText())?.[0] ?? "";
    expect(await agreementOf(reference)).toBe("standard|6000|t|f|t");
  });

  test("Enter in a field neither orders nor changes the language: a paid appointment is ordered with its button @real", async ({ page }) => {
    const creator = await studio({ withdrawal: "leisure" });
    await step3(page, creator);
    await hydrated(page, "form#booking-details");
    await fill(page, visitor());
    const before = page.url();
    await page.locator("#field-email").press("Enter");
    await page.waitForTimeout(1_000);
    expect(page.url()).toBe(before);
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(submitDetails(page)).toBeVisible();
    await expect(page.locator("#field-name")).toHaveValue("Vera Besucherin");
    const none = await session(`select 'row', count(*) from public.bookings where profile_id = ${literal(creator.id)};`);
    expect(none.rows).toContain("row|0");
  });

  test("without a right to withdraw it says so, asks for no box, and books @real", async ({ page }) => {
    const creator = await studio({ withdrawal: "leisure" });
    await step3(page, creator, "en");
    await hydrated(page, "form#booking-details");
    await expect(page.locator("[data-booking-withdrawal]")).toContainText(en.booking.flow.withdrawal.leisure);
    await expect(page.locator("[data-booking-withdrawal] details")).toHaveCount(0);
    await expect(box(page)).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    await fill(page, visitor());
    await submitDetails(page).click();
    await expect(page.locator("[data-booking-success=confirmed]")).toBeVisible();
    const reference = /LY-[0-9A-Z]{6}/.exec(await page.locator("[data-booking-success]").innerText())?.[0] ?? "";
    expect(await agreementOf(reference)).toBe("leisure|6000|f|f");
  });

  for (const js of [true, false]) {
    test(`${js ? "with" : "without"} JavaScript: a price that changed meanwhile books nothing; the step comes back with everything typed, the new price and an empty box @real`, async ({ browser }) => {
      const creator = await studio();
      const context = await browser.newContext({ javaScriptEnabled: js, locale: "de-DE", timezoneId: "Europe/Berlin", viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await step3(page, creator);
      if (js) await hydrated(page, "form#booking-details");
      const email = visitor();
      await fill(page, email);
      await box(page).check();
      await sql(`update public.booking_service_options set price_cents = 7500 where profile_id = ${literal(creator.id)};`);
      await submitDetails(page).click();
      await expect(page.locator("form#booking-details [role=alert]")).toContainText(de.booking.flow.details.changed);
      await expect(page.locator("#field-name")).toHaveValue("Vera Besucherin");
      await expect(page.locator("#field-email")).toHaveValue(email);
      await expect(box(page)).not.toBeChecked();
      await expect(order(page)).toContainText("75");
      const none = await session(`select 'row', count(*) from public.bookings where profile_id = ${literal(creator.id)};`);
      expect(none.rows).toContain("row|0");
      expect(await (js ? axe(page) : axeWithoutScripts(page, browser))).toEqual([]);
      // Nothing else has to be done again: the box, and the button.
      if (js) await hydrated(page, "form#booking-details");
      await box(page).check();
      await submitDetails(page).click();
      await expect(page.locator("#success-title")).toHaveText(de.booking.flow.success.booked);
      const reference = /LY-[0-9A-Z]{6}/.exec(await page.locator("[data-booking-success]").innerText())?.[0] ?? "";
      expect(await agreementOf(reference)).toBe("standard|7500|t|f|t");
      await context.close();
    });
  }

  test("without JavaScript the box is asked for on the page that answers, everything typed kept @real", async ({ browser }) => {
    const creator = await studio();
    const context = await browser.newContext({ javaScriptEnabled: false, locale: "de-DE", timezoneId: "Europe/Berlin", viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await step3(page, creator);
    const email = visitor();
    await fill(page, email);
    await submitDetails(page).click();
    await expect(page.locator("form#booking-details [role=alert] a")).toHaveText([de.booking.flow.early.error]);
    await expect(page.locator("#field-email")).toHaveValue(email);
    await expect(box(page)).not.toBeChecked();
    expect(await axeWithoutScripts(page, browser)).toEqual([]);
    await box(page).check();
    await submitDetails(page).click();
    await expect(page.locator("#success-title")).toHaveText(de.booking.flow.success.booked);
    await context.close();
  });

  test("an address given up on the code screen, then a price that changed: the form still comes back whole @real", async ({ page }) => {
    const creator = await studio();
    await step3(page, creator);
    await hydrated(page, "form#booking-details");
    // A hurried form is asked for a code.
    await page.locator("#field-name").fill("Vera Besucherin");
    await page.locator("#field-email").fill(visitor());
    await box(page).check();
    await submitDetails(page).click();
    await page.getByRole("button", { name: "Andere E-Mail-Adresse" }).click();
    await expect(details(page)).toBeVisible();
    const email = visitor();
    await fill(page, email);
    await box(page).check();
    await sql(`update public.booking_service_options set price_cents = 8000 where profile_id = ${literal(creator.id)};`);
    await submitDetails(page).click();
    await expect(page.locator("form#booking-details [role=alert]")).toContainText(de.booking.flow.details.changed);
    await expect(page.locator("#field-email")).toHaveValue(email);
    await expect(order(page)).toContainText("80");
    await expect(box(page)).not.toBeChecked();
  });
});

test.describe("the form 'Vertrag widerrufen' @real", () => {
  test("is one link away from the booking page, the creator's page and /termin, and takes a declaration in words @real", async ({ page }) => {
    const creator = await studio();
    // From the booking page, on every step of it.
    await page.goto(`/${creator.username}/termin`);
    await page.locator("[data-booking-revoke]").click();
    await expect(page).toHaveURL(new RegExp(`/de/termin\\?widerruf=${creator.username}$`));
    await expect(page.locator("#manage-title")).toHaveText(LINK.de);
    await expect(screen(page)).toContainText("Studio Seebach");
    await expect(page.locator("#field-creator")).toHaveCount(0);
    // The page is the form: no second link of the same name under it.
    await expect(page.locator("[data-manage-revoke]")).toBeHidden();
    // From the creator's page, first in its footer.
    await page.goto(`/${creator.username}`);
    const footer = page.locator("footer a[data-revoke-link]").first();
    await expect(footer).toHaveText(LINK.de);
    await footer.click();
    await expect(page).toHaveURL(new RegExp(`/de/termin\\?widerruf=${creator.username}$`));
    // From /termin, which knows no creator: the form asks.
    await page.goto("/de/termin");
    await page.locator("[data-manage-revoke]").click();
    await expect(page.locator("#field-creator")).toBeVisible();

    await page.goto(`/de/termin?widerruf=${creator.username}`);
    await hydrated(page, "#manage");
    await page.locator("#field-name").fill("Vera Besucherin");
    await page.locator("#field-contract").fill("Die Beratung nächste Woche");
    const email = visitor();
    await page.locator("#field-email").fill(email);
    // Two taps are one declaration.
    await page.getByRole("button", { name: de.booking.revoke.submit }).dblclick();
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "revoked");
    await expect(page.locator("#manage-title")).toHaveText(de.booking.revoke.doneTitle);
    await expect(page.locator("#manage-title")).toBeFocused();
    // In sight, not under the page's header, though the form was longer than its answer.
    const [heading, header] = [await page.locator("#manage-title").boundingBox(), await page.locator("header").boundingBox()];
    expect(heading?.y ?? 0).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));
    await expect(page.locator("[data-revoke-received]")).toContainText("Europe/Berlin");
    await expect(screen(page)).toContainText("Die Beratung nächste Woche");
    await expect(screen(page)).toContainText(email);
    expect(await axe(page)).toEqual([]);
    expect(await withdrawalsOf(creator)).toEqual([`f~unmatched~Vera Besucherin~Die Beratung nächste Woche~${email}`]);
    expect(await page.context().cookies()).toEqual([]);
  });

  test("from 'Dein Termin' it comes filled in, cancels at once, and the time is free again @real", async ({ page, request, baseURL }) => {
    const creator = await studio();
    const booked = await book(request, baseURL, creator);
    await page.goto(`/de/termin#${booked.token}`);
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
    const acts = page.locator("[data-manage-screen] button[name=op]");
    await expect(acts).toHaveText(["Verschieben", "Absagen", LINK.de]);
    await expect(screen(page)).toContainText("Widerrufen: Du beendest den Vertrag");
    await expect(screen(page)).toContainText("Absagen: Du gibst nur diesen Termin auf");
    expect(await axe(page)).toEqual([]);
    // The cancel screen names it too.
    await page.getByRole("button", { name: "Absagen" }).click();
    await expect(page.locator("[data-manage-instead]")).toContainText("stattdessen den Vertrag widerrufen");
    expect(await axe(page)).toEqual([]);
    await page.locator("[data-manage-instead] button").click();
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "revoke");
    await expect(page.locator("#field-name")).toHaveValue("Vera Besucherin");
    await expect(page.locator("#field-email")).toHaveValue(booked.email);
    await expect(page.locator("#field-contract")).toHaveValue(new RegExp(`^Beratung, .*, ${booked.reference}$`));
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "revoked");
    await expect(screen(page)).toContainText(de.booking.revoke.cancelled);
    expect((await bookingByReference(booked.reference)).status).toBe("cancelled_visitor");
    expect(await agreementOf(booked.reference)).toBe("standard|6000|t|t|t");
    expect((await withdrawalsOf(creator))[0]).toMatch(/^t~cancelled~/);
    // The same time can be booked again.
    const again = await request.post(`/api/bookings/${creator.username}`, { headers: ownPage(baseURL, nextAddress()), data: bookingRequest(creator, { startsAt: booked.startsAt, agreed: await agreedOf(creator), early: true }) });
    expect(again.status()).toBe(201);
    // The booking says what happened to it.
    await page.goto(`/de/termin?neu#${booked.token}`);
    await expect(screen(page)).toContainText("Widerruf eingegangen am");
    await expect(page.getByRole("button", { name: LINK.de })).toHaveCount(0);
  });

  test("stays open after the creator's cut-off, for a request nobody answered, and is not there without a right @real", async ({ page, request, baseURL }) => {
    // Past the cut-off nothing can be moved or cancelled online; the contract can still be withdrawn from.
    const late = await studio();
    await sql(`update public.booking_settings set cancel_until_minutes = 10080 where profile_id = ${literal(late.id)};`);
    const closed = await book(request, baseURL, late);
    await page.goto(`/de/termin#${closed.token}`);
    await expect(page.locator("[data-manage-closed]")).toBeVisible();
    await expect(page.locator("[data-manage-screen] button[name=op]")).toHaveText([LINK.de]);
    await expect(screen(page)).not.toContainText("Absagen: Du gibst");
    expect(await axe(page)).toEqual([]);
    await page.getByRole("button", { name: LINK.de }).click();
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(screen(page)).toContainText(de.booking.revoke.cancelled);
    expect((await bookingByReference(closed.reference)).status).toBe("cancelled_visitor");

    // A request is taken back either way, and neither costs anything.
    const asked = await studio({ approval: "manual" });
    const open = await book(request, baseURL, asked);
    await page.goto(`/de/termin?anfrage#${open.token}`);
    await expect(page.locator("[data-manage-screen] button[name=op]")).toContainText([de.booking.manage.withdraw, LINK.de]);
    await expect(screen(page)).toContainText(de.booking.manage.revokeMeansOpen);
    await page.getByRole("button", { name: LINK.de }).click();
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(screen(page)).toContainText(de.booking.revoke.cancelled);
    expect((await withdrawalsOf(asked))[0]).toMatch(/^t~cancelled~/);

    // An exception of the law: no act on the booking, but the form at the page's foot takes a declaration all the same.
    const leisure = await studio({ withdrawal: "leisure" });
    const without = await book(request, baseURL, leisure, false);
    await page.goto(`/de/termin?freizeit#${without.token}`);
    await expect(page.locator("[data-manage-screen=booking]")).toBeVisible();
    await expect(page.locator("[data-manage-screen] button[name=op]").filter({ hasText: LINK.de })).toHaveCount(0);
    await expect(screen(page)).not.toContainText("Widerrufen: Du beendest");
    await expect(page.locator("[data-manage-revoke]")).toHaveAttribute("href", /\/de\/termin\?widerruf=/);
  });

  test("the e-mail's address opens it filled in, in the language of the link; a link that is dead gives the empty form and no error @real", async ({ page, request, baseURL }) => {
    const creator = await studio();
    const booked = await book(request, baseURL, creator);
    await page.goto(`/en/termin?widerruf=${creator.username}#${booked.token}`);
    await expect(page.locator("#field-email")).toHaveValue(booked.email);
    // The language switch keeps the creator and the link.
    await page.locator("header a[lang=ar]").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("#field-email")).toHaveValue(booked.email);
    await expect(page).toHaveURL(new RegExp(`/ar/termin\\?widerruf=${creator.username}#`));
    await page.goto(`/de/termin?widerruf=${creator.username}&tot#${booked.token.slice(0, -3)}abc`);
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "revoke");
    await expect(page.locator("[data-manage-notice], [role=alert]:not(#__next-route-announcer__)")).toHaveCount(0);
    await expect(page.locator("#field-email")).toHaveValue("");
    await expect(screen(page)).toContainText("Studio Seebach");
  });

  test("an entry of the error summary leads to its field, everything typed stays, and the address keeps the personal link @real", async ({ page, request, baseURL }) => {
    const creator = await studio();
    await page.goto(`/de/termin?widerruf=${creator.username}`);
    await hydrated(page, "#manage");
    await page.locator("#field-name").fill("Vera Besucherin");
    await page.locator("#field-email").fill("vera@");
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await page.locator("#manage-errors a").last().click();
    await expect(page.locator("#field-email")).toBeFocused();
    await page.waitForTimeout(1_000);
    await inSight(page, "#field-email");
    await expect(page.locator("#field-name")).toHaveValue("Vera Besucherin");
    await expect(page.locator("#field-email")).toHaveValue("vera@");
    await expect(page.locator("#manage-errors a")).toHaveCount(2);
    // On the smallest phone, up the form and with letters twice their size, the field and its label are in sight, too.
    await page.setViewportSize({ width: 320, height: 568 });
    await page.locator("#field-name").fill("");
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(page.locator("#manage-errors a")).toHaveCount(3);
    for (const large of [false, true]) {
      if (large) await largeText(page);
      for (const [index, field] of ["#field-name", "#field-contract", "#field-email"].entries()) {
        await page.locator("#manage-errors a").nth(index).click();
        await expect(page.locator(field)).toBeFocused();
        await inSight(page, field);
      }
    }
    // From a personal link: what was typed stays, and so does the link, in the address and in the language switch.
    const booked = await book(request, baseURL, creator);
    await page.goto(`/de/termin?widerruf=${creator.username}&link#${booked.token}`);
    await expect(page.locator("#field-email")).toHaveValue(booked.email);
    await page.locator("#field-contract").fill("");
    await page.locator("#field-name").fill("Vera B.");
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await page.locator("#manage-errors a").click();
    await expect(page.locator("#field-contract")).toBeFocused();
    await page.waitForTimeout(1_000);
    await expect(page.locator("#field-name")).toHaveValue("Vera B.");
    expect(new URL(page.url()).hash).toBe(`#${booked.token}`);
    expect(await page.locator("header a[lang=en]").getAttribute("href")).toContain(`#${booked.token}`);
    // Back again over the entries of the history: still the same form.
    await page.goBack();
    await page.waitForTimeout(1_000);
    await expect(page.locator("#field-name")).toHaveValue("Vera B.");
    await page.locator("#field-contract").fill("Der Termin über den Link");
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(screen(page)).toContainText(de.booking.revoke.cancelled);
    expect((await withdrawalsOf(creator))[0]).toMatch(/^t~cancelled~Vera B\./);
  });

  test("the skip link leaves an open booking open @real", async ({ page, request, baseURL }) => {
    const booked = await book(request, baseURL, await studio());
    await page.goto(`/de/termin#${booked.token}`);
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
    await page.locator('header a[href="#main"]').focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1_000);
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
    expect(new URL(page.url()).hash).toBe(`#${booked.token}`);
    // From there the keyboard goes on inside the page's main part.
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.closest("main")?.id)).toBe("main");
  });

  test("without a connection the form comes back with every field, says that nobody knows, and goes out later @real", async ({ page }) => {
    const creator = await studio();
    await page.goto(`/de/termin?widerruf=${creator.username}`);
    await hydrated(page, "#manage");
    await page.locator("#field-name").fill("Vera Besucherin");
    await page.locator("#field-contract").fill("Beratung am Montag");
    const email = visitor();
    await page.locator("#field-email").fill(email);
    await offline(page);
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    const notice = page.locator("[data-manage-notice=unsure]");
    await expect(notice).toContainText("Wir wissen nicht, ob dein Widerruf angekommen ist.");
    await expect(page.locator("[data-manage-again]")).toHaveCount(0);
    // Whom to write to, as the legal notice has it.
    await expect(notice).toContainText("Mara Seebach");
    await expect(notice).toContainText("@example.com");
    await expect(page.locator("#field-name")).toHaveValue("Vera Besucherin");
    await expect(page.locator("#field-contract")).toHaveValue("Beratung am Montag");
    await expect(page.locator("#field-email")).toHaveValue(email);
    await expect(page.locator("#manage-title")).toBeFocused();
    expect(await axe(page)).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await largeText(page);
    expect(await noSideways(page)).toBeLessThanOrEqual(0);
    expect(await withdrawalsOf(creator)).toEqual([]);
    await page.unroute(isTermin);
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(page.locator("#manage-title")).toHaveText(de.booking.revoke.doneTitle);
    expect(await withdrawalsOf(creator)).toHaveLength(1);
  });

  test("an answer that got lost does not make the declaration a second one @real", async ({ page }) => {
    const creator = await studio();
    await page.goto(`/de/termin?widerruf=${creator.username}`);
    await hydrated(page, "#manage");
    await page.locator("#field-name").fill("Vera Besucherin");
    await page.locator("#field-contract").fill("Beratung am Montag");
    await page.locator("#field-email").fill(visitor());
    // The server has it; the browser never hears of it.
    await page.route(isTermin, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fetch();
      await route.abort("connectionreset");
    });
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(page.locator("[data-manage-notice=unsure]")).toContainText("Sende ihn noch einmal, das schadet nicht");
    expect(await withdrawalsOf(creator)).toHaveLength(1);
    await page.unroute(isTermin);
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(page.locator("#manage-title")).toHaveText(de.booking.revoke.doneTitle);
    expect(await withdrawalsOf(creator)).toHaveLength(1);
  });

  test("a personal link that got no answer can be tried again, from both addresses @real", async ({ page, request, baseURL }) => {
    const creator = await studio();
    const booked = await book(request, baseURL, creator);
    await offline(page);
    await page.goto(`/de/termin?widerruf=${creator.username}#${booked.token}`);
    await expect(page.locator("[data-manage-notice=failed]")).toContainText(de.booking.manage.failed);
    await expect(screen(page)).not.toContainText("nicht angekommen");
    await expect(page.locator("#field-email")).toHaveValue("");
    expect(await axe(page)).toEqual([]);
    // Still none: it says so again, and the button is still there.
    await page.locator("[data-manage-again]").click();
    await expect(page.locator("[data-manage-again]")).toBeVisible();
    await page.unroute(isTermin);
    await page.locator("[data-manage-again]").click();
    await expect(page.locator("#field-email")).toHaveValue(booked.email);
    await expect(page.locator("[data-manage-notice]")).toHaveCount(0);
    // What is filled in by hand meanwhile goes out with the link, too: the match stays sure.
    await offline(page);
    await page.goto(`/de/termin?widerruf=${creator.username}&noch#${booked.token}`);
    await expect(page.locator("[data-manage-again]")).toBeVisible();
    await page.locator("#field-name").fill("Vera Besucherin");
    await page.locator("#field-contract").fill("Beratung am Montag");
    await page.locator("#field-email").fill(booked.email);
    await page.unroute(isTermin);
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(screen(page)).toContainText(de.booking.revoke.cancelled);
    expect((await withdrawalsOf(creator))[0]).toMatch(/^t~cancelled~/);
    // "Dein Termin" by the same link.
    await offline(page);
    await page.goto(`/de/termin?wieder#${booked.token}`);
    await expect(page.locator("[data-manage-again]")).toHaveText(de.booking.manage.again);
    await page.unroute(isTermin);
    await page.locator("[data-manage-again]").click();
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
  });

  test("without a connection 'Dein Termin' says that nobody knows; a reason and a chosen time stay @real", async ({ page, request, baseURL }) => {
    const booked = await book(request, baseURL, await studio());
    const open = async (op: string) => {
      await page.goto(`/de/termin?${op}#${booked.token}`);
      await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
      await page.locator(`[data-manage-screen] button[value=${op}]`).first().click();
      await expect(screen(page)).toHaveAttribute("data-manage-screen", op);
    };
    const unsure = page.locator("[data-manage-notice=unsure]");
    await open("cancel");
    await page.locator("textarea[name=reason]").fill("Ich bin krank.");
    await offline(page);
    await page.locator("button[value=cancelYes]").click();
    await expect(unsure).toContainText(de.booking.manage.unsure);
    await expect(page.locator("#manage-title")).toBeFocused();
    await expect(page.locator("textarea[name=reason]")).toHaveValue("Ich bin krank.");
    expect(await axe(page)).toEqual([]);
    // Back changes nothing, so it only did not work.
    await page.locator("button[value=view]").click();
    await expect(page.locator("[data-manage-notice=failed]")).toContainText(de.booking.manage.failed);
    await page.unroute(isTermin);

    await open("move");
    const time = page.locator("[data-manage-screen] input[name=startsAt]").last();
    const chosen = (await time.getAttribute("value")) ?? "-";
    await time.check({ force: true });
    await offline(page);
    await page.locator("button[value=moveTo]").click();
    await expect(unsure).toContainText(de.booking.manage.unsure);
    await expect(page.locator(`input[name=startsAt][value="${chosen}"]`)).toBeChecked();
    await page.unroute(isTermin);

    await open("cancel");
    await page.locator("textarea[name=reason]").fill("Ich bin krank.");
    await page.locator("button[value=cancelYes]").click();
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
    expect((await bookingByReference(booked.reference)).status).toBe("cancelled_visitor");
    await open("forget");
    await offline(page);
    await page.locator("button[value=forgetYes]").click();
    await expect(unsure).toContainText(de.booking.manage.unsure);
    expect(await axe(page)).toEqual([]);
  });

  test("'Dein Termin' and the cancel screen do not scroll sideways with letters at 200 %, in de, en and ar @real", async ({ page, request, baseURL }) => {
    const booked = await book(request, baseURL, await studio());
    for (const lang of LANGS) {
      const manage = MESSAGES[lang].booking.manage;
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(`/${lang}/termin?breite=${String(width)}#${booked.token}`);
        await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
        await largeText(page);
        expect(await noSideways(page), `${lang} booking at ${String(width)}`).toBeLessThanOrEqual(0);
        await page.locator("[data-manage-screen] button[value=cancel]").click();
        await expect(screen(page)).toContainText(manage.cancelTitle);
        expect(await noSideways(page), `${lang} cancel at ${String(width)}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test("without JavaScript: what is missing is named, everything typed stays, and a reload is the same declaration @real", async ({ browser }) => {
    const creator = await studio();
    const context = await browser.newContext({ javaScriptEnabled: false, locale: "de-DE", timezoneId: "Europe/Berlin", viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`/de/termin?widerruf=${creator.username}`);
    await page.locator("#field-name").fill("Vera Besucherin");
    await page.locator("#field-email").fill("vera@");
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    await expect(page.locator("#manage-errors a")).toHaveText([de.booking.revoke.errorContract, de.booking.revoke.errorEmail]);
    await expect(page.locator("#field-name")).toHaveValue("Vera Besucherin");
    await expect(page.locator("#field-email")).toHaveValue("vera@");
    expect(await axeWithoutScripts(page, browser)).toEqual([]);
    await page.locator("#field-contract").fill("Beratung am Montag");
    const email = visitor();
    await page.locator("#field-email").fill(email);
    const answered = page.waitForResponse((response) => response.request().method() === "POST");
    await page.getByRole("button", { name: de.booking.revoke.submit }).click();
    expect((await answered).headers()["cache-control"]).toContain("no-store");
    await expect(page.locator("#manage-title")).toHaveText(de.booking.revoke.doneTitle);
    const said = await page.locator("[data-revoke-received]").innerText();
    await page.reload();
    await expect(page.locator("[data-revoke-received]")).toHaveText(said);
    expect(await withdrawalsOf(creator)).toHaveLength(1);
    expect(page.url()).not.toContain("vera");
    expect(await axeWithoutScripts(page, browser)).toEqual([]);
    await context.close();
  });

  test("in de, en and ar at every width, with letters at 200 %, in light and dark: the form, what is missing, and the receipt; axe 0 @real", async ({ browser }) => {
    test.setTimeout(240_000);
    const creator = await studio();
    for (const lang of LANGS) {
      const words = MESSAGES[lang].booking.revoke;
      const context = await browser.newContext({ colorScheme: lang === "en" ? "dark" : "light", viewport: { width: 390, height: 844 }, locale: lang, timezoneId: "Europe/Berlin" });
      const page = await context.newPage();
      const checked = async (what: string) => {
        for (const [width, height] of [[320, 568], [390, 844], [1440, 900]] as const) {
          await page.setViewportSize({ width, height });
          expect(await noSideways(page), `${lang} ${what} at ${String(width)}`).toBeLessThanOrEqual(0);
          expect(await axe(page), `${lang} ${what} at ${String(width)}`).toEqual([]);
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
        expect(await noSideways(page), `${lang} ${what}: text at 200 %`).toBeLessThanOrEqual(0);
        await page.evaluate(() => (document.documentElement.style.fontSize = ""));
      };
      // An unknown name asks for all four.
      await page.goto(`/${lang}/termin?widerruf=niemand-mit-diesem-namen`);
      await hydrated(page, "#manage");
      await expect(page).toHaveTitle(new RegExp(words.metaTitle.slice(0, 12)));
      await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      await expect(page.locator("#field-creator")).toHaveValue("niemand-mit-diesem-namen");
      // Who takes the data and how long they stay is said where they are typed (Art. 13 GDPR).
      const privacy = page.locator("[data-revoke-privacy]");
      await expect(privacy).toContainText("13");
      await expect(privacy.locator("a")).toHaveAttribute("href", `/${lang}/datenschutz#terminbuchung`);
      await checked("form");
      await page.locator("#field-creator").fill("");
      await page.getByRole("button", { name: words.submit }).click();
      await expect(page.locator("#manage-errors")).toBeFocused();
      await expect(page.locator("#manage-errors a")).toHaveText([words.errorName, words.errorContract, words.errorCreator, words.errorEmail]);
      await checked("errors");
      await page.locator("#field-name").fill("Vera Besucherin-von-und-zu-Hohenlangenstein");
      await page.locator("#field-contract").fill("Beratung am Montag");
      await page.locator("#field-creator").fill(`https://linkyo.app/${creator.username}`);
      await page.locator("#field-email").fill(`terminvereinbarung-${randomUUID()}@physiotherapie-am-stadtpark.example.org`);
      await page.getByRole("button", { name: words.submit }).click();
      await expect(page.locator("#manage-title")).toHaveText(words.doneTitle);
      await checked("receipt");
      // Latin digits and the Gregorian calendar in every language.
      expect(await screen(page).innerText()).not.toMatch(/[\u0660-\u0669]/);
      await context.close();
    }
    expect(await withdrawalsOf(creator)).toHaveLength(3);
  });

  test("by the keyboard alone, from the booking page's foot to the receipt @real", async ({ page }) => {
    const creator = await studio();
    await page.goto(`/${creator.username}/termin`);
    await tabTo(page, "[data-booking-revoke]", 200);
    await page.keyboard.press("Enter");
    await expect(page.locator("#manage-title")).toHaveText(LINK.de);
    await hydrated(page, "#manage");
    await tabTo(page, "#field-name");
    await page.keyboard.type("Vera Besucherin");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Beratung am Montag");
    await page.keyboard.press("Tab");
    await page.keyboard.type("vera@example.org");
    // The way to the privacy policy, then the button.
    await page.keyboard.press("Tab");
    await expect(page.locator("[data-revoke-privacy] a")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: de.booking.revoke.submit })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#manage-title")).toHaveText(de.booking.revoke.doneTitle);
    await expect(page.locator("#manage-title")).toBeFocused();
  });

  test("stands on the booking page while nothing can be booked, and in the creator's footer while a time to withdraw runs @real", async ({ page, request, baseURL }) => {
    const creator = await studio();
    await book(request, baseURL, creator);
    await sql(`update public.booking_settings set enabled = false where profile_id = ${literal(creator.id)};`);
    await page.goto(`/${creator.username}/termin`);
    await expect(page.locator("[data-booking-revoke]")).toHaveText(LINK.de);
    // The page's copy is refreshed by the seed's own change of the settings, or drawn anew after its short life.
    await expect(async () => {
      await page.goto(`/${creator.username}`);
      await expect(page.locator("footer a[data-revoke-link]").first()).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await sql(`update public.sites set theme = theme where profile_id = ${literal(creator.id)}; delete from public.booking_agreements where profile_id = ${literal(creator.id)};`);
    await page.goto(`/${creator.username}/termin`);
    await expect(page.locator("[data-booking-revoke]")).toHaveText(LINK.de);
  });

  test("stays on a page that its owner paused, which shows a name and one sentence @real", async ({ page, request, baseURL }) => {
    const creator = await studio();
    await book(request, baseURL, creator);
    // Before the first visit, so no earlier copy of the page is served.
    await sql(`update public.sites set page = jsonb_set(page, '{profile,visibility}', '{"paused": true}') where profile_id = ${literal(creator.id)};`);
    await page.goto(`/${creator.username}`);
    const link = page.locator("[data-page-paused] a[data-revoke-link]");
    await expect(link).toHaveText(LINK.de);
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(await axe(page)).toEqual([]);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/de/termin\\?widerruf=${creator.username}$`));
    await expect(page.getByRole("heading", { level: 1, name: LINK.de })).toBeVisible();
  });
});
