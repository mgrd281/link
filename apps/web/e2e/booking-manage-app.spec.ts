import { randomUUID } from "node:crypto";

import { tokens } from "@linkyo/tokens";
import type { APIRequestContext, Page } from "@playwright/test";

import {
  bookingByReference,
  bookingRequest,
  bookingSecretKnown,
  bookingsOn,
  hourIn,
  manageCodeFor,
  nextAddress,
  ownPage,
  removeBookingAccount,
  seedBookingAccount,
  type BookingAccount,
  type SeedOptions,
} from "./bookings";
import { field, literal, session } from "./db";
import { axe } from "./matrix";
import { expect, realEnabled, test } from "./real";

/**
 * The visitor's manage page `/<locale>/termin` (ADR 0110 §9; plan B4 item 2 and its acceptance), against the local
 * stack: by link (the token in the fragment, POSTed by the island) and by the code form (with and without JavaScript);
 * a move that offers the times the booking's own block held but not its own start, and a cancel with "Neuen Termin
 * buchen"; after the cut-off no buttons, and the route refuses; no GET on any manage address changes the booking; "Link
 * erneut senden" answers the same for known and unknown addresses; light and dark by the system; de, en and ar at the
 * plan's widths with axe. Each test seeds an account of its own (e2e/bookings.ts) and books through the create route.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
test.skip(!bookingSecretKnown, "Needs BOOKING_TOKEN_SECRET in this run's environment (the server's).");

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

interface Booked {
  token: string;
  reference: string;
  id: string;
  startsAt: string;
  email: string;
}

/** One booking through the create route, as the flow makes it. */
async function book(request: APIRequestContext, baseURL: string | undefined, studio: BookingAccount, startsAt = hourIn(3)): Promise<Booked> {
  const email = `besuch-${randomUUID().slice(0, 8)}@example.org`;
  const created = await request.post(`/api/bookings/${studio.username}`, { headers: ownPage(baseURL, nextAddress()), data: bookingRequest(studio, { startsAt, email }) });
  expect(created.status()).toBe(201);
  const answer = (await created.json()) as { booking: { reference: string; startsAt: string }; manageToken: string };
  const { id } = await bookingByReference(answer.booking.reference);
  return { token: answer.manageToken, reference: answer.booking.reference, id, startsAt: answer.booking.startsAt, email };
}

/** What a booking row holds that any change would touch. */
async function stamp(id: string): Promise<string> {
  const read = await session(`select 'row', concat_ws('|', status, starts_at, sequence, reschedules, updated_at, visitor_email is null) from public.bookings where id = ${literal(id)};`);
  expect(read.code, read.messages).toBe(0);
  return field(read, "row");
}

/** A free time as the slot engine gives it (an ISO instant). */
const slotValue = (at: number) => new Date(at).toISOString();

const screen = (page: Page) => page.locator("[data-manage-screen]");

/** The Monday (a Berlin calendar date) of the week an instant falls in: the move view's weeks start on Monday. */
function mondayOf(iso: string): string {
  const at = new Date(iso);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", weekday: "short" }).format(at));
  return new Date(Date.parse(`${day}T00:00:00Z`) - weekday * 86_400_000).toISOString().slice(0, 10);
}

async function openByLink(page: Page, booked: Booked, lang = "de") {
  await page.goto(`/${lang}/termin#${booked.token}`);
  await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
}

