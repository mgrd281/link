import { expect, test } from "@playwright/test";

/** The website's frame: the footer, the phone menu and the header's places. */
test("the footer's three groups lead to the real product", async ({ page }) => {
  await page.goto("/en");
  // The site's footer (the page in the playground's phone has its own).
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("navigation", { name: "Product" }).getByRole("link")).toHaveText(["Features", "Templates", "Portfolio", "Pricing", "Changelog"]);
  await expect(footer.getByRole("navigation", { name: "Product" }).getByRole("link", { name: "Portfolio" })).toHaveAttribute("href", "/en/portfolio");
  await expect(footer.getByRole("navigation", { name: "Product" }).getByRole("link", { name: "Features" })).toHaveAttribute("href", "/en/features");
  await expect(footer.getByRole("navigation", { name: "Product" }).getByRole("link", { name: "Pricing" })).toHaveAttribute("href", "/en/pricing");
  // The language and light, dark or Automatic stand in the last band.
  await expect(footer.getByRole("navigation", { name: "Language" }).getByRole("link")).toHaveCount(3);
  await expect(footer.getByRole("radio")).toHaveCount(3);
  // Help and contact lead to the real product only: the help pages, the questions, the editor to try, the contact.
  const resources = footer.getByRole("navigation", { name: "Help & contact" }).getByRole("link");
  await expect(resources).toHaveText(["Help", "FAQ", "Try the editor", "Contact"]);
  await expect(resources.first()).toHaveAttribute("href", "/en/help");
  await expect(resources.nth(2)).toHaveAttribute("href", "/en#try");
  await expect(footer.getByRole("navigation", { name: "About Linkyo" }).getByRole("link")).toHaveText(["About", "Security & privacy"]);
  // The design system and the prototypes stay reachable by address, but nothing here leads there.
  await expect(footer.locator('a[href*="/directions"], a[href$="/design"]')).toHaveCount(0);
  await expect(footer).not.toContainText(/prototype/i);
  await expect(footer).toContainText("Imprint");
});

test("phone menu: a full screen with the places, the language, sign-up, and logging in as a quiet line", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto("/en");
  await page.getByRole("button", { name: "Menu" }).click();
  const menu = page.locator("#mk-menu");
  await expect(menu).toBeVisible();
  // It covers the screen, like a screen in an app.
  const box = await menu.boundingBox();
  expect(box && [Math.round(box.width), Math.round(box.height)]).toEqual([390, 844]);
  // Every place says what is there; Portfolio sits between the templates and the prices.
  await expect(menu.getByRole("link", { name: /Templates/ })).toContainText("Browse them and start with one");
  await expect(menu.getByRole("navigation", { name: "Menu" }).getByRole("link")).toHaveText([/^Features/, /^Templates/, /^Portfolio/, /^Pricing/, /^Help/]);
  await expect(menu.getByRole("link", { name: /^Help/ })).toHaveAttribute("href", "/en/help");
  await expect(menu.getByRole("link", { name: /Portfolio/ })).toHaveAttribute("href", "/en/portfolio");
  // The language, written out; the current one is marked.
  await expect(menu.getByRole("link", { name: "English" })).toHaveAttribute("aria-current", "true");
  await expect(menu.getByRole("link", { name: "العربية" })).toHaveAttribute("href", "/ar");
  // Light, dark or Automatic, each big enough for a finger.
  const looks = menu.getByRole("radio");
  await expect(looks).toHaveCount(3);
  for (const size of await looks.evaluateAll((all) => all.map((look) => Math.min(look.getBoundingClientRect().width, look.getBoundingClientRect().height)))) expect(size).toBeGreaterThanOrEqual(44);
  await menu.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(menu).toBeVisible();
  // One action; logging in is there for people who already have an account.
  await expect(menu.getByRole("link", { name: "Sign up for free" })).toHaveAttribute("href", "/en/signup");
  await expect(menu.getByText("Already have an account?")).toBeVisible();
  await expect(menu.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/en/login");
  // Choosing a place opens its page, with the menu closed and the place marked.
  await menu.getByRole("link", { name: /^Pricing/ }).click();
  await page.waitForURL("**/en/pricing");
  await expect(menu).toBeHidden();
  // So does the close button, which gives the focus back to the menu button.
  await page.getByRole("button", { name: "Menu" }).click();
  await menu.getByRole("button", { name: "Close menu" }).click();
  await expect(menu).toBeHidden();
  await context.close();
});

test("the header names Portfolio between the templates and the prices, in every language", async ({ page }) => {
  const names = {
    de: ["Funktionen", "Vorlagen", "Portfolio", "Preise", "Hilfe"],
    en: ["Features", "Templates", "Portfolio", "Pricing", "Help"],
    ar: ["المزايا", "القوالب", "معرض الأعمال", "الأسعار", "المساعدة"],
  } as const;
  for (const locale of ["de", "en", "ar"] as const) {
    await page.goto(`/${locale}/templates`);
    const nav = page.getByRole("banner").getByRole("navigation").first();
    await expect(nav.getByRole("link")).toHaveText([...names[locale]]);
    await expect(nav.getByRole("link", { name: names[locale][2] })).toHaveAttribute("href", `/${locale}/portfolio`);
    // The page you are on is marked.
    await expect(nav.getByRole("link", { name: names[locale][1] })).toHaveAttribute("aria-current", "page");
  }
});
