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

/** A page the team prepares, made in the list's dialog: the app leads to its editor by itself, without a new document. */
async function newPage(page: Page, locale: keyof typeof MESSAGES): Promise<string> {
  const t = MESSAGES[locale].admin.creators;
  const slug = `tabs-${Date.now().toString(36)}`;
  await page.goto(`/${locale}/admin/creators`);
  await page.getByRole("button", { name: t.new }).first().click();
  await page.locator("#new-name").fill("Tabs");
  await page.locator("#new-username").fill(slug);
  await page.getByRole("button", { name: t.create.submit }).click();
  await page.waitForURL(`**/admin/creators/${slug}`);
  return slug;
}

for (const locale of ["de", "ar"] as const) {
  test(`the console's panel switches are tabs with their panels (${locale})`, async ({ page, isMobile }) => {
    const t = MESSAGES[locale].admin;
    await page.setViewportSize({ width: 320, height: 800 });
    await team(page, locale);
    // A page the team prepares: only its editor has the switch.
    const slug = await newPage(page, locale);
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
      // A panel may hold tabs of its own (a prepared page's design editor): the strip's is the outermost one. The other
      // tabs' panels are empty and hidden.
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

  test(`a prepared page opens at its top, from the dialog that made it and from the list (${locale})`, async ({ page }) => {
    await team(page, locale);
    const slug = await newPage(page, locale);
    // Next.js scrolls after a change of page; by the time the network is quiet it has.
    const opensAtItsTop = async (from: string) => {
      await expect(page.locator("main h1").first(), from).toBeAttached();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(300);
      const { scrolled, title, bar } = await page.evaluate(() => ({
        scrolled: scrollY,
        title: document.querySelector("main h1")?.getBoundingClientRect().top ?? -1,
        bar: document.querySelector("[data-editor-header]")?.getBoundingClientRect().bottom ?? Infinity,
      }));
      expect(scrolled, from).toBe(0);
      expect(title, `${from}: the title under the bar`).toBeGreaterThanOrEqual(bar);
    };
    await opensAtItsTop("from the dialog");
    await page.goto(`/${locale}/admin/creators`);
    await page.locator(`main a[href$="/admin/creators/${slug}"]`).first().click();
    await page.waitForURL(`**/admin/creators/${slug}`);
    await opensAtItsTop("from the list");
    // The bar stays with the page to its end.
    const top = () => page.locator("[data-editor-header]").evaluate((bar) => bar.getBoundingClientRect().top);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const stuck = (page.viewportSize()?.width ?? 0) >= 1024 ? 0 : 64;
    await expect.poll(async () => Math.round(await top())).toBe(stuck);
  });

  test(`letters at twice their size stay inside their tab (${locale})`, async ({ page }) => {
    await team(page, locale);
    const slug = await newPage(page, locale);
    for (const path of [`/${locale}/admin/reports`, `/${locale}/admin/referrals`, `/${locale}/admin/creators/${slug}`]) {
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(path);
        const strip = page.getByRole("tablist").first();
        await expect(strip, path).toBeVisible();
        await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
        const tabs = await strip.getByRole("tab").evaluateAll((all) =>
          all.map((tab) => {
            const words = document.createRange();
            words.selectNodeContents(tab);
            const [box, text] = [tab.getBoundingClientRect(), words.getBoundingClientRect()];
            return { name: tab.textContent, over: Math.max(box.left - text.left, text.right - box.right) };
          }),
        );
        expect(tabs.length, path).toBeGreaterThan(1);
        for (const { name, over } of tabs) expect(over, `${path} at ${String(width)} px: "${name}" leaves its tab`).toBeLessThanOrEqual(0);
        // The strip scrolls inside itself; it does not make the page wider.
        const edges = await strip.evaluate((box) => [box.getBoundingClientRect().left, box.getBoundingClientRect().right]);
        expect(edges[0], `${path} at ${String(width)} px: the strip's left`).toBeGreaterThanOrEqual(0);
        expect(edges[1], `${path} at ${String(width)} px: the strip's right`).toBeLessThanOrEqual(width);
        // What does not fit is reached with the keyboard, both ways: the focused tab shows whole, or fills the strip.
        await strip.getByRole("tab").first().focus();
        for (const [key, tab] of [["End", strip.getByRole("tab").last()], ["Home", strip.getByRole("tab").first()]] as const) {
          await page.keyboard.press(key);
          await expect(tab, path).toBeFocused();
          const hidden = tab.evaluate((element) => {
            const [box, around] = [element.getBoundingClientRect(), (element.parentElement ?? element).getBoundingClientRect()];
            return Math.min(box.width, around.width) - (Math.min(box.right, around.right) - Math.max(box.left, around.left));
          });
          expect(await hidden, `${path} at ${String(width)} px: ${key} leaves a part of the tab hidden`).toBeLessThanOrEqual(1);
        }
      }
    }
  });
}
