import type { Page } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };
import { chiliDe } from "../src/features/previews/chili";

import { bookingsOn, removeBookingAccount } from "./bookings";
import { visibleButton } from "./bookings-dashboard";
import { BOOKINGS_ON, chip, escape, finishButton, kindNameLook, legal, next, setupSheet, setupStep, TAP_BUDGET, Taps, type Kind } from "./bookings-setup";
import { literal, session } from "./db";
import { createRealAccount, expect, realEnabled, signIn, test, uniqueName, type RealAccount } from "./real";

/**
 * Buchungen einrichten with real accounts (ADR 0110 §14; plan B6 items 3 and 7, Acceptance): the welcome flow's
 * booking answer, the setup sheet against the owner's functions, publishing the page, and the creator page up to its
 * first bookable time, the taps counted as in e2e/bookings-setup-app.spec.ts (the same set-ups with the demo's client).
 * And a page that is not public yet: an address that is not confirmed finishes with "not_public" and its action.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, BOOKINGS_ON);

test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

const accounts: RealAccount[] = [];

test.afterEach(async () => {
  for (const account of accounts.splice(0)) await removeBookingAccount({ ...account, option: "" });
});

/** A new account, not through the welcome flow yet, its legal notice filled in (name, address, e-mail). */
async function newAccount(page: Page, prefix: string, address: string, extra: { page?: Parameters<typeof createRealAccount>[0]["page"] } = {}): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  const pageDoc = extra.page ? { ...extra.page, profile: { ...extra.page.profile, username } } : undefined;
  const account = await createRealAccount({ email, username, locale: "de", onboarded: false, page: pageDoc, legal: { name: "Test", address, email, phone: "" } });
  accounts.push(account);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page, email, "/de/app/welcome");
  await page.waitForURL("**/de/app/welcome");
  // With the AI on, the welcome flow first asks how to start: step by step (before the booking answer, not counted).
  const start = page.getByRole("heading", { name: de.app.welcome.start.title });
  await expect(start.or(page.locator("#welcome-step"))).toBeVisible();
  if (await start.isVisible()) {
    await page.getByRole("radio", { name: new RegExp(`^${escape(de.app.welcome.start.manual.title)}`) }).check({ force: true });
    await page.getByRole("button", { name: de.app.welcome.start.continue, exact: true }).click();
  }
  return account;
}

/** From the welcome flow's booking answer to the setup sheet's first step. */
async function answer(page: Page, taps: Taps, kind: Kind, name: string): Promise<void> {
  await kindNameLook(page, kind, name);
  if (kind !== "shop") {
    await taps.check(page.locator("[data-welcome-bookings]").getByRole("radio", { name: new RegExp(escape(de.app.bookings.welcome.linkyo)) }));
  }
  await taps.tap(finishButton(page));
  await taps.tap(page.locator("footer [data-welcome-setup]"));
  await page.waitForURL(/\/de\/app(\?.*)?$/);
  await expect(setupStep(page, "service")).toBeVisible();
}

/**
 * "Jetzt veröffentlichen" (manual publishing is on for a new account) and its sheet's confirmation, then the creator
 * page (opened from its address: one tap, as from a link) and the booking block's first row, up to the first time
 * visitors can book.
 */
async function toFirstTime(page: Page, taps: Taps, username: string): Promise<void> {
  const publish = setupSheet(page).locator("[data-setup-publish]");
  if (await publish.count()) {
    await taps.tap(publish.getByRole("button", { name: de.app.bookings.setup.ready.publish }));
    const sheet = page.getByRole("dialog").filter({ has: page.locator("[data-publish-sheet]") });
    await taps.tap(visibleButton(sheet, de.app.publishing.sheet.confirm));
    await expect(sheet).toBeHidden();
  }
  await page.goto(`/${username}`);
  taps.counted();
  await taps.tap(page.locator("[data-booking] a").first());
  await expect(page.locator("[data-booking-times] label").first()).toBeVisible();
}

const counted: Record<string, number> = {};

