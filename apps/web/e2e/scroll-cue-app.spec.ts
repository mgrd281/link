import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { largeText } from "./admin-bookings";
import { enterDemoCode } from "./auth";

/**
 * A row that scrolls sideways says so (components/scroll-cue.ts): it fades at the edge that hides more, and only there.
 * Here the looks of the home page's try-out, one row on a phone. The team area's weekly table is checked in
 * admin-phone-app.spec.ts, behind its sign-in. The dashboard's numbers per day are the last test.
 */

/** The row of looks. Choosing the tab also ends the try-out's own demo. */
async function looks(page: Page, locale: string): Promise<Locator> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/${locale}`);
  const tryOut = page.locator("#try");
  await tryOut.evaluate((section) => {
    section.scrollIntoView({ block: "center", behavior: "instant" });
  });
  const tab = tryOut.getByRole("tab").nth(2);
  await expect(async () => {
    await tab.click({ timeout: 1000 });
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1000 });
  }).toPass();
  const row = tryOut.locator(".scroll-cue:visible");
  await expect(row).toHaveCount(1);
  await row.evaluate((element) => {
    element.scrollTo({ left: 0, behavior: "instant" });
  });
  await expect(row).toHaveAttribute("data-more", /end$/u);
  return row;
}

const mask = (row: Locator) => row.evaluate((element) => getComputedStyle(element).maskImage);

for (const locale of ["de", "en", "ar"] as const) {
  test(`/${locale}: the looks fade at the edge that hides more, also after a swipe`, async ({ page }) => {
    const row = await looks(page, locale);
    expect(await mask(row)).toContain("gradient");
    await row.evaluate((element) => {
      element.scrollTo({ left: (document.documentElement.dir === "rtl" ? -1 : 1) * element.scrollWidth, behavior: "instant" });
    });
    await expect(row).toHaveAttribute("data-more", /^start/u);
  });
}

test("in forced colours nothing fades", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  expect(await mask(await looks(page, "de"))).toBe("none");
});

for (const [locale, m] of [["de", de], ["ar", ar]] as const) {
  test(`/${locale}: the numbers per day scroll inside their card where they are too wide for it, and fade at the edge that hides more`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    const name = `cue-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    await page.goto(`/${locale}/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL(`**/${locale}/app/welcome`);
    await page.getByRole("button", { name: m.app.welcome.skip, exact: true }).click();
    await page.waitForURL(`**/${locale}/app`);
    await page.goto(`/${locale}/app/analytics`);
    await page.getByRole("button", { name: m.ui.chartTable.show, exact: true }).click();
    const table = page.getByRole("region", { name: m.app.analytics.dailyTable, exact: true });
    // The demo counts no visitors: all three columns are there, and nothing fades.
    await expect(table).toBeVisible();
    await expect(table).not.toHaveAttribute("data-more", /./u);
    await largeText(page);
    await expect(table).toHaveAttribute("data-more", "end");
    expect(await mask(table)).toContain("gradient");
    // The frame stays in the card it stands in, and scrolls there.
    const room = await table.evaluate((element) => {
      const [frame, figure] = [element.getBoundingClientRect(), element.closest("figure")?.getBoundingClientRect()];
      return { scrolls: element.scrollWidth > element.clientWidth, start: frame.left - (figure?.left ?? 0), end: (figure?.right ?? 0) - frame.right };
    });
    expect(room.scrolls).toBe(true);
    expect(Math.min(room.start, room.end), JSON.stringify(room)).toBeGreaterThanOrEqual(-0.5);
    await table.evaluate((element) => {
      element.scrollTo({ left: (document.documentElement.dir === "rtl" ? -1 : 1) * element.scrollWidth, behavior: "instant" });
    });
    await expect(table).toHaveAttribute("data-more", "start");
  });
}
