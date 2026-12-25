import { expect, test, type Page } from "@playwright/test";

import { AVV_NEWEST } from "../src/features/legal/avv-versions";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };
import { chiliDe } from "../src/features/previews/chili";

import { enterDemoCode } from "./auth";
import { bookingsOn } from "./bookings";
import { visibleButton } from "./bookings-dashboard";
import { BOOKINGS_ON, chip, escape, expectAccessible, finishButton, kindNameLook, legal, next, opensBothTexts, setupSheet, setupStep, TAP_BUDGET, Taps, type Kind } from "./bookings-setup";
import { realEnabled } from "./real";

/**
 * Buchungen einrichten (ADR 0110 §14; plan B6 items 3 to 7) with the demo's client: the welcome flow's booking
 * question, the setup sheet and its three finishes, Home's task and card, the booking block in the editor and its
 * preview, the words that find it (DW5), and nothing of it with bookings off (SA-7). The same set-ups with real
 * accounts, up to a bookable time on the creator page, are in e2e/bookings-setup-real-app.spec.ts.
 *
 * Taps are counted as ADR 0110 §8 counts them: every tap but text entry (focusing a field and typing), from the welcome
 * flow's booking answer to the page that shows "Termin buchen". A demo account has no public page, so the demo's set-ups
 * end on "Meine Seite" (one tap, as opening the page is in the real run), where the preview draws the derived action.
 */

test.skip(realEnabled, "Demo accounts: the real build signs up through Supabase (e2e/bookings-setup-real-app.spec.ts).");

const DEMO_KEY = "linkyo.demo.v1";

test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

