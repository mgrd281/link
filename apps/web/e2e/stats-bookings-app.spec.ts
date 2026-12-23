import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { bookingsOn, seedBookingAccount } from "./bookings";
import { literal, session } from "./db";
import { createRealAccount, realEnabled, seedPage, signIn, test, uniqueName } from "./real";

/**
 * Bookings in the dashboard's numbers (D5 4.8, ADR 0110 §21): a click on the page's booking button has its name on Home
 * and in Stats, and Stats has the panel "Buchungen", with bookings on only. The numbers themselves are checked in
 * features/app/bookings/demo-client.test.ts and in supabase/tests.
 */

const MESSAGES = { de, ar } as const;
const DAY_MS = 86_400_000;
const panel = (page: Page) => page.locator("main section:has(#booking-stats-title)");

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

async function signedIn(page: Page, locale: keyof typeof MESSAGES) {
  const name = `st-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip, exact: true }).click();
  await page.waitForURL(`**/${locale}/app`);
}

async function axeBoth(page: Page) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => undefined))));
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`), scheme).toEqual([]);
  }
}

test.describe("Stats of a demo account", () => {
  test.skip(realEnabled, "Demo mode.");

  for (const locale of ["de", "ar"] as const) {
    test(`the panel "Buchungen" is there with bookings on, and only then (${locale})`, async ({ page }) => {
      test.setTimeout(120_000);
      const words = MESSAGES[locale].app;
      await signedIn(page, locale);
      await page.goto(`/${locale}/app/analytics`);
      await expect(page.locator("#devices-title")).toBeVisible();
      if (!bookingsOn) {
        await page.waitForLoadState("networkidle");
        await expect(panel(page)).toHaveCount(0);
        expect(await page.locator("main").innerText()).not.toMatch({ de: /Buchung|Termin/, ar: /حجز|موعد/ }[locale]);
        return;
      }
      await expect(panel(page).getByRole("heading")).toHaveText(words.bookings.stats.title);
      // The sample's page has no booking button, so no line about its clicks; the other three have a whole number each.
      await expect(panel(page).locator("dt")).toHaveText([words.bookings.stats.booked, words.bookings.stats.confirmed, words.bookings.stats.cancelled]);
      for (const text of await panel(page).locator("dd").allInnerTexts()) expect(text).toMatch(/^\d+$/);
      expect(Number(await panel(page).locator("dd").first().innerText())).toBeGreaterThan(0);
      // Last of the lists, so that its late arrival moves none of them.
      const [devices, own] = [await page.locator("main section:has(#devices-title)").boundingBox(), await panel(page).boundingBox()];
      expect(own?.y ?? 0).toBeGreaterThan(devices?.y ?? 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await axeBoth(page);
    });
  }
});

test.describe("with real accounts @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack.");

  /** The owner's numbers, with a click on the page's booking button and one on a block that is gone. */
  async function answerStats(page: Page) {
    await page.route("**/api/collect?days=*", async (route) => {
      const day = (back: number) => new Date(Date.now() - back * DAY_MS).toISOString().slice(0, 10);
      const range = Number(new URL(route.request().url()).searchParams.get("days"));
      await route.fulfill({
        json: {
          counting: true,
          from: day(range - 1),
          to: day(0),
          since: day(40),
          days: [{ day: day(0), views: 20, visitors: 12, clicks: 7 }],
          previous: { views: 5, visitors: 4, clicks: 1 },
          blocks: [
            { key: "booking-action", count: 5 },
            { key: "gone-long-ago", count: 2 },
          ],
          referrers: [{ key: "direct", count: 20 }],
          countries: [{ key: "DE", count: 20 }],
          devices: [{ key: "mobile", count: 20 }],
        },
      });
    });
  }

  test("a click on the booking button is \"Termin buchen\" on Home and in Stats, never a removed block @real", async ({ page, isMobile }) => {
    const { username, email } = uniqueName("clicked");
    // A page worth sharing: Home counts nothing for an empty one.
    const link = (id: string, title: string) => ({ id, type: "link" as const, title, url: `https://example.com/${id}`, visible: true, highlight: false });
    const blocks = [link("first", "Erster Link"), link("second", "Zweiter Link"), link("third", "Dritter Link")];
    const profile = { displayName: "Mira Okafor", bio: "Keramik, von Hand gemacht.", avatar: { src: "sample:mila-avatar", alt: "" } };
    await createRealAccount({ username, email, locale: "de", onboarded: true, page: seedPage(username, "de", profile, blocks) });
    await answerStats(page);
    await signIn(page, email, "/de/app/analytics");
    const top = page.locator("main section:has(#top-links-title)");
    await expect(top).toContainText(de.booking.action.title);
    // The one that is really gone keeps its words.
    await expect(top.getByText(de.app.analytics.removedBlock, { exact: true })).toHaveCount(1);

    await page.goto("/de/app");
    const week = page.locator("main section:has(#stats-title)");
    await expect(week).toBeVisible();
    // Home names the most clicked blocks where its columns are wide.
    if (isMobile) return;
    await expect(week).toContainText(de.booking.action.title);
  });

  test("the panel reads the owner's bookings, and is not there when they cannot be read @real", async ({ page }) => {
    test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");
    const account = await seedBookingAccount({ prefix: "stats" });
    // Written in SQL, the settings are at revision 0, "never set up"; the dashboard's own saves count from 1.
    expect((await session(`update public.booking_settings set revision = 1 where profile_id = ${literal(account.id)};`)).code).toBe(0);
    await answerStats(page);
    await signIn(page, account.email, "/de/app/analytics");
    await expect(panel(page).locator("dt")).toHaveText([de.app.bookings.stats.clicks, de.app.bookings.stats.booked, de.app.bookings.stats.confirmed, de.app.bookings.stats.cancelled]);
    await expect(panel(page).locator("dd")).toHaveText(["5", "0", "0", "0"]);

    let refused = 0;
    await page.route("**/rest/v1/rpc/my_booking_stats", async (route) => {
      refused += 1;
      await route.fulfill({ status: 500, json: { code: "XX000", message: "down", details: null, hint: null } });
    });
    await page.reload();
    await expect(page.locator("#devices-title")).toBeVisible();
    await expect.poll(() => refused).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    await expect(panel(page)).toHaveCount(0);
  });
});
