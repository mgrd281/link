import { tokens } from "@linkyo/tokens";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };
import { enterDemoCode } from "./auth";

/**
 * Light, dark and Automatic (ADR 0127, D2.5): one switch with the same three choices on the website and in Settings,
 * and the browser's own bars (`theme-color`) in the look the page wears, in every tab and after Back.
 * What a browser shows is the first `theme-color` meta whose `media` matches (HTML, "theme-color"), so that is read.
 */
const KEY = "ly-theme";
const s = tokens.semantic;

const barColour = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].find((meta) => !meta.media || matchMedia(meta.media).matches)?.content.toUpperCase());
const pairSize = (page: Page) => page.locator('meta[name="theme-color"]').count();
const store = (page: Page, value: "light" | "dark") => page.addInitScript(([key, look]) => localStorage.setItem(key, look), [KEY, value] as const);

const MESSAGES = { de, en, ar } as const;

test.use({ colorScheme: "light" });

for (const locale of ["de", "en", "ar"] as const) {
  test(`the website's footer offers three looks and starts on Automatic (${locale})`, async ({ page, isMobile }) => {
    const words = MESSAGES[locale].common.theme;
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`/${locale}`);
    const group = page.locator("footer").getByRole("radiogroup", { name: words.label });
    const choice = (name: string) => group.getByRole("radio", { name, exact: true });
    await expect(choice(words.system)).toBeChecked();
    await expect(group.getByRole("radio")).toHaveCount(3);
    if (isMobile) {
      for (const radio of await group.getByRole("radio").all()) {
        const box = await radio.boundingBox();
        expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    await choice(words.dark).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => barColour(page)).toBe(s.canvas.dark.toUpperCase());
    // The next document and a page reached through a link of the app's router keep both.
    await page.reload();
    await expect(choice(words.dark)).toBeChecked();
    expect(await barColour(page)).toBe(s.canvas.dark.toUpperCase());
    const start = page.url();
    await page.locator("footer").getByRole("link", { name: MESSAGES[locale].marketing.footer.contact, exact: true }).click();
    await expect(page).not.toHaveURL(start);
    await expect.poll(() => barColour(page)).toBe(s.canvas.dark.toUpperCase());
    expect(await pairSize(page)).toBe(2);

    // Automatic hands both back to the device, and follows it when it changes.
    await choice(words.system).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
    await expect.poll(() => barColour(page)).toBe(s.canvas.light.toUpperCase());
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => barColour(page)).toBe(s.canvas.dark.toUpperCase());
    await expect(choice(words.system)).toBeChecked();
  });
}