/** A demo sign-up that ends on the welcome flow's first step. */
async function signUp(page: Page, locale: "de" | "en" | "ar" = "de"): Promise<string> {
  const name = `bs-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  return name;
}

/** Writes into the signed-in demo account's site (its page, legal notice or kind), then reloads. */
async function patchSite(page: Page, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate(
    ([key, changes]) => {
      const db = JSON.parse(localStorage.getItem(key) ?? "{}") as { session?: { accountId?: string }; sites: Record<string, Record<string, unknown>> };
      const id = db.session?.accountId ?? "";
      db.sites[id] = { ...db.sites[id], ...changes };
      localStorage.setItem(key, JSON.stringify(db));
    },
    [DEMO_KEY, patch] as const,
  );
  await page.reload();
}

/**
 * Settings › Sichtbarkeit's "Seite pausieren", switched as the owner switches it and saved before the next address
 * opens. Written into the demo's storage behind the dashboard's back instead, the pause would be undone by the page's
 * next save (the setup's booking block), as the dashboard writes the page it holds.
 */
async function setPaused(page: Page, paused: boolean): Promise<void> {
  await page.goto("/de/app/settings/visibility");
  const pause = page.getByRole("switch", { name: de.app.visibility.pause });
  await expect(pause).toBeVisible();
  if ((await pause.isChecked()) !== paused) await pause.click();
  await expect(pause).toBeChecked({ checked: paused });
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const db = JSON.parse(localStorage.getItem(key) ?? "{}") as { session?: { accountId?: string }; sites?: Record<string, { page: { profile: { visibility?: { paused?: boolean } } } }> };
        return db.sites?.[db.session?.accountId ?? ""]?.page.profile.visibility?.paused === true;
      }, DEMO_KEY),
    )
    .toBe(paused);
}

/** "Meine Seite": the page as visitors see it, with the booking block drawn in (ADR 0110 §7). */
async function ownPage(page: Page, taps: Taps): Promise<void> {
  await taps.tap(setupSheet(page).getByRole("button", { name: de.app.bookings.setup.close, exact: true }).locator("visible=true").first());
  await expect(setupSheet(page)).toBeHidden();
  await taps.tap(page.getByRole("link", { name: de.app.viewPage, exact: true }).locator("visible=true").first());
  await page.waitForURL("**/de/app/preview");
  // The block's rows lead to the first bookable times ("Termin wählen"); a page without an action of its own also
  // gets "Termin buchen".
  await expect(page.getByRole("link", { name: new RegExp(escape(de.booking.block.choose)) }).first()).toBeVisible();
}

/** The maximum of the three scripted set-ups (DG7: the maximum is reported, never a median). */
const counted: Record<string, number> = {};

test.describe("three set-ups from the welcome flow (DG7)", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);

  test("a coach with video", async ({ page }) => {
    await signUp(page);
    await kindNameLook(page, "coach", "Ada Stern");
    const taps = new Taps();
    // The question, with the tool as before chosen (the link field stays until Linkyo is chosen).
    const question = page.locator("[data-welcome-bookings]");
    await expect(question).toBeVisible();
    await expect(page.getByLabel(de.app.welcome.fields.booking.label, { exact: true })).toBeVisible();
    await taps.check(question.getByRole("radio", { name: new RegExp(escape(de.app.bookings.welcome.linkyo)) }));
    await expect(page.getByLabel(de.app.welcome.fields.booking.label, { exact: true })).toHaveCount(0);
    await taps.tap(finishButton(page));
    await taps.tap(page.locator("footer [data-welcome-setup]"));
    await page.waitForURL(/\/de\/app$/);
    await expect(setupStep(page, "service")).toBeVisible();
    // A demo that chose Linkyo starts from nothing: no sample.
    await expect(setupSheet(page).locator("[data-setup-import]")).toHaveCount(0);
    // On a phone every segment of the sheet's choices (Dauer, Preis) takes a finger's 44 × 44 px (review of B6).
    if (test.info().project.name === "mobile") {
      // A Segmented is Radix's single toggle group: a radiogroup of radios.
      const segments = setupSheet(page).locator("[data-setup-service] [role=radiogroup][aria-label] [role=radio]");
      expect(await segments.count()).toBeGreaterThan(4);
      for (const segment of await segments.all()) {
        const size = await segment.boundingBox();
        expect(Math.min(size?.width ?? 0, size?.height ?? 0), await segment.innerText()).toBeGreaterThanOrEqual(44);
      }
    }
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Erstgespräch");
    await taps.tap(chip(page, de.booking.block.places.video));
    await taps.tap(next(page));
    // The place's details: the video link (never public) or "Link schicke ich selbst".
    await expect(setupStep(page, "place").locator('[data-setup-place-kind="video"]')).toBeVisible();
    await setupSheet(page).getByLabel(de.app.bookings.services.places.link).fill("https://meet.example.com/ada-stern");
    await taps.tap(next(page));
    await expect(setupStep(page, "hours")).toBeVisible();
    await taps.tap(next(page));
    await legal(page, taps, { address: "Lindenstraße 4, 10969 Berlin" });
    await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
    await expect(page.locator('[data-setup-done="ready"]')).toBeVisible();
    // The one-time notice of ADR 0110 §7 and, under manual publishing with the new block, "Jetzt veröffentlichen".
    await expect(setupSheet(page).getByText(de.app.bookings.notice.text)).toBeVisible();
    await expect(setupSheet(page).locator("[data-setup-publish]")).toBeVisible();
    await expectAccessible(page);
    await ownPage(page, taps);
    await expect(page.getByRole("link", { name: de.booking.action.title }).first()).toBeVisible();
    counted.coach = taps.count;
    test.info().annotations.push({ type: "taps", description: `coach with video: ${String(taps.count)}` });
    expect(taps.count).toBeLessThanOrEqual(TAP_BUDGET);
  });

  test("a marketing agency with video, the link sent by hand", async ({ page }) => {
    await signUp(page);
    await kindNameLook(page, "marketing", "Agentur Roth");
    const taps = new Taps();
    await taps.check(page.locator("[data-welcome-bookings]").getByRole("radio", { name: new RegExp(escape(de.app.bookings.welcome.linkyo)) }));
    await taps.tap(finishButton(page));
    await taps.tap(page.locator("footer [data-welcome-setup]"));
    await page.waitForURL(/\/de\/app$/);
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Erstberatung");
    await taps.tap(chip(page, de.booking.block.places.video));
    await taps.tap(next(page));
    await taps.tap(setupSheet(page).getByRole("switch", { name: de.app.bookings.services.places.linkSelf }));
    await expect(setupSheet(page).getByLabel(de.app.bookings.services.places.link)).toHaveCount(0);
    await taps.tap(next(page));
    await taps.tap(next(page));
    await legal(page, taps, { address: "Hohe Straße 1, 50667 Köln" });
    await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
    await expect(page.locator('[data-setup-done="ready"]')).toBeVisible();
    await ownPage(page, taps);
    counted.marketing = taps.count;
    test.info().annotations.push({ type: "taps", description: `marketing agency with video: ${String(taps.count)}` });
    expect(taps.count).toBeLessThanOrEqual(TAP_BUDGET);
  });

  test("Chili with studio plus home visit, taken from the page's price rows", async ({ page }) => {
    await signUp(page);
    // Chili's page before the welcome flow: the price rows, the legal notice with the studio's address.
    await patchSite(page, {
      page: { ...chiliDe, profile: { ...chiliDe.profile, username: (await page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? "{}") as { accounts: { username: string }[] }).accounts.at(-1)?.username ?? "", DEMO_KEY)) } },
      legal: { name: "Chili Massage", address: "Kastanienallee 12, 10435 Berlin", email: "studio@example.com", phone: "" },
    });
    await kindNameLook(page, "shop", "Chili Massage");
    const taps = new Taps();
    // The shop keeps its free-text hours; the switch comes after them.
    const hours = page.getByLabel(de.app.welcome.fields.hours.label, { exact: true });
    await expect(hours).toBeVisible();
    const offer = page.getByRole("switch", { name: de.app.bookings.welcome.shop });
    expect((await offer.boundingBox())?.y ?? 0).toBeGreaterThan((await hours.boundingBox())?.y ?? 0);
    await taps.tap(offer);
    await taps.tap(finishButton(page));
    await taps.tap(page.locator("footer [data-welcome-setup]"));
    await page.waitForURL(/\/de\/app$/);
    await taps.tap(chip(page, de.app.bookings.setup.service.import));
    await expect(setupSheet(page).locator("[data-setup-import]").getByRole("switch")).toHaveCount(7);
    // The rows without a place ("im Studio" or "Hausbesuch" on the row) need one: the studio.
    await taps.tap(chip(page, de.booking.block.places.studio));
    // Every row costs something, so people have to know how to pay (ADR 0143).
    await setupSheet(page).getByLabel(de.app.bookings.setup.service.payment).fill("Bar oder mit Karte im Studio.");
    await taps.tap(next(page));
    const studio = setupStep(page, "place").locator('[data-setup-place-kind="studio"]');
    await expect(studio.getByRole("textbox")).toHaveValue("Kastanienallee 12, 10435 Berlin");
    await expect(studio.getByText(de.app.bookings.setup.place.studioPublic)).toBeVisible();
    const visit = setupStep(page, "place").locator('[data-setup-place-kind="visit"]');
    await visit.getByLabel(de.app.bookings.services.places.area).fill("bis 10 km um den Prenzlauer Berg");
    await expect(visit.getByRole("switch", { name: de.app.bookings.services.places.confirmFirst })).toBeChecked();
    await taps.tap(next(page));
    await taps.tap(next(page));
    // The legal notice is complete but for the telephone number that paid appointments need: that, the AVV and the health question.
    await expect(setupSheet(page).locator("[data-legal-fix]").getByRole("textbox")).toHaveCount(1);
    await legal(page, taps, { phone: "+49 30 1234567" });
    await taps.tap(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn));
    await expect(page.locator('[data-setup-done="ready"]')).toBeVisible();
    await ownPage(page, taps);
    counted.chili = taps.count;
    test.info().annotations.push({ type: "taps", description: `Chili with studio and home visit: ${String(taps.count)}` });
    expect(taps.count).toBeLessThanOrEqual(TAP_BUDGET);
  });

  test.afterAll(() => {
    const values = Object.values(counted);
    if (values.length > 0) process.stdout.write(`[taps] ${JSON.stringify(counted)}; maximum ${String(Math.max(...values))} of ${String(TAP_BUDGET)}\n`);
  });
});

test.describe("the setup sheet's steps and finishes", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);

  async function fromWelcome(page: Page, kind: Kind = "coach"): Promise<void> {
    await signUp(page);
    await kindNameLook(page, kind, "Ada Stern");
    await page.locator("[data-welcome-bookings]").getByRole("radio", { name: new RegExp(escape(de.app.bookings.welcome.linkyo)) }).check({ force: true });
    await finishButton(page).click();
    await page.locator("footer [data-welcome-setup]").click();
    await page.waitForURL(/\/de\/app$/);
    await expect(setupStep(page, "service")).toBeVisible();
  }

  test("the place-details sub-step asks each kind for what it needs, and checks it", async ({ page }) => {
    await fromWelcome(page);
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Beratung");
    for (const kind of ["studio", "video", "visit", "phone"] as const) await chip(page, de.booking.block.places[kind]).click();
    await next(page).click();
    const place = setupStep(page, "place");
    await expect(place.locator("[data-setup-place-kind]")).toHaveCount(4);
    // Studio: the address, public on the booking page (empty here: the demo's legal notice has none yet).
    await expect(place.locator('[data-setup-place-kind="studio"]').getByText(de.app.bookings.setup.place.studioPublic)).toBeVisible();
    // Video: the link or "Link schicke ich selbst"; home visit: area, travel times, approval first; phone: nothing.
    await expect(place.locator('[data-setup-place-kind="video"]').getByRole("switch", { name: de.app.bookings.services.places.linkSelf })).toBeVisible();
    await expect(place.locator('[data-setup-place-kind="visit"]').getByLabel(de.app.bookings.services.places.travelBefore)).toBeVisible();
    await expect(place.locator('[data-setup-place-kind="visit"]').getByLabel(de.app.bookings.services.places.travelAfter)).toBeVisible();
    await expect(place.locator('[data-setup-place-kind="visit"]').getByRole("switch", { name: de.app.bookings.services.places.confirmFirst })).toBeChecked();
    await expect(place.locator('[data-setup-place-kind="phone"]')).toContainText(de.app.bookings.setup.place.phone);
    await expectAccessible(page);
    // Nothing typed: the first problem is said and the step stays.
    await next(page).click();
    await expect(setupSheet(page).getByRole("alert")).toHaveText(de.app.bookings.services.places.errors.address);
    await expect(place).toBeVisible();
    await place.locator('[data-setup-place-kind="studio"]').getByRole("textbox").fill("Kastanienallee 12, 10435 Berlin");
    await place.locator('[data-setup-place-kind="video"]').getByLabel(de.app.bookings.services.places.link).fill("http://meet.example.com/x");
    await place.locator('[data-setup-place-kind="visit"]').getByLabel(de.app.bookings.services.places.area).fill("Berlin innerhalb des Rings");
    await next(page).click();
    await expect(setupSheet(page).getByRole("alert")).toHaveText(de.app.bookings.services.places.errors.video.https);
    await place.locator('[data-setup-place-kind="video"]').getByLabel(de.app.bookings.services.places.link).fill("https://meet.example.com/x");
    await next(page).click();
    // Zeiten: the zone from the browser, the Bundesland (German zone), the opening-hours question on "Nein".
    const hours = setupStep(page, "hours");
    await expect(hours).toBeVisible();
    await expect(hours.getByLabel(de.app.bookings.hours.holidays.region)).toBeVisible();
    await expect(hours.getByRole("radio", { name: de.app.bookings.hours.opening.no })).toHaveAttribute("aria-checked", "true");
    // Back keeps what was typed.
    await visibleButton(setupSheet(page), de.app.bookings.setup.back).click();
    await expect(place.locator('[data-setup-place-kind="visit"]').getByLabel(de.app.bookings.services.places.area)).toHaveValue("Berlin innerhalb des Rings");
  });

  test("the four steps' labels never run into a mark: below 640 px only the current one shows, from 640 all four, and nothing overflows", async ({ page }) => {
    await fromWelcome(page);
    const list = setupSheet(page).getByRole("list", { name: de.app.bookings.setup.title });
    const measure = () =>
      list.evaluate((element) => ({
        overflow: element.scrollWidth - element.clientWidth,
        // A label under `sr-only` is positioned out of the flow; the drawn ones must hold their text.
        drawn: [...element.querySelectorAll(":scope > li > span:nth-child(2)")]
          .filter((label) => getComputedStyle(label).position !== "absolute")
          .map((label) => ({ text: label.textContent, overflow: label.scrollWidth - label.clientWidth })),
      }));
    const check = async (current: string, label: string) => {
      for (const width of [320, 360, 390, 640, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(list.locator('[aria-current="step"]')).toContainText(current);
        const facts = await measure();
        expect(facts.overflow, `${label} at ${String(width)} px: the list stays in the sheet`).toBeLessThanOrEqual(0);
        expect(facts.drawn.map((drawn) => drawn.text.replace(/ \(.*\)$/, "")), `${label} at ${String(width)} px: the labels drawn`).toEqual(width < 640 ? [current] : Object.values(de.app.bookings.setup.steps));
        for (const drawn of facts.drawn) expect(drawn.overflow, `${label} at ${String(width)} px: "${drawn.text}" holds its text`).toBeLessThanOrEqual(0);
      }
    };
    await check(de.app.bookings.setup.steps.service, "Leistung");
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Beratung");
    await chip(page, de.booking.block.places.phone).click();
    await next(page).click();
    await expect(setupStep(page, "place")).toBeVisible();
    await next(page).click();
    await expect(setupStep(page, "hours")).toBeVisible();
    await check(de.app.bookings.setup.steps.hours, "Zeiten");
  });

  test("a creator outside Germany is asked for no Bundesland", async ({ page }) => {
    await fromWelcome(page);
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Beratung");
    await chip(page, de.booking.block.places.phone).click();
    await next(page).click();
    await next(page).click();
    const hours = setupStep(page, "hours");
    const region = hours.getByLabel(de.app.bookings.hours.holidays.region);
    await expect(region).toBeVisible();
    // "Ja" without a Bundesland says that the page is open on public holidays, until one is chosen.
    const opening = hours.locator("[data-opening-note]");
    await expect(opening).toHaveCount(0);
    await hours.getByRole("radio", { name: de.app.bookings.hours.opening.yes }).click();
    await expect(opening).toHaveText(de.app.bookings.hours.opening.noRegion);
    await region.selectOption("DE-BE");
    await expect(opening).toHaveCount(0);
    const zone = hours.getByRole("combobox", { name: de.app.bookings.hours.zone.title });
    await zone.fill("Wien");
    await page.getByRole("option", { name: /Wien/ }).first().click();
    await expect(hours.getByLabel(de.app.bookings.hours.holidays.region)).toHaveCount(0);
    await expect(hours.getByText(de.app.bookings.hours.holidays.elsewhereUnknown)).toBeVisible();
    await expect(opening).toHaveText(de.app.bookings.hours.opening.elsewhere);
  });

  test("a price says what it means, on the price itself, and only while there is one", async ({ page }) => {
    await fromWelcome(page);
    const words = de.app.bookings.services;
    const service = setupStep(page, "service");
    const hint = service.locator("[data-price-hint]");
    const price = (mode: "free" | "fixed") => service.getByRole("radio", { name: words.priceModes[mode], exact: true });
    await price("free").click();
    await expect(hint).toHaveCount(0);
    await price("fixed").click();
    await expect(hint).toHaveCount(1);
    await expect(hint.locator("p")).toHaveText([words.priceHint, words.withdrawal.setup]);
    const group = service.locator(`[aria-describedby~="${(await hint.getAttribute("id")) ?? "none"}"]`);
    await expect(group).toHaveCount(1);
    await expect(group).toHaveAccessibleDescription(`${words.priceHint} ${words.withdrawal.setup}`);
    await expectAccessible(page);
    await price("free").click();
    await expect(hint).toHaveCount(0);
  });

  test("a price asks for how people pay and, last, for the telephone number of the legal notice; the service is open and can be withdrawn from (ADR 0143)", async ({ page }) => {
    await fromWelcome(page);
    const words = de.app.bookings;
    const service = setupStep(page, "service");
    await setupSheet(page).getByLabel(words.services.name).fill("Beratung");
    await chip(page, de.booking.block.places.phone).click();
    await expect(service.getByRole("radiogroup").last().getByRole("radio")).toHaveText([words.services.priceModes.free, words.services.priceModes.fixed]);
    await expect(service.getByLabel(words.setup.service.payment)).toHaveCount(0);
    await service.getByRole("radio", { name: words.services.priceModes.fixed, exact: true }).click();
    await next(page).click();
    await expect(setupSheet(page).getByRole("alert").filter({ hasText: words.services.errors.amount })).toBeVisible();
    await service.getByLabel(words.services.amount.replace("{currency}", "EUR")).fill("60");
    await next(page).click();
    await expect(setupSheet(page).getByRole("alert").filter({ hasText: words.setup.service.errors.payment })).toBeVisible();
    await expect(service.getByLabel(words.setup.service.payment)).toBeFocused();
    await service.getByLabel(words.setup.service.payment).fill("Per Überweisung nach dem Termin.");
    await next(page).click();
    await next(page).click();
    await expect(setupStep(page, "hours")).toBeVisible();
    await next(page).click();
    const step = setupStep(page, "legal");
    const phone = step.getByLabel(de.app.settings.legalPhone);
    await expect(phone).toHaveAccessibleDescription(words.setup.legal.phoneWhy);
    await legal(page, new Taps(), { address: "Lindenstraße 4, 10969 Berlin" });
    for (const [typed, problem] of [["", words.options.legal.phone], ["123", words.options.legal.phone], ["1234567 Büro", de.app.settings.legalErrors.phone]] as const) {
      await phone.fill(typed);
      await visibleButton(setupSheet(page), words.setup.turnOn).click();
      await expect(setupSheet(page).getByRole("alert").filter({ hasText: problem }), typed).toBeVisible();
      await expect(phone).toBeFocused();
    }
    await expectAccessible(page);
    await phone.fill("+49 30 1234567");
    await visibleButton(setupSheet(page), words.setup.turnOn).click();
    await expect(page.locator('[data-setup-done="ready"]')).toBeVisible();
    const kept = await page.evaluate((key) => {
      const demo = JSON.parse(localStorage.getItem(key) ?? "{}") as { session: { accountId: string } };
      const data = JSON.parse(localStorage.getItem(`linkyo.demoBookings.${demo.session.accountId}`) ?? "{}") as { settings: { paymentNote: string }; services: { withdrawal: string; options: { priceMode: string; priceCents: number | null }[] }[] };
      return { payment: data.settings.paymentNote, services: data.services.map(({ withdrawal, options }) => ({ withdrawal, options: options.map((option) => [option.priceMode, option.priceCents]) })) };
    }, DEMO_KEY);
    expect(kept).toEqual({ payment: "Per Überweisung nach dem Termin.", services: [{ withdrawal: "standard", options: [["fixed", 6000]] }] });
  });

  test("a row of the page without an exact price asks for the amount", async ({ page }) => {
    await signUp(page);
    const own = await page.evaluate((key) => {
      const db = JSON.parse(localStorage.getItem(key) ?? "{}") as { session?: { accountId?: string }; sites: Record<string, { page: Record<string, unknown> }> };
      return db.sites[db.session?.accountId ?? ""]?.page;
    }, DEMO_KEY);
    await patchSite(page, {
      page: {
        ...own,
        blocks: [
          { id: "one", type: "link", visible: true, highlight: false, title: "Coaching", subtitle: "60 Min. per Video · ab 120 €", url: "https://example.com/a" },
          { id: "two", type: "link", visible: true, highlight: false, title: "Kennenlernen", subtitle: "20 Min. per Telefon · kostenlos", url: "https://example.com/b" },
        ],
      },
    });
    await kindNameLook(page, "coach", "Mira Sol");
    await page.locator("[data-welcome-bookings]").getByRole("radio", { name: new RegExp(escape(de.app.bookings.welcome.linkyo)) }).check({ force: true });
    await finishButton(page).click();
    await page.locator("footer [data-welcome-setup]").click();
    await page.waitForURL(/\/de\/app$/);
    await chip(page, de.app.bookings.setup.service.import).click();
    const asked = setupSheet(page).getByLabel(de.app.bookings.setup.service.askAmount.replace("{title}", "Coaching").replace("{currency}", "EUR"));
    await expect(asked).toHaveValue("");
    await expect(setupSheet(page).locator("[data-setup-import] input[inputmode=decimal]")).toHaveCount(1);
    await setupSheet(page).getByLabel(de.app.bookings.setup.service.payment).fill("Per Überweisung.");
    await next(page).click();
    await expect(setupSheet(page).getByRole("alert").filter({ hasText: de.app.bookings.services.errors.amount })).toBeVisible();
    await expect(asked).toBeFocused();
    await expectAccessible(page);
    await asked.fill("120");
    await next(page).click();
    await expect(setupStep(page, "place")).toBeVisible();
  });

  test("the legal step: both whole texts open beside it in a tab of their own, and what is typed stays; it says what \"Akzeptieren\" means", async ({ page }) => {
    await fromWelcome(page);
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Beratung");
    await chip(page, de.booking.block.places.phone).click();
    await next(page).click();
    await next(page).click();
    await expect(setupStep(page, "hours")).toBeVisible();
    await next(page).click();
    const step = setupStep(page, "legal");
    const address = step.getByLabel(de.app.settings.legalAddress);
    await address.fill("Lindenstraße 4, 10969 Berlin");
    const card = step.locator("[data-dpa]");
    const agree = card.locator("[data-dpa-agree]");
    await expect(agree).toContainText("stimmst du den Regeln zur Terminbuchung in den AGB zu und schließt mit");
    await expect(agree).toContainText(AVV_NEWEST);
    await expect(card).toContainText(de.app.bookings.options.dpa.german);
    await opensBothTexts(page, card);
    await expect(address).toHaveValue("Lindenstraße 4, 10969 Berlin");
    // Pressed, it can be taken back until the last button saves it.
    await card.getByRole("button", { name: de.app.bookings.options.dpa.accept }).click();
    const pressed = card.getByRole("button", { name: de.app.bookings.setup.legal.dpaAccepted });
    await expect(pressed).toHaveAttribute("aria-pressed", "true");
    await expectAccessible(page);
    await pressed.click();
    await step.getByRole("radio", { name: de.app.bookings.options.health.no }).click();
    await visibleButton(setupSheet(page), de.app.bookings.setup.turnOn).click();
    await expect(setupSheet(page).getByRole("alert").filter({ hasText: de.app.bookings.setup.legal.errors.dpa })).toBeVisible();
    await expect(address).toHaveValue("Lindenstraße 4, 10969 Berlin");
  });

  test("health \"Ja\" ends on its own screen with the outside link; Home's task becomes \"Buchungslink eintragen\"", async ({ page }) => {
    await fromWelcome(page);
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Physiotherapie");
    await chip(page, de.booking.block.places.studio).click();
    await next(page).click();
    await setupStep(page, "place").getByRole("textbox").fill("Kastanienallee 12, 10435 Berlin");
    await next(page).click();
    await next(page).click();
    const taps = new Taps();
    await legal(page, taps, { address: "Kastanienallee 12, 10435 Berlin", health: "yes" });
    // With "Ja" the last button no longer switches bookings on.
    await expect(visibleButton(setupSheet(page), de.app.bookings.setup.turnOn)).toHaveCount(0);
    await next(page).click();
    const finish = page.locator('[data-setup-done="health"]');
    await expect(finish).toBeVisible();
    await expect(page.getByRole("dialog", { name: de.app.bookings.setup.health.title })).toBeVisible();
    await expect(finish.getByText(de.app.bookings.setup.health.why)).toBeVisible();
    await expect(finish.getByLabel(de.app.bookings.setup.health.link)).toBeVisible();
    await expectAccessible(page);
    // Closed without a link: Home's task names it.
    await visibleButton(page.getByRole("dialog"), de.app.bookings.setup.close).click();
    // The page still lacks its links, so the task is NextStep's row after them (its button says "Buchungslink
    // eintragen" once it is the step).
    const task = page.locator("main").getByRole("button", { name: de.app.bookings.home.healthTask.title });
    await expect(task.first()).toBeVisible();
    await task.first().click();
    await expect(page.locator('[data-setup-done="health"]')).toBeVisible();
    await page.getByLabel(de.app.bookings.setup.health.link).fill("nicht ein link");
    await page.getByRole("button", { name: de.app.bookings.setup.health.save }).click();
    await expect(page.getByText(de.app.bookings.setup.health.invalid)).toBeVisible();
    await page.getByLabel(de.app.bookings.setup.health.link).fill("cal.example.com/physio");
    await page.getByRole("button", { name: de.app.bookings.setup.health.save }).click();
    await expect(page.locator('[data-setup-done="health"]')).toHaveCount(0);
    // The page has its booking button: a link with the calendar icon, as the welcome flow's "Buchungslink".
    await page.goto("/de/app/editor");
    await expect(page.locator("#main").getByText(de.app.welcome.blocks.booking).first()).toBeVisible();
  });

  test("a paused page finishes with its reason; the task stays until a time is bookable", async ({ page }) => {
    await signUp(page);
    await kindNameLook(page, "coach", "Ada Stern");
    await page.locator("[data-welcome-bookings]").getByRole("radio", { name: new RegExp(escape(de.app.bookings.welcome.linkyo)) }).check({ force: true });
    await finishButton(page).click();
    // The welcome flow's door starts the demo from an account without bookings; "Später" for now.
    await page.locator("footer [data-welcome-setup]").click();
    await page.waitForURL(/\/de\/app$/);
    await visibleButton(setupSheet(page), de.app.bookings.setup.later).click();
    await expect(setupSheet(page)).toBeHidden();
    // Paused before the setup runs, as owners pause a page: Settings › Sichtbarkeit.
    await setPaused(page, true);
    // The door again: no service yet, so the setup starts from its first step.
    await page.goto("/de/app?bookings=setup");
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Erstgespräch");
    await chip(page, de.booking.block.places.phone).click();
    await next(page).click();
    // The phone's place step only says how the call works.
    await expect(setupStep(page, "place").locator('[data-setup-place-kind="phone"]')).toBeVisible();
    await next(page).click();
    await expect(setupStep(page, "hours")).toBeVisible();
    await next(page).click();
    const taps = new Taps();
    await legal(page, taps, { address: "Lindenstraße 4, 10969 Berlin" });
    await visibleButton(setupSheet(page), de.app.bookings.setup.turnOn).click();
    const waiting = page.locator('[data-setup-done="waiting"]');
    await expect(waiting).toBeVisible();
    await expect(waiting.locator('[data-gate-reason="paused"]')).toContainText(de.app.bookings.gate.reasons.paused);
    await expect(waiting.locator('[data-gate-reason="paused"]')).toContainText(de.app.bookings.options.reasons.paused);
    await expect(waiting.locator("[data-gate-reason]")).toHaveCount(1);
    await expectAccessible(page);
    await visibleButton(page.getByRole("dialog"), de.app.bookings.setup.close).click();
    // Set up, not open yet: the task names that and opens the reasons, never a second draft (review of B6): no new
    // "Erstgespräch", bookings not switched on again behind the owner's back.
    await expect(page.getByRole("button", { name: de.app.bookings.home.task.action })).toHaveCount(0);
    await expect(page.getByText(de.app.bookings.home.waitingTask.title)).toBeVisible();
    // NextStep's card names the step by its action; behind the content step (this page has no links yet), its row in
    // the list names it by its title.
    const waitingTask = new RegExp(`^(${escape(de.app.bookings.home.waitingTask.action)}|${escape(de.app.bookings.home.waitingTask.title)})$`);
    await page.getByRole("button", { name: waitingTask }).first().click();
    await expect(waiting).toBeVisible();
    await expect(setupStep(page, "service")).toHaveCount(0);
    await expect(waiting.locator('[data-gate-reason="paused"]')).toBeVisible();
    await visibleButton(page.getByRole("dialog"), de.app.bookings.setup.close).click();
    await page.goto("/de/app/bookings/services");
    await expect(page.locator('[data-service="Erstgespräch"]')).toHaveCount(1);
    // The welcome flow's door (`?bookings=setup`) does not draft again either.
    await page.goto("/de/app?bookings=setup");
    await expect(page.locator('[data-setup-done="waiting"]')).toBeVisible();
    await expect(setupStep(page, "service")).toHaveCount(0);
    await visibleButton(page.getByRole("dialog"), de.app.bookings.setup.close).click();
    // Switched off on purpose (nothing else missing): Home stops asking. Unpaused, then off in Optionen.
    await setPaused(page, false);
    await page.goto("/de/app/bookings/options");
    const accept = page.getByRole("switch", { name: de.app.bookings.options.accept.label });
    await expect(accept).toBeChecked();
    await accept.click();
    await expect(accept).not.toBeChecked();
    await page.goto("/de/app");
    await expect(page.locator("main")).toBeVisible();
    // Done: the step waits only among the finished ones ("Erledigte anzeigen"), once Home has read the bookings' state
    // (a lazy chunk after the first paint); no open booking step is left.
    // A finished step says what was done, never "noch nicht offen" with a tick.
    const setUpDone = `${de.app.bookings.home.task.title} ${de.app.home.checklist.isDone}`;
    await expect(page.getByRole("button", { name: setUpDone, exact: true })).toHaveCount(1);
    await expect(page.getByRole("button", { name: waitingTask })).toHaveCount(0);
    await expect(page.getByText(de.app.bookings.home.waitingTask.title)).toHaveCount(0);
  });

  test("\"Später\" closes without switching anything on", async ({ page }) => {
    await fromWelcome(page);
    await visibleButton(setupSheet(page), de.app.bookings.setup.later).click();
    await expect(setupSheet(page)).toBeHidden();
    await page.goto("/de/app/bookings/options");
    await expect(page.getByRole("switch", { name: de.app.bookings.options.accept.label })).not.toBeChecked();
  });
});

test.describe("a lawyer's page (ADR 0142)", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);

  for (const [locale, words] of [["de", de], ["en", en], ["ar", ar]] as const) {
    test(`${locale}: the welcome flow asks nothing about bookings, only for the address of an own tool, and Home offers none`, async ({ page }) => {
      await signUp(page, locale);
      const { welcome, bookings } = words.app;
      const footer = page.locator("footer");
      const forward = footer.getByRole("button", { name: welcome.continue, exact: true });
      const kind = page.getByRole("radio", { name: new RegExp(`^${escape(welcome.kinds.lawyer.label)}`) });
      await expect(kind).toBeVisible();
      await expect(page.locator("main")).toContainText(welcome.kinds.lawyer.description);
      await kind.evaluate((radio) => radio.scrollIntoView({ block: "center", behavior: "instant" }));
      await kind.check({ force: true });
      await forward.click();
      await page.getByLabel(welcome.kinds.lawyer.name, { exact: true }).fill("Kanzlei Roth");
      await forward.click();
      await expect(page.locator("#welcome-step")).toHaveText(welcome.steps.look.title);
      await forward.click();
      await expect(page.locator("#welcome-step")).toHaveText(welcome.steps.links.title);
      await expect(page.locator("[data-welcome-bookings]")).toHaveCount(0);
      await expect(page.getByRole("switch", { name: bookings.welcome.shop })).toHaveCount(0);
      const link = page.getByLabel(welcome.fields.booking.label, { exact: true });
      await expect(link).toBeVisible();
      await link.fill("cal.example.com/kanzlei-roth");
      await expectAccessible(page);
      await footer.getByRole("button", { name: welcome.finish, exact: true }).click();
      await expect(footer.getByRole("button", { name: welcome.toEditor })).toBeVisible();
      await expect(footer.locator("[data-welcome-setup]")).toHaveCount(0);
      await page.goto(`/${locale}/app`);
      await expect(page.locator("[data-home-cards]")).toBeVisible();
      await expect(page.getByText(bookings.home.task.title)).toHaveCount(0);
      await expect(page.locator("[data-home-bookings]")).toHaveCount(0);
    });
  }
});

test.describe("Home (plan B6 item 4)", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("at 390×844 with \"Nächste Buchungen\" and a request that lapses: one notice, then NextStep's button above y = 400, then the card", async ({ page }) => {
    await page.clock.install({ time: new Date("2027-05-10T07:20:00Z") });
    await signUp(page);
    await kindNameLook(page, "coach", "Ada Stern");
    await finishButton(page).click();
    await page.locator("footer").getByRole("button", { name: de.app.welcome.toDashboard }).click();
    await page.waitForURL(/\/de\/app$/);
    // The demo's sample (as when Buchungen first opens): today's and tomorrow's bookings and open requests.
    const card = page.locator("[data-home-bookings]");
    await expect(card).toBeVisible();
    await expect(card.getByRole("heading", { name: new RegExp(escape(de.app.bookings.home.next.title)) })).toBeVisible();
    await expect(card.getByRole("listitem")).toHaveCount(2);
    await expect(card.getByRole("link", { name: de.app.bookings.home.next.all })).toBeVisible();
    // A finger's 44 px for the card's way into Buchungen (review of B6), as for its rows.
    for (const target of [card.getByRole("link", { name: de.app.bookings.home.next.all }), card.getByRole("listitem").first().getByRole("link")]) {
      const size = await target.boundingBox();
      expect(size?.height ?? 0, await target.innerText()).toBeGreaterThanOrEqual(44);
      expect(size?.width ?? 0, await target.innerText()).toBeGreaterThanOrEqual(44);
    }
    // The sample is switched on: the booking task is done, so NextStep shows the next task of its own. Above it stands
    // one notice (the sample's request lapses in ten minutes, in the owner's zone), and the card stands under it.
    await expect(page.locator("[data-home-notice]")).toHaveCount(1);
    await expect(page.locator("[data-home-notice=request]").getByRole("heading")).toHaveText(de.app.bookings.home.lapse.title.replace("{time}", "09:30"));
    const step = page.locator("main section:has(#home-next)");
    const button = step.getByRole("button").first();
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box?.y ?? 1000).toBeLessThan(400);
    const [above, under] = [await step.boundingBox(), await card.boundingBox()];
    expect(under?.y ?? 0).toBeGreaterThanOrEqual((above?.y ?? 0) + (above?.height ?? 0));
    await expectAccessible(page);
  });
});

test.describe("two accounts in one tab (review of B6)", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

  test("the next account sees none of the last one's bookings on Home, in the editor or the preview", async ({ page }) => {
    await page.clock.install({ time: new Date("2027-05-10T07:20:00Z") });
    await signUp(page);
    await kindNameLook(page, "coach", "Ada Stern");
    await finishButton(page).click();
    await page.locator("footer").getByRole("button", { name: de.app.welcome.toDashboard }).click();
    await page.waitForURL(/\/de\/app$/);
    // A's sample: today's and tomorrow's bookings, with the visitors' names.
    const rows = page.locator("[data-home-bookings]").getByRole("listitem");
    await expect(rows).toHaveCount(2);
    // Each row: "Heute, 09:00", the service, then " · " and the visitor's name (and " · Anfrage" for a request).
    const ofA = (await rows.locator("span > span").allInnerTexts()).map((text) => text.split(" · ")[1]?.trim() ?? "").filter(Boolean);
    expect(ofA).toHaveLength(2);
    // Only soft navigations from here, as signing out and in again are: the bookings' module outlives them.
    await page.evaluate(() => {
      (window as unknown as { __sameDocument?: boolean }).__sameDocument = true;
    });
    await page.locator("[data-nav]").getByRole("link", { name: de.app.nav.settings, exact: true }).click();
    await page.waitForURL("**/de/app/settings");
    await page.getByRole("button", { name: de.app.settings.logout, exact: true }).click();
    // The login page keeps where the owner was (`?next=/app/settings`), and so may the sign-up it links to.
    await page.waitForURL(/\/de\/login(\?|$)/);
    await page.getByRole("link", { name: de.auth.login.signup, exact: true }).click();
    await page.waitForURL(/\/de\/signup(\?|$)/);
    // Without `?name=` the form asks only for the e-mail; the address is a provisional one until the owner picks theirs.
    const name = `bs-${unique()}`;
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/de/app/welcome");
    await kindNameLook(page, "coach", "Bo Lindqvist");
    await page.locator("[data-welcome-bookings]").getByRole("radio", { name: new RegExp(escape(de.app.bookings.welcome.linkyo)) }).check({ force: true });
    await finishButton(page).click();
    await page.locator("footer [data-welcome-setup]").click();
    await page.waitForURL(/\/de\/app$/);
    await expect(setupStep(page, "service")).toBeVisible();
    // B starts from nothing: no card, no notice, none of A's visitors behind the sheet, and none once it is closed.
    await expect(page.locator("[data-home-bookings]")).toHaveCount(0);
    await expect(page.locator("[data-home-notice=request]")).toHaveCount(0);
    for (const visitor of ofA) await expect(page.getByText(visitor)).toHaveCount(0);
    await visibleButton(setupSheet(page), de.app.bookings.setup.later).click();
    await expect(setupSheet(page)).toBeHidden();
    await expect(page.locator("[data-home-bookings]")).toHaveCount(0);
    await expect(page.getByRole("button", { name: de.app.bookings.home.task.action }).first()).toBeVisible();
    // The editor and the preview: no booking action drawn from A's offer, none of A's visitors.
    await page.locator("[data-nav]").getByRole("link", { name: de.app.nav.page, exact: true }).click();
    await page.waitForURL("**/de/app/editor");
    await expect(page.locator("#main")).toBeVisible();
    for (const visitor of ofA) await expect(page.getByText(visitor)).toHaveCount(0);
    await expect(page.getByRole("link", { name: de.booking.action.title })).toHaveCount(0);
    await page.getByRole("link", { name: de.app.viewPage, exact: true }).locator("visible=true").first().click();
    await page.waitForURL("**/de/app/preview");
    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByRole("link", { name: de.booking.action.title })).toHaveCount(0);
    await expect(page.locator("[data-booking]")).toHaveCount(0);
    for (const visitor of ofA) await expect(page.getByText(visitor)).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument), "no full page load").toBe(true);
  });
});

test.describe("the editor (plan B6 item 6)", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);

  test("the Add sheet offers the booking block once; its sheet picks services and the hours; the preview draws the derived action", async ({ page }) => {
    await page.clock.install({ time: new Date("2027-05-10T07:20:00Z") });
    await signUp(page);
    await page.getByRole("button", { name: de.app.welcome.skip }).click();
    await page.waitForURL(/\/de\/app$/);
    // A legal notice, so visitors could book (the gate's "legal" reason would leave the preview without the block).
    await patchSite(page, { legal: { name: "Ada Stern", address: "Lindenstraße 4, 10969 Berlin", email: "ada@example.com", phone: "" } });
    // The sample, as when Buchungen first opens: switched on, three services.
    await page.goto("/de/app/bookings");
    await expect(page.locator("[data-bookings-place]")).toBeVisible();
    await page.goto("/de/app/editor");
    await page.getByRole("button", { name: de.app.nav.add, exact: true }).locator("visible=true").first().click();
    const add = page.getByRole("dialog", { name: de.app.add.title });
    await add.locator('button[data-type="booking"]').click();
    const edit = page.getByRole("dialog").filter({ has: page.getByLabel(de.app.bookings.block.title) });
    await expect(edit).toBeVisible();
    await expect(edit.getByRole("switch", { name: de.app.bookings.block.allServices })).toBeChecked();
    await edit.getByRole("switch", { name: de.app.bookings.block.allServices }).click();
    await expect(edit.getByRole("switch")).toHaveCount(5);
    await expectAccessible(page);
    await visibleButton(edit, de.app.edit.add).click();
    // A second pick opens the one there is.
    await page.getByRole("button", { name: de.app.nav.add, exact: true }).locator("visible=true").first().click();
    await page.getByRole("dialog", { name: de.app.add.title }).locator('button[data-type="booking"]').click();
    await expect(page.getByRole("dialog").filter({ has: page.getByLabel(de.app.bookings.block.title) })).toBeVisible();
    await page.keyboard.press("Escape");
    // The preview draws the block's rows and the derived "Termin buchen" through withBookingOffer (beside the editor on
    // wide screens; on phones behind "Meine Seite ansehen").
    if (test.info().project.name === "mobile") {
      await page.getByRole("link", { name: de.app.viewPage, exact: true }).locator("visible=true").first().click();
      await page.waitForURL("**/de/app/preview");
    }
    await expect(page.locator("[data-booking]").first()).toBeVisible();
    await expect(page.getByRole("link", { name: de.booking.action.title }).first()).toBeAttached();
  });

  test("the one-time notice shows once", async ({ page }) => {
    await signUp(page);
    await kindNameLook(page, "coach", "Ada Stern");
    await page.locator("[data-welcome-bookings]").getByRole("radio", { name: new RegExp(escape(de.app.bookings.welcome.linkyo)) }).check({ force: true });
    await finishButton(page).click();
    await page.locator("footer [data-welcome-setup]").click();
    await page.waitForURL(/\/de\/app$/);
    await setupSheet(page).getByLabel(de.app.bookings.services.name).fill("Erstgespräch");
    await chip(page, de.booking.block.places.phone).click();
    await next(page).click();
    // The phone's place step only says how the call works.
    await expect(setupStep(page, "place").locator('[data-setup-place-kind="phone"]')).toBeVisible();
    await next(page).click();
    await expect(setupStep(page, "hours")).toBeVisible();
    await next(page).click();
    const taps = new Taps();
    await legal(page, taps, { address: "Lindenstraße 4, 10969 Berlin" });
    await visibleButton(setupSheet(page), de.app.bookings.setup.turnOn).click();
    await expect(setupSheet(page).getByText(de.app.bookings.notice.text)).toBeVisible();
    await visibleButton(setupSheet(page), de.app.bookings.setup.close).click();
    // Off and on again in Optionen: no second notice.
    await page.goto("/de/app/bookings/options");
    const accept = page.getByRole("switch", { name: de.app.bookings.options.accept.label });
    await accept.click();
    await expect(accept).not.toBeChecked();
    await accept.click();
    await expect(accept).toBeChecked();
    await page.waitForTimeout(500);
    await expect(page.getByText(de.app.bookings.notice.text)).toHaveCount(0);
  });
});

test.describe("words (DW5)", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);

  for (const [locale, m, finds, misses] of [
    ["de", de, [["Termine", ["events", "booking"]]], []],
    ["ar", ar, [["حجز", ["booking"]], ["عروض", ["events"]]], [["عروض", "booking"]]],
  ] as const) {
    test(`${locale}: the Add sheet and the palette find the booking block and Buchungen`, async ({ page }) => {
      await signUp(page, locale);
      await page.getByRole("button", { name: m.app.welcome.skip }).click();
      await page.waitForURL(`**/${locale}/app`);
      await page.goto(`/${locale}/app/editor`);
      await page.getByRole("button", { name: m.app.nav.add, exact: true }).locator("visible=true").first().click();
      const sheet = page.getByRole("dialog", { name: m.app.add.title });
      const field = sheet.getByRole("searchbox", { name: m.app.add.searchLabel });
      for (const [query, types] of finds) {
        await field.fill(query);
        for (const type of types) await expect(sheet.locator(`button[data-type="${type}"]`), `${query} → ${type}`).toBeVisible();
      }
      for (const [query, type] of misses) {
        await field.fill(query);
        await expect(sheet.locator(`button[data-type="${type}"]`), `${query} ↛ ${type}`).toHaveCount(0);
      }
      if (locale === "de") {
        // Distinct labels for the two: "Termine & Tickets" and "Terminbuchung".
        await field.fill("Termine");
        const labels = await sheet.locator('button[data-type="events"], button[data-type="booking"]').allInnerTexts();
        expect(new Set(labels.map((text) => text.split("\n")[0])).size).toBe(2);
      }
      await page.keyboard.press("Escape");
      // The palette: "buchung" opens Buchungen; "agentur" does not find it.
      await page.keyboard.press("ControlOrMeta+k");
      const box = page.getByRole("combobox", { name: m.app.palette.label });
      await expect(box).toBeFocused();
      await box.fill(locale === "de" ? "agentur" : "وكالة");
      await expect(page.getByRole("option", { name: new RegExp(escape(m.app.nav.bookings)) })).toHaveCount(0);
      await box.fill(locale === "de" ? "buchung" : "حجوزات");
      await expect(page.getByRole("option").first()).toContainText(m.app.nav.bookings);
      await page.keyboard.press("Enter");
      await page.waitForURL(`**/${locale}/app/bookings`);
    });
  }
});

test.describe("SA-7: with bookings off, none of it", () => {
  test.skip(bookingsOn, "Needs a build without NEXT_PUBLIC_BOOKINGS.");

  test("no welcome question, Add-sheet block, palette word or app shortcut", async ({ page, request }) => {
    await signUp(page);
    await kindNameLook(page, "coach", "Ada Stern");
    await expect(page.locator("[data-welcome-bookings]")).toHaveCount(0);
    await expect(page.getByText(de.app.bookings.welcome.question)).toHaveCount(0);
    await expect(page.getByLabel(de.app.welcome.fields.booking.label, { exact: true })).toBeVisible();
    await finishButton(page).click();
    await expect(page.locator("footer [data-welcome-setup]")).toHaveCount(0);
    await page.locator("footer").getByRole("button", { name: de.app.welcome.toEditor }).click();
    await page.waitForURL("**/de/app/editor");
    await page.getByRole("button", { name: de.app.nav.add, exact: true }).locator("visible=true").first().click();
    const sheet = page.getByRole("dialog", { name: de.app.add.title });
    await expect(sheet.locator('button[data-type="booking"]')).toHaveCount(0);
    await sheet.getByRole("searchbox", { name: de.app.add.searchLabel }).fill("Terminbuchung");
    await expect(sheet.locator('button[data-type="booking"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+k");
    const box = page.getByRole("combobox", { name: de.app.palette.label });
    await box.fill("buchung");
    await expect(page.getByRole("option", { name: new RegExp(escape(de.app.nav.bookings)) })).toHaveCount(0);
    await page.keyboard.press("Escape");
    // Home: no task, no card.
    await page.goto("/de/app");
    await expect(page.getByText(de.app.bookings.home.task.title)).toHaveCount(0);
    await expect(page.locator("[data-home-bookings]")).toHaveCount(0);
    const manifest = (await (await request.get("/de/manifest.webmanifest")).json()) as { shortcuts?: { url: string }[] };
    expect((manifest.shortcuts ?? []).some((shortcut) => shortcut.url.includes("/bookings"))).toBe(false);
  });
});
