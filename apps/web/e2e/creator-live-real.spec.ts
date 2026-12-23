import { creatorTokens } from "@linkyo/tokens";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import type { Page } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };

import { bookingsOn, removeBookingAccount, seedBookingAccount, type BookingAccount } from "./bookings";
import { fromMore, toasts, visibleButton } from "./bookings-dashboard";
import { groundOf, grounds } from "./creator-ground";
import { literal, session } from "./db";
import { axe, settle } from "./matrix";
import { expect, realEnabled, signIn, test } from "./real";

/**
 * What programme phase D4 changed on a creator's own page (`/<username>`), which no sample shows, against the local
 * stack: the line that says whether the studio is open right now (ADR 0110 §7), the page that is dark in dark mode
 * (features/creator/auto-mode.ts) with its booking flow, and the typefaces the page asks for.
 *
 * Everything is written to the database before the first visit, because the page is cached for a minute; the one test
 * that changes something afterwards is about exactly that. The seeded account is open around the clock (e2e/bookings.ts),
 * and knows no public holidays (the 24th of December would say "bis 24:00", the 25th closed), so "open" needs no pinned
 * clock.
 */

test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

const WORDS = de.creator.opening;
const block = { id: "book", type: "booking", visible: true, highlight: false, title: "Termine", hours: true };
/** The look of Lou's example page (features/examples/looks.ts), and a clip with its length and a code, as she has them. */
const LOU: CreatorThemeConfig = { template: "nocturne", accent: creatorTokens.swatches.ruby, mode: "vivid", pairing: "elegant", buttonShape: "pill" };
const PARTS = [
  { id: "clip", type: "video", visible: true, highlight: false, title: "Get Ready With Me", provider: "tiktok", url: "https://www.tiktok.com/@lou/video/1", poster: { src: "none:", alt: "" }, duration: 64 },
  { id: "code", type: "link", visible: true, highlight: false, title: "Rabattcode", url: "https://example.com/code", badge: "-15 %", code: "LOU15" },
];
const accounts: BookingAccount[] = [];

test.afterEach(async () => {
  for (const account of accounts.splice(0)) await removeBookingAccount(account);
});

async function sql(script: string): Promise<void> {
  const done = await session(script);
  expect(done.code, done.messages).toBe(0);
}

async function seed(options: Parameters<typeof seedBookingAccount>[0] = {}): Promise<BookingAccount> {
  const account = await seedBookingAccount({ prefix: "cl", ...options });
  accounts.push(account);
  return account;
}

const wear = (account: BookingAccount, theme: CreatorThemeConfig) => sql(`update public.sites set theme = ${literal(JSON.stringify(theme))}::jsonb where profile_id = ${literal(account.id)};`);
/** The owner's yes to "Sind deine Buchungszeiten deine Öffnungszeiten?". */
const sayOpening = (account: BookingAccount) => sql(`update public.booking_settings set hours_are_opening = true, holiday_region = null where profile_id = ${literal(account.id)};`);

/** Auth reads its token columns as text: the ones the SQL seed leaves null become empty, so the account can sign in. */
const mayEnter = (account: BookingAccount) =>
  sql(`update auth.users set email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
  phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, '') where id = ${literal(account.id)};`);

const line = (page: Page) => page.locator("[data-opening]");
const withoutScripts = (html: string) => html.replace(/<script\b[\s\S]*?<\/script>/g, "");