test("a choice made in another tab, or while this page waited in the browser's memory, is there at once", async ({ page, context }) => {
  await page.goto("/de");
  const other = await context.newPage();
  await other.goto("/de/templates");
  await page.locator("footer").getByRole("radio", { name: "Dunkel", exact: true }).click();
  await expect(other.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(other.locator("footer").getByRole("radio", { name: "Dunkel", exact: true })).toBeChecked();
  expect(await barColour(other)).toBe(s.canvas.dark.toUpperCase());
  // Playwright's browser keeps no page in memory, so the event of such a return is sent by hand. The value is written
  // in the page itself, for which no `storage` event comes.
  await other.evaluate((key) => {
    localStorage.setItem(key, "light");
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  }, KEY);
  await expect(other.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(other.locator("footer").getByRole("radio", { name: "Hell", exact: true })).toBeChecked();
});

for (const [blocked, block] of [
  ["cannot be read", () => Object.defineProperty(window, "localStorage", { get: () => { throw new DOMException("blocked", "SecurityError"); } })],
  ["takes nothing new", () => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; }],
] as const) {
  test(`the switch shows what the page wears where the browser's storage ${blocked}, and hands it back`, async ({ page }) => {
    await page.addInitScript(block);
    await page.goto("/de");
    const html = page.locator("html");
    const choice = (name: string) => page.locator("footer").getByRole("radio", { name, exact: true });
    await expect(choice("Automatisch")).toBeChecked();
    for (const [name, look] of [["Dunkel", "dark"], ["Hell", "light"], ["Dunkel", "dark"]] as const) {
      await choice(name).click();
      await expect(html).toHaveAttribute("data-theme", look);
      await expect(choice(name)).toBeChecked();
    }
    await choice("Automatisch").click();
    await expect(html).not.toHaveAttribute("data-theme");
    await expect(choice("Automatisch")).toBeChecked();
    await expect.poll(() => barColour(page)).toBe(s.canvas.light.toUpperCase());
  });
}

// Next.js answers these with an empty document that React fills in the browser, and React does not run the scripts it
// creates there: an unknown example, a missing project or media kit of an example (pages of their own), a team address
// without payments.
for (const path of ["/de/p/unbekannt", "/de/p/ronja-feldkamp/unbekannt", "/de/p/ronja-feldkamp/media-kit", "/de/admin/orders"]) {
  test(`${path} wears the chosen look although the server sent no page, and hands it on`, async ({ page, context }) => {
    test.skip(path === "/de/admin/orders" && (Boolean(process.env.E2E_SUPABASE) || process.env.E2E_STUB === "1"), "With payments on, the order list exists.");
    await page.goto("/de");
    await page.evaluate((key) => localStorage.setItem(key, "dark"), KEY);
    expect((await page.goto(path))?.status()).toBe(404);
    const html = page.locator("html");
    await expect(page.locator("main h1")).toBeVisible();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => barColour(page)).toBe(s.canvas.dark.toUpperCase());

    // Another tab's choice reaches it as any other page.
    const other = await context.newPage();
    await other.goto("/de");
    await other.locator("footer").getByRole("radio", { name: "Automatisch", exact: true }).click();
    await expect(html).not.toHaveAttribute("data-theme");
    await other.locator("footer").getByRole("radio", { name: "Dunkel", exact: true }).click();
    await expect(html).toHaveAttribute("data-theme", "dark");

    // The way home stays in this document: the website keeps the look and its switch says so.
    const home = page.getByRole("main").getByRole("link", { name: "Zur Startseite", exact: true });
    if ((await home.count()) === 0) return;
    await home.click();
    await page.waitForURL(/\/de$/);
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("footer").getByRole("radio", { name: "Dunkel", exact: true })).toBeChecked();
    await expect.poll(() => barColour(page)).toBe(s.canvas.dark.toUpperCase());
  });
}

test("a creator page keeps its own colour in the bars, whatever the visitor chose for the website", async ({ page }) => {
  await page.goto("/de/p/ronja-feldkamp");
  const own = await barColour(page);
  expect(own).toBeTruthy();
  await store(page, "dark");
  await page.reload();
  expect(await barColour(page)).toBe(own);
});

test("the dashboard's bars follow the choice, and its view of the page takes the page's colour in dark too", async ({ page }) => {
  await store(page, "dark");
  const name = `bars-${Date.now().toString(36)}`;
  await page.goto(`/en/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(`linkyo.app/${name}`)).toBeVisible();
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL("**/en/app/welcome");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.waitForURL("**/en/app");
  const shell = s.canvasMuted.console.dark.toUpperCase();
  await expect.poll(() => barColour(page)).toBe(shell);

  await page.goto("/en/app/preview");
  // The document arrives with the website's pair; the screen adds its own colour in front once it is there, and paints
  // the page's own ground.
  await expect.poll(() => pairSize(page)).toBe(3);
  await expect.poll(() => page.evaluate(() => document.documentElement.style.backgroundColor)).not.toBe("");
  expect(await barColour(page)).not.toBe(shell);
  const [bar, ground] = await page.evaluate(() => {
    const probe = document.createElement("i");
    probe.style.backgroundColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content ?? "";
    return [probe.style.backgroundColor, document.documentElement.style.backgroundColor];
  });
  expect(bar).toBe(ground);
  await page.goBack();
  await expect.poll(() => barColour(page)).toBe(shell);
});