test.describe("three set-ups from the welcome flow to the first bookable time (DG7) @real", () => {
  test.afterAll(() => {
    const most = Math.max(...Object.values(counted));
    process.stdout.write(`[taps @real] ${JSON.stringify(counted)}; maximum ${String(most)} of ${String(TAP_BUDGET)}\n`);
  });

  test("a coach with video", async ({ page }) => {
    const account = await newAccount(page, "bsc", "Lindenstraße 4, 10969 Berlin");
    const taps = new Taps();
    await answer(page, taps, "coach", "Ada Stern");
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Erstgespräch");
    await taps.tap(chip(page, de.booking.block.places.video));
    await taps.tap(next(page));
    await setupSheet(page).getByLabel(de.app.bookings.services.places.link).fill("https://meet.example.com/ada-stern");
    await taps.tap(next(page));
    await expect(setupStep(page, "hours")).toBeVisible();
    await taps.tap(next(page));
    await legal(page, taps, {});
    await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
    await expect(page.locator('[data-setup-done="ready"]')).toBeVisible();
    await toFirstTime(page, taps, account.username);
    counted.coach = taps.count;
    expect(taps.count).toBeLessThanOrEqual(TAP_BUDGET);
  });

  test("a marketing agency with video, the link sent by hand", async ({ page }) => {
    const account = await newAccount(page, "bsl", "Hohe Straße 1, 50667 Köln");
    const taps = new Taps();
    await answer(page, taps, "marketing", "Agentur Roth");
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Erstberatung");
    await taps.tap(chip(page, de.booking.block.places.video));
    await taps.tap(next(page));
    await taps.tap(setupSheet(page).getByRole("switch", { name: de.app.bookings.services.places.linkSelf }));
    await taps.tap(next(page));
    await taps.tap(next(page));
    await legal(page, taps, {});
    await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
    await expect(page.locator('[data-setup-done="ready"]')).toBeVisible();
    await toFirstTime(page, taps, account.username);
    counted.marketing = taps.count;
    expect(taps.count).toBeLessThanOrEqual(TAP_BUDGET);
  });

  test("Chili with studio plus home visit, taken from the page's price rows", async ({ page }) => {
    const account = await newAccount(page, "bsh", "Kastanienallee 12, 10435 Berlin", { page: chiliDe });
    const taps = new Taps();
    await kindNameLook(page, "shop", "Chili Massage");
    // The shop's optional switch, after its hours field.
    await taps.tap(page.getByRole("switch", { name: de.app.bookings.welcome.shop }));
    await taps.tap(finishButton(page));
    await taps.tap(page.locator("footer [data-welcome-setup]"));
    await page.waitForURL(/\/de\/app(\?.*)?$/);
    await expect(setupStep(page, "service")).toBeVisible();
    // "Aus deiner Seite übernehmen": the page's price rows become services; the rows without a place need one.
    await taps.tap(chip(page, de.app.bookings.setup.service.import));
    await expect(setupSheet(page).locator("[data-setup-import]").getByRole("switch")).toHaveCount(7);
    await taps.tap(chip(page, de.booking.block.places.studio));
    // Every row costs something, so people have to know how to pay (ADR 0143).
    await setupSheet(page).getByLabel(de.app.bookings.setup.service.payment).fill("Bar oder mit Karte im Studio.");
    await taps.tap(next(page));
    // The studio's address comes from the legal notice; the home visit asks for its area.
    await expect(setupStep(page, "place").locator('[data-setup-place-kind="studio"]').getByRole("textbox")).toHaveValue("Kastanienallee 12, 10435 Berlin");
    await setupStep(page, "place").locator('[data-setup-place-kind="visit"]').getByLabel(de.app.bookings.services.places.area).fill("bis 10 km um den Prenzlauer Berg");
    await taps.tap(next(page));
    await taps.tap(next(page));
    await legal(page, taps, { phone: "+49 30 1234567" });
    await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
    await expect(page.locator('[data-setup-done="ready"]')).toBeVisible();
    // What paid appointments need is kept, and each service can be withdrawn from until the creator says otherwise.
    const kept = await session(`
select 'payment', payment_note from public.booking_settings where profile_id = ${literal(account.id)};
select 'phone', legal ->> 'phone' from public.sites where profile_id = ${literal(account.id)};
select 'withdrawal', string_agg(distinct withdrawal, ',') from public.booking_services where profile_id = ${literal(account.id)};`);
    expect(kept.rows).toEqual(["payment|Bar oder mit Karte im Studio.", "phone|+49 30 1234567", "withdrawal|standard"]);
    await toFirstTime(page, taps, account.username);
    counted.chili = taps.count;
    expect(taps.count).toBeLessThanOrEqual(TAP_BUDGET);
  });
});

