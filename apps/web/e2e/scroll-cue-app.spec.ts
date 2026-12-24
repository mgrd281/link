import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * A row that scrolls sideways says so (components/scroll-cue.ts): it fades at the edge that hides more, and only there.
 * Here the looks of the home page's try-out, one row on a phone. The team area's weekly table is checked in
 * admin-phone-app.spec.ts, behind its sign-in.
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
