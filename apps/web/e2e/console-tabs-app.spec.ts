import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import { enterDemoCode } from "./auth";

/**
 * What switches the whole content below it is `Tabs` (ADR 0127, D2.3): one customer, reports, referrals and a prepared
 * page, on the narrowest phone, in German and Arabic. Orders are the fifth and need payments (e2e/orders-app.spec.ts).
 * SA-4: the open tab is known without colour.
 */
const TEAM_CODE = "linkyo-team-4827";
const MESSAGES = { de, ar } as const;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.use({ reducedMotion: "reduce" });

async function team(page: Page, locale: keyof typeof MESSAGES) {
  const name = `tabs-${Date.now().toString(36)}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.goto(`/${locale}/admin`);
  await page.locator("#team-code").fill(TEAM_CODE);
  await page.locator("form button[type=submit]").click();
  await expect(page.locator("main [data-kpis]")).toBeVisible();
}

for (const locale of ["de", "ar"] as const) {
  test(`the console's panel switches are tabs with their panels (${locale})`, async ({ page, isMobile }) => {
    const t = MESSAGES[locale].admin;
    await page.setViewportSize({ width: 320, height: 800 });
    await team(page, locale);
    // A page the team prepares: only its editor has the switch.
    const slug = `tabs-${Date.now().toString(36)}`;
    await page.goto(`/${locale}/admin/creators`);
    await page.getByRole("button", { name: t.creators.new }).first().click();
    await page.locator("#new-name").fill("Tabs");
    await page.locator("#new-username").fill(slug);
    await page.getByRole("button", { name: t.creators.create.submit }).click();
    await page.waitForURL(`**/admin/creators/${slug}`);
    await page.goto(`/${locale}/admin/customers`);
    const customer = await page.locator('a[href*="/admin/customers/cus_"]').first().getAttribute("href");
    const screens = [
      { path: customer ?? "", label: t.customer.tabs.label },
      { path: `/${locale}/admin/reports`, label: t.reports.title },
      { path: `/${locale}/admin/referrals`, label: t.referrals.title },
      { path: `/${locale}/admin/creators/${slug}`, label: t.creator.tabsLabel },
    ];
    for (const { path, label } of screens) {
      await page.goto(path);
      const strip = page.getByRole("tablist", { name: label, exact: true });
      const tabs = strip.getByRole("tab");
      await expect(strip, path).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
      if (isMobile) for (const tab of await tabs.all()) expect((await tab.boundingBox())?.height ?? 0, path).toBeGreaterThanOrEqual(44);

      // The arrow keys follow the page's direction; the panel is named by its tab and is the only one.
      await tabs.first().focus();
      await page.keyboard.press(locale === "ar" ? "ArrowLeft" : "ArrowRight");
      await expect(tabs.nth(1), path).toBeFocused();
      await expect(tabs.nth(1), path).toHaveAttribute("aria-selected", "true");
      // A panel may hold tabs of its own (a prepared page's design editor): the strip's is the outermost one shown.
      const panel = page.locator("[role=tabpanel]:not([hidden]):not([role=tabpanel] [role=tabpanel])");
      await expect(panel, path).toHaveCount(1);
      await expect(panel, path).toHaveAttribute("aria-labelledby", (await tabs.nth(1).getAttribute("id")) ?? "");
      expect(await panel.evaluate((element) => element.getAnimations().length), `${path} moves with reduced motion`).toBe(0);
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG).include("main").analyze();
      expect(violations.map((v) => `${path} ${v.id}: ${v.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);

      await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
      const outlines = await tabs.evaluateAll((all) => all.map((tab) => [tab.getAttribute("aria-selected"), getComputedStyle(tab).outlineStyle] as const));
      // The focused tab is the open one, so any outline marks it.
      for (const [selected, outline] of outlines) expect(outline === "none", `${path}, selected=${String(selected)}`).toBe(selected !== "true");
      await page.emulateMedia({ forcedColors: "none", reducedMotion: "reduce" });
    }
  });
}