test.describe("a creator's own page @real", () => {
  test("says that the studio is open right now, from its own script; the cached page holds only words that are always true @real", async ({ page, request }) => {
    test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
    const account = await seed({ blocks: [block] });
    await sayOpening(account);
    const html = await (await request.get(`/${account.username}`)).text();
    expect(html.match(/<script data-opening-script="">/g)).toHaveLength(1);
    const said = withoutScripts(html);
    expect(said).toContain(WORDS.label);
    expect(said).not.toContain(WORDS.always);
    expect(said).not.toContain("data-open=");
    expect((await page.goto(`/${account.username}`))?.status()).toBe(200);
    await expect(line(page)).toHaveText(WORDS.always);
    await expect(line(page)).toHaveAttribute("data-open", "");
  });

  test("says nothing of it without the owner's yes, and hands the days to nobody while no block shows the hours @real", async ({ page }) => {
    test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
    const silent = await seed({ blocks: [block] });
    const without = await seed({ blocks: [{ ...block, hours: false }] });
    await sayOpening(without);
    for (const account of [silent, without]) {
      expect((await page.goto(`/${account.username}`))?.status()).toBe(200);
      await expect(page.locator("[data-booking]")).toHaveCount(1);
      await expect(line(page)).toHaveCount(0);
      await expect(page.locator("[data-opening-script]")).toHaveCount(0);
    }
  });

  test("a day the owner takes off closes the page at the next visit, though a copy of it is in the cache @real", async ({ page, browser, baseURL }) => {
    test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
    const account = await seed({ blocks: [block] });
    await sayOpening(account);
    await mayEnter(account);
    const visitor = await (await browser.newContext({ baseURL: baseURL ?? "", locale: "de-DE" })).newPage();
    await visitor.goto(`/${account.username}`);
    await expect(line(visitor)).toHaveText(WORDS.always);

    await signIn(page, account.email, "/de/app/bookings");
    // Not ready(page, "overview"): this account has no booking, so there is no agenda to wait for.
    await expect(page.locator("[data-bookings-overview]")).toBeVisible();
    await expect(page.locator("[data-bookings-place] [aria-busy]")).toHaveCount(0);
    await fromMore(page, "Abwesenheit eintragen");
    const sheet = page.getByRole("dialog", { name: "Abwesenheit eintragen" });
    const day = (ahead: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date(Date.now() + ahead * 86_400_000));
    await sheet.getByLabel("Von", { exact: true }).fill(day(0));
    await sheet.getByLabel("Bis", { exact: true }).fill(day(1));
    const dropped = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account/revalidate");
    await visibleButton(sheet, "Eintragen").click();
    await expect(toasts(page).filter({ hasText: "Abwesenheit eingetragen" })).toBeVisible();
    expect((await dropped).status()).toBe(200);

    await visitor.reload();
    await expect(line(visitor)).toHaveText(/^Öffnet \S+ 00:00$/);
    await expect(line(visitor)).not.toHaveAttribute("data-open");
    await visitor.context().close();
  });

  test("is dark in dark mode, and so is its booking flow; axe 0 in both @real", async ({ page }) => {
    test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
    const account = await seed({ blocks: [block] });
    await wear(account, { template: "daylight", mode: "auto" });
    for (const address of [`/${account.username}`, `/${account.username}/termin`]) {
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        expect((await page.goto(address))?.status()).toBe(200);
        const expected = groundOf({ template: "daylight" }, scheme);
        const state = await grounds(page);
        // The booking flow's document has Linkyo's quiet ground of its own (app/b/[key]/layout.tsx) behind the creator's frame:
        // seen only where the page is pulled past its end. What the visitor reads stands on the creator's.
        const roots = state.roots.filter((root) => root.tag !== "body");
        expect(roots.length, address).toBeGreaterThan(0);
        expect(roots.map((root) => root.palette), `${address} ${scheme}`).toEqual(roots.map(() => expected));
        if (!address.endsWith("/termin")) expect(state.html, `${address} ${scheme}`).toBe(expected);
        await settle(page);
        expect(await axe(page), `${address} ${scheme}`).toEqual([]);
      }
    }
  });

  test("asks for the faces of its own look alone: Lou's page, no Geist, at most 120,000 bytes @real", async ({ page }) => {
    const account = await seed({ blocks: PARTS });
    await wear(account, LOU);
    const fonts = new Map<string, Promise<number>>();
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());
      if (pathname.endsWith(".woff2")) fonts.set(pathname.split("/").at(-1) ?? "", response.body().then((body) => body.length));
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/${account.username}`);
    await page.waitForLoadState("networkidle");
    // To the end: a part that is laid out late may bring a face with it.
    await page.evaluate(async () => {
      for (let top = 0; top < document.documentElement.scrollHeight; top += window.innerHeight) {
        window.scrollTo(0, top);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      }
    });
    await page.waitForLoadState("networkidle");
    // What used to be set in Geist Mono is on the page.
    await expect(page.getByText("1:04").first()).toBeAttached();
    await expect(page.getByText("LOU15").first()).toBeAttached();
    const names = [...fonts.keys()].sort();
    expect(names.filter((name) => /geist/i.test(name))).toEqual([]);
    expect(names.some((name) => /playfair/i.test(name)), names.join(", ")).toBe(true);
    const sizes = await Promise.all(fonts.values());
    test.info().annotations.push({ type: "fonts", description: `${names.join(", ")}: ${sizes.join(" + ")}` });
    expect(sizes.reduce((sum, size) => sum + size, 0), names.join(", ")).toBeLessThanOrEqual(120_000);
  });
});