test("the address typed in the sheet is saved before the contract is accepted, which keeps the name and the address @real", async ({ page }) => {
  const account = await newAccount(page, "bsa", "");
  // A slow connection: the page's saves take 2 seconds, everything else is quick.
  await page.route("**/rest/v1/sites?*", async (route) => {
    if (route.request().method() === "PATCH") await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.continue();
  });
  const taps = new Taps();
  await answer(page, taps, "coach", "Ada Stern");
  await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Erstgespräch");
  await taps.tap(chip(page, de.booking.block.places.phone));
  await taps.tap(next(page));
  await taps.tap(next(page));
  await expect(setupStep(page, "hours")).toBeVisible();
  await taps.tap(next(page));
  await legal(page, taps, { address: "Lindenstraße 4, 10969 Berlin" });
  await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
  await expect(page.locator('[data-setup-done="ready"]')).toBeVisible({ timeout: 20_000 });
  const kept = await session(`select concat_ws('/', 'kept', coalesce(name, '-'), coalesce(address, '-')) from public.booking_dpa_acceptances where profile_id = ${literal(account.id)};`);
  expect(kept.rows).toEqual(["kept/Test/Lindenstraße 4, 10969 Berlin"]);
});

test("a newer version of the contract that came meanwhile: the sheet says so, reads the state again, and the next try adds the service once @real", async ({ page }) => {
  const account = await newAccount(page, "bsv", "Lindenstraße 4, 10969 Berlin");
  // The database's own answer to a version that is no longer the newest (the versions belong to every account of this machine).
  await page.route("**/rest/v1/rpc/booking_dpa_accept", (route) => route.fulfill({ status: 400, json: { code: "P0001", message: "linkyo:invalid", details: "version", hint: null } }), { times: 1 });
  const taps = new Taps();
  await answer(page, taps, "coach", "Ada Stern");
  await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Erstgespräch");
  await taps.tap(chip(page, de.booking.block.places.phone));
  await taps.tap(next(page));
  await taps.tap(next(page));
  await expect(setupStep(page, "hours")).toBeVisible();
  await taps.tap(next(page));
  await legal(page, taps, {});
  await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
  await expect(setupSheet(page).getByText(de.app.bookings.errors.conflict)).toBeVisible();
  await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
  await expect(page.locator('[data-setup-done="ready"]')).toBeVisible();
  const kept = await session(`select 'services', count(*) from public.booking_services where profile_id = ${literal(account.id)} and active;`);
  expect(kept.rows).toEqual(["services|1"]);
});

test("an address not confirmed yet: the setup finishes with \"not_public\" and its action @real", async ({ page }) => {
  const account = await newAccount(page, "bsn", "Lindenstraße 4, 10969 Berlin");
  // Signed in, then the address unconfirmed again (as a sign-up whose mail was not opened yet).
  const unconfirmed = await session(`update auth.users set email_confirmed_at = null where id = ${literal(account.id)};`);
  expect(unconfirmed.code, unconfirmed.messages).toBe(0);
  const taps = new Taps();
  await answer(page, taps, "coach", "Ada Stern");
  await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Erstgespräch");
  await taps.tap(chip(page, de.booking.block.places.phone));
  await taps.tap(next(page));
  await taps.tap(next(page));
  await expect(setupStep(page, "hours")).toBeVisible();
  await taps.tap(next(page));
  await legal(page, taps, {});
  await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
  const waiting = page.locator('[data-setup-done="waiting"]');
  await expect(waiting).toBeVisible();
  const reason = waiting.locator('[data-gate-reason="not_public"]');
  await expect(reason).toContainText(de.app.bookings.gate.reasons.not_public);
  // Its action: under manual publishing, publishing the page (the block was just added).
  await expect(waiting.locator("[data-setup-publish]").getByRole("button", { name: de.app.bookings.setup.ready.publish })).toBeVisible();
});
