import { expect, test } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

/** Header, menu and footer lead to the website's pages. Runs on the laptop and the phone project. */
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test.describe("the way there: header, menu and footer", () => {
  test("the footer leads to the six site pages", async ({ page }) => {
    await page.goto("/en");
    const footer = page.getByRole("contentinfo");
    for (const [name, href] of [
      [en.marketing.footer.help, "/en/help"],
      [en.marketing.footer.contact, "/en/contact"],
      [en.marketing.footer.features, "/en/features"],
      [en.marketing.footer.about, "/en/about"],
      [en.marketing.footer.changelog, "/en/changelog"],
      [en.marketing.footer.security, "/en/security"],
    ] as const) {
      await expect(footer.getByRole("link", { name, exact: true }), name).toHaveAttribute("href", href);
    }
  });

  test("the phone menu leads to Features and Help, each glyph from the registry", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto("/de");
    await page.getByRole("button", { name: de.marketing.nav.menu }).click();
    const menu = page.locator("#mk-menu");
    await expect(menu.getByRole("link", { name: new RegExp(`^${de.marketing.nav.features}`) })).toHaveAttribute("href", "/de/funktionen");
    await expect(menu.getByRole("link", { name: new RegExp(`^${de.marketing.nav.help}`) })).toHaveAttribute("href", "/de/hilfe");
    // Lucide marks each glyph with its name: the registry's blocks, layout-template, folder-kanban, tag and circle-question-mark.
    const glyphs = await menu.locator("nav svg").evaluateAll((svgs) => svgs.map((svg) => svg.getAttribute("class") ?? ""));
    expect(glyphs.filter((name) => /lucide-(blocks|layout-template|folder-kanban|tag|circle-question-mark)\b/.test(name))).toHaveLength(5);
    await context.close();
  });
});