test.describe("the manage page @real", () => {
  test("by link: the booking with the creator's ring; a move offers the times its own block held but not its own start; a cancel leads to a new booking @real", async ({ page, request, baseURL }) => {
    const studio = await account();
    // Half-hour starts, so the times inside the booking's own hour exist to be offered.
    const step = await session(`update public.booking_settings set slot_step_minutes = 30 where profile_id = ${literal(studio.id)};`);
    expect(step.code, step.messages).toBe(0);
    const booked = await book(request, baseURL, studio);
    const calls: string[] = [];
    const errors: string[] = [];
    page.on("console", (message) => {
      // The dev server's note that the CSP has no `unsafe-eval` is no error of the page (production never uses eval).
      if (message.type() === "error" && !message.text().includes("eval()")) errors.push(message.text());
    });
    page.on("request", (sent) => {
      const path = new URL(sent.url()).pathname;
      // The dev server's own overlay calls are no part of the page.
      if (sent.method() !== "GET" && !path.startsWith("/__nextjs")) calls.push(`${sent.method()} ${path}${new URL(sent.url()).search}`);
    });
    await openByLink(page, booked);
    await expect(page.locator("#manage-title")).toHaveText("Dein Termin bei \u2068Studio Seebach\u2069");
    await expect(page.locator("[data-manage-status]")).toHaveText("Bestätigt");
    await expect(screen(page)).toContainText(booked.reference);
    await expect(screen(page)).toContainText("Ändern oder absagen bis");
    // The ring takes the creator's accent (the default theme's here), 2 px.
    const ring = await page.locator("[data-manage-avatar]").evaluate((element) => getComputedStyle(element).borderTopWidth);
    expect(ring).toBe("2px");
    // The token went in a POST body to the page itself, never in an address.
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => call === "POST /de/termin")).toBe(true);
    expect(await axe(page)).toEqual([]);

    // Verschieben: the booking pinned, its own start not offered, the half hour inside its own block offered.
    await page.getByRole("button", { name: "Verschieben" }).click();
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "move");
    await expect(page.locator("[data-manage-pinned]")).toContainText("Dein Termin:");
    const start = Date.parse(booked.startsAt);
    await expect(page.locator(`input[name="startsAt"][value="${slotValue(start + 30 * 60_000)}"]`)).toHaveCount(1);
    await expect(page.locator(`input[name="startsAt"][value="${slotValue(start)}"]`)).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    // Without a time chosen: the hint, and still the move.
    await page.getByRole("button", { name: "Auf diese Zeit verschieben" }).click();
    await expect(page.locator("[data-manage-notice=pickTime]")).toBeVisible();
    const target = slotValue(start + 2 * 60 * 60_000);
    await page.locator(`label:has(input[name="startsAt"][value="${target}"])`).first().click();
    await page.getByRole("button", { name: "Auf diese Zeit verschieben" }).click();
    await expect(page.locator("[data-manage-done=moved]")).toBeVisible();
    expect(Date.parse((await bookingByReference(booked.reference)).startsAt)).toBe(Date.parse(target));
    await expect(page.locator("#manage-title")).toBeFocused();

    // Absagen, with a reason; then "Neuen Termin buchen" in the same language.
    await page.getByRole("button", { name: "Absagen" }).click();
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "cancel");
    await page.getByLabel("Grund").fill("Krank");
    await page.getByRole("button", { name: "Ja, absagen" }).click();
    await expect(page.locator("[data-manage-done=cancelled]")).toBeVisible();
    await expect(page.locator("[data-manage-status]")).toHaveText("Abgesagt");
    expect((await bookingByReference(booked.reference)).status).toBe("cancelled_visitor");
    await expect(page.getByRole("button", { name: "Verschieben" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Neuen Termin buchen" })).toHaveAttribute("href", `/${studio.username}/termin?lang=de`);
    expect(await axe(page)).toEqual([]);

    // "Meine Angaben löschen" for the cancelled booking.
    await page.getByRole("button", { name: "Meine Angaben löschen" }).click();
    await page.getByRole("button", { name: "Ja, löschen" }).click();
    await expect(page.locator("[data-manage-done=forgotten]")).toBeVisible();
    const forgot = await session(`select 'email', coalesce(visitor_email, '-') from public.bookings where id = ${literal(booked.id)};`);
    expect(field(forgot, "email")).toBe("-");
    await expect(page.getByRole("button", { name: "Meine Angaben löschen" })).toHaveCount(0);
    // The forgotten booking's link opens nothing any more.
    const dead = await request.post("/api/bookings/manage", { headers: ownPage(baseURL, nextAddress()), data: { token: booked.token, action: "view" } });
    expect(dead.status()).toBe(404);

    // Nothing but POSTs to the page itself: no other route, no cookie, no storage.
    expect(calls.every((call) => call === "POST /de/termin")).toBe(true);
    expect(errors).toEqual([]);
    expect(await page.context().cookies()).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  });

  test("by code form, without JavaScript: a wrong code says nothing about the booking; the right one opens it, and the cancel works (EG17) @real", async ({ browser, request, baseURL }) => {
    const studio = await account();
    const booked = await book(request, baseURL, studio);
    const context = await browser.newContext({ javaScriptEnabled: false, locale: "de-DE", timezoneId: "Europe/Berlin" });
    const page = await context.newPage();
    // The fragment needs the island: without JavaScript the code form shows.
    await page.goto(`/de/termin#${booked.token}`);
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "code");
    await page.getByLabel("Buchungsnummer").fill(booked.reference.toLowerCase().replace("-", " "));
    await page.getByLabel("Code").fill("0000000000");
    await page.getByRole("button", { name: "Termin öffnen" }).click();
    await expect(page.locator("[data-manage-notice=notFound]")).toBeVisible();
    await expect(page.getByLabel("Buchungsnummer")).toHaveValue(booked.reference.toLowerCase().replace("-", " "));
    await page.getByLabel("Code").fill(manageCodeFor(booked.id).toLowerCase());
    await page.getByRole("button", { name: "Termin öffnen" }).click();
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
    await expect(page.locator("[data-manage-status]")).toHaveText("Bestätigt");
    expect(new URL(page.url()).search).toBe("");
    // No .ics without the token (the code form's visitor gets it from the e-mail's invite).
    await expect(page.getByRole("button", { name: "In den Kalender" })).toHaveCount(0);
    await page.getByRole("button", { name: "Absagen" }).click();
    await page.getByRole("button", { name: "Ja, absagen" }).click();
    await expect(page.locator("[data-manage-status]")).toHaveText("Abgesagt");
    expect((await bookingByReference(booked.reference)).status).toBe("cancelled_visitor");
    expect(page.url()).not.toContain(booked.reference);
    await context.close();
  });

  test("a link pasted into the open code form opens its booking without a reload @real", async ({ page, request, baseURL }) => {
    const studio = await account();
    const booked = await book(request, baseURL, studio);
    await page.goto("/de/termin");
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "code");
    await page.waitForFunction(() => Object.keys(document.getElementById("manage") ?? {}).some((key) => key.startsWith("__react")));
    // Only the fragment changes: no load, so the island must hear it itself.
    await page.evaluate((token) => {
      location.hash = token;
    }, booked.token);
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");
    await expect(page.locator("#manage-title")).toBeFocused();
    await expect(page.locator("a[data-keep-hash]").first()).toHaveAttribute("href", new RegExp(`#${booked.token.replace(/[.]/g, "\\.")}$`));
  });

  test("the code form with JavaScript, and the move without it; the week moves by its buttons @real", async ({ browser, page, request, baseURL }) => {
    const studio = await account();
    const booked = await book(request, baseURL, studio);
    await page.goto("/de/termin");
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "code");
    expect(await axe(page)).toEqual([]);
    await page.getByLabel("Buchungsnummer").fill(booked.reference);
    await page.getByLabel("Code").fill(manageCodeFor(booked.id));
    await page.getByRole("button", { name: "Termin öffnen" }).click();
    await expect(screen(page)).toHaveAttribute("data-manage-screen", "booking");

    const context = await browser.newContext({ javaScriptEnabled: false, locale: "de-DE", timezoneId: "Europe/Berlin" });
    const plain = await context.newPage();
    await plain.goto("/de/termin");
    await plain.getByLabel("Buchungsnummer").fill(booked.reference);
    await plain.getByLabel("Code").fill(manageCodeFor(booked.id));
    await plain.getByRole("button", { name: "Termin öffnen" }).click();
    await plain.getByRole("button", { name: "Verschieben" }).click();
    await expect(plain.locator("[data-manage-pinned]")).toBeVisible();
    const shown = await plain.locator('input[name="startsAt"]').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
    await plain.getByRole("button", { name: "Nächste Woche" }).click();
    await expect(screen(plain)).toHaveAttribute("data-manage-screen", "move");
    const first = plain.locator('input[name="startsAt"]').first();
    const value = (await first.getAttribute("value")) ?? "";
    // The next calendar week, whatever weekday the booking (three days from today) falls on: a booking on a Friday has
    // next Monday's first time less than three days after it.
    expect(mondayOf(value) > mondayOf(booked.startsAt)).toBe(true);
    expect(Date.parse(value)).toBeGreaterThan(Math.max(Date.parse(booked.startsAt), ...shown.map((shownAt) => Date.parse(shownAt))));
    await plain.locator(`label:has(input[name="startsAt"][value="${value}"])`).click();
    await plain.getByRole("button", { name: "Auf diese Zeit verschieben" }).click();
    await expect(plain.locator("[data-manage-done=moved]")).toBeVisible();
    expect(Date.parse((await bookingByReference(booked.reference)).startsAt)).toBe(Date.parse(value));
    await context.close();
  });

  test("after the cut-off: the creator's contact and no buttons, and the route refuses @real", async ({ page, request, baseURL }) => {
    const studio = await account();
    // Seven days before the start: a booking three days out is past its cut-off as soon as it is made.
    const set = await session(`update public.booking_settings set cancel_until_minutes = 10080 where profile_id = ${literal(studio.id)};`);
    expect(set.code, set.messages).toBe(0);
    const booked = await book(request, baseURL, studio);
    await openByLink(page, booked);
    await expect(page.locator("[data-manage-closed]")).toContainText("Online ändern oder absagen geht jetzt nicht mehr");
    await expect(page.locator("[data-manage-closed]").getByRole("link", { name: studio.email })).toHaveAttribute("href", `mailto:${studio.email}`);
    await expect(page.getByRole("button", { name: "Verschieben" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Absagen" })).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    const headers = ownPage(baseURL, nextAddress());
    const cancel = await request.post("/api/bookings/manage", { headers, data: { token: booked.token, action: "cancel", idempotencyKey: randomUUID() } });
    expect(cancel.status()).toBe(409);
    expect(((await cancel.json()) as { error: string }).error).toBe("cutoff");
    const move = await request.post("/api/bookings/manage", { headers, data: { token: booked.token, action: "reschedule", startsAt: hourIn(4), idempotencyKey: randomUUID() } });
    expect(move.status()).toBe(409);
    expect((await bookingByReference(booked.reference)).status).toBe("confirmed");
  });

  test("no GET on any manage address changes the booking (mail gateways open every link) @real", async ({ browser, request, baseURL }) => {
    const studio = await account();
    const booked = await book(request, baseURL, studio);
    const before = await stamp(booked.id);
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    for (const lang of ["de", "en", "ar"]) {
      const answer = await page.goto(`/${lang}/termin#${booked.token}`);
      expect(answer?.status()).toBe(200);
      expect(answer?.headers()["cache-control"]).toContain("no-store");
      expect(answer?.headers()["x-robots-tag"] ?? (await page.locator('meta[name="robots"]').getAttribute("content"))).toContain("noindex");
    }
    for (const path of [`/de/termin?token=${booked.token}`, `/de/termin?reference=${booked.reference}&code=${manageCodeFor(booked.id)}&op=cancelYes`, "/api/bookings/manage", "/api/bookings/ics"]) {
      const answer = await request.get(path);
      expect([200, 405]).toContain(answer.status());
    }
    expect(await stamp(booked.id)).toBe(before);
    await context.close();
  });

  test("“Link erneut senden” answers the same for known and unknown addresses (DG2f, DG12) @real", async ({ page, request, baseURL }) => {
    const studio = await account();
    const booked = await book(request, baseURL, studio);
    const answerFor = async (email: string) => {
      await page.goto(`/${studio.username}/termin`);
      const foot = page.locator("footer");
      await foot.getByText("Schon gebucht?").click();
      await foot.locator("#booking-link-email").fill(email);
      await foot.getByRole("button", { name: "Link erneut senden" }).click();
      const status = foot.locator("[role=status]");
      await expect(status).not.toBeEmpty();
      return (await status.innerText()).trim();
    };
    const known = await answerFor(booked.email);
    const unknown = await answerFor(`niemand-${randomUUID().slice(0, 8)}@example.org`);
    expect(known).toBe("Wenn es zu dieser Adresse eine Buchung gibt, ist der Link unterwegs.");
    expect(unknown).toBe(known);
  });

  test("light and dark follow the system; de, en and ar at 320, 360×640, 390, 768, 1024 and 1440 with axe (DG3) @real", async ({ browser, request, baseURL }) => {
    test.setTimeout(180_000);
    const studio = await account();
    const booked = await book(request, baseURL, studio);
    for (const scheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 390, height: 844 }, locale: "de-DE", timezoneId: "Europe/Berlin" });
      const page = await context.newPage();
      await openByLink(page, booked);
      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const expected = await page.evaluate((color) => {
        const probe = document.createElement("div");
        probe.style.color = color;
        document.body.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      }, tokens.semantic.canvas[scheme]);
      expect(background, scheme).toBe(expected);
      expect(await axe(page), scheme).toEqual([]);
      await context.close();
    }
    const widths: [number, number][] = [[320, 640], [360, 640], [390, 844], [768, 1024], [1024, 768], [1440, 900]];
    for (const lang of ["de", "en", "ar"]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: lang, timezoneId: "Europe/Berlin" });
      const page = await context.newPage();
      await openByLink(page, booked, lang);
      await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      await page.getByRole("button", { name: { de: "Verschieben", en: "Reschedule", ar: "غيّر الموعد" }[lang] ?? "" }).click();
      await expect(screen(page)).toHaveAttribute("data-manage-screen", "move");
      // Latin digits and the Gregorian calendar in every language.
      expect(await screen(page).innerText()).not.toMatch(/[\u0660-\u0669]/);
      for (const [width, height] of widths) {
        await page.setViewportSize({ width, height });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${lang} at ${String(width)}`).toBeLessThanOrEqual(0);
        // Every day of the move's week takes a finger's 44 px (review of B4): below 360 px the row scrolls instead.
        if (width <= 390) {
          const days = await page.locator("[data-manage-days] button").evaluateAll((buttons) => buttons.map((button) => Math.round(Math.min(button.getBoundingClientRect().width, button.getBoundingClientRect().height))));
          expect(days, `${lang} at ${String(width)}: the days' smaller side`).toHaveLength(7);
          for (const side of days) expect(side, `${lang} at ${String(width)}`).toBeGreaterThanOrEqual(44);
          // The header's languages too ("EN" alone was about 34 px wide; review of B4 and B6).
          const languages = await page.locator("header nav li > :is(a, span)").evaluateAll((items) => items.map((item) => Math.round(Math.min(item.getBoundingClientRect().width, item.getBoundingClientRect().height))));
          expect(languages, `${lang} at ${String(width)}: the languages' smaller side`).toHaveLength(3);
          for (const side of languages) expect(side, `${lang} at ${String(width)}: a language`).toBeGreaterThanOrEqual(44);
        }
        expect(await axe(page), `${lang} at ${String(width)}`).toEqual([]);
      }
      await context.close();
    }
  });
});
