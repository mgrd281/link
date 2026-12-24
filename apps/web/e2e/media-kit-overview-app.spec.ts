import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * The media kit's editor on phones (ADR 0095, D5): an overview of its eight parts on the first screen, each done or
 * still open; what was done when the editor opened is folded away, and its row in the overview, or an address that names
 * it, opens it. A part that is no longer done comes back and stays. On a laptop nothing folds and there is no overview:
 * the section panel is there. Demo mode; the phone's cases run in both projects, on a phone of 390 × 844 px.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const LOCALES = ["de", "en", "ar"] as const;
const STORAGE_KEY = "linkyo.demo.v1";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PHONE = { width: 390, height: 844 } as const;
/** The overview's rows after the status, in the section panel's order (`KIT_PARTS`). */
const PARTS = ["intro", "reach", "audience", "collabs", "work", "offer", "contact"] as const;

/** An introduction, an account with its number and a business e-mail: three parts done, four still open. */
const KIT = {
  intro: "Night drives and city light, filmed in Berlin.",
  email: "hello@mila-aurel.example",
  reachAsOf: "2026-11-30",
  reach: [{ id: "r1", platform: "instagram", handle: "@mila.aurel", url: "https://www.instagram.com/mila.aurel/", metric: "followers", value: 128_400 }],
};
const DONE: readonly string[] = ["intro", "reach", "contact"];

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const heading = (page: Page) => page.locator("#main h1").first();
const rows = (page: Page) => page.locator("section:has(> div > #kit-overview) li > button");
const row = (page: Page, locale: Locale, part: (typeof PARTS)[number] | "status") => rows(page).filter({ hasText: MESSAGES[locale].app.mediaKit.sections[part] });
const partHeading = (page: Page, part: string) => page.locator(`#kit-${part}`);

async function open(page: Page, locale: Locale, { kit = KIT, hash = "" }: { kit?: Record<string, unknown>; hash?: string } = {}) {
  const name = `ko-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(heading(page)).toBeVisible();
  await page.evaluate(
    ([key, mediaKit]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { blocks: unknown[]; profile: Record<string, unknown> } }> };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      site.page.profile.displayName = "Mila Aurel";
      site.page.profile.mediaKit = mediaKit;
      site.page.blocks = [];
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, kit] as const,
  );
  await page.goto(`/${locale}/app/media-kit${hash}`);
  await expect(heading(page)).toHaveText(MESSAGES[locale].app.nav.mediaKit);
  return MESSAGES[locale].app.mediaKit;
}

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

test.describe("the media kit's overview on phones", () => {
  test.use({ viewport: PHONE, hasTouch: true });

  for (const locale of LOCALES) {
    test(`${locale}: eight parts on the first screen, each done or still open, nothing cut off`, async ({ page }) => {
      const k = await open(page, locale);
      await expect(rows(page)).toHaveCount(8);
      await expect(row(page, locale, "status")).toHaveAccessibleName(`${k.sections.status} ${k.status.off}`);
      for (const part of PARTS) await expect(row(page, locale, part)).toHaveAccessibleName(`${k.sections[part]} ${DONE.includes(part) ? k.checklist.done : k.checklist.todo}`);

      // The eighth row ends above the tab bar without scrolling.
      const [last, bar] = [await rows(page).last().boundingBox(), await page.locator("[data-tabbar]").boundingBox()];
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      expect((last?.y ?? Infinity) + (last?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);

      // 320 px, the narrowest phone: words wrap, none is cut, nothing runs sideways, every row keeps its 44 px.
      await page.setViewportSize({ width: 320, height: 700 });
      const cut = await rows(page).evaluateAll((all) => all.flatMap((item) => [item, ...item.querySelectorAll("*")]).filter((node) => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent));
      expect(cut).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      for (const box of await rows(page).evaluateAll((all) => all.map((item) => item.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(44);
    });
  }

  test("a finished part is folded away; its row brings it back and leads to its heading", async ({ page }) => {
    const k = await open(page, "de");
    for (const part of PARTS) await expect(partHeading(page, part)).toBeVisible({ visible: !DONE.includes(part) });
    // Still in the document, with their ids: the fields write as they did.
    await expect(partHeading(page, "reach")).toHaveCount(1);

    await row(page, "de", "reach").click();
    await expect(partHeading(page, "reach")).toBeFocused();
    await expect(page.locator("#main [data-kit-account]")).toBeVisible();
    // In view, clear of the top bar.
    const box = await partHeading(page, "reach").boundingBox();
    expect(box?.y ?? 0).toBeGreaterThanOrEqual(64);
    expect(box?.y ?? Infinity).toBeLessThan(PHONE.height / 2);
    // Only this one.
    await expect(partHeading(page, "intro")).toBeHidden();
    await expect(partHeading(page, "contact")).toBeHidden();

    // A part still open, and the status: the same way, nothing to unfold.
    await row(page, "de", "work").click();
    await expect(partHeading(page, "work")).toBeFocused();
    await row(page, "de", "status").click();
    await expect(partHeading(page, "status")).toBeFocused();
    // The status says it once: the checklist under the switch is a laptop's.
    await expect(page.getByText(k.checklist.title)).toBeHidden();
  });

  test("an address with a part in it opens that part, and only that", async ({ page }) => {
    await open(page, "de", { hash: "#kit-reach" });
    await expect(partHeading(page, "reach")).toBeFocused();
    await expect(partHeading(page, "reach")).toBeInViewport();
    await expect(page).toHaveURL(/\/de\/app\/media-kit$/);
    await expect(partHeading(page, "intro")).toBeHidden();
  });

  test("a part finished during the visit stays open; one undone comes back and stays", async ({ page }) => {
    const k = await open(page, "en", { kit: { reach: KIT.reach, reachAsOf: KIT.reachAsOf } });
    await expect(partHeading(page, "contact")).toBeVisible();
    const email = page.getByLabel(k.contact.email, { exact: true });
    await email.fill("hello@mila-aurel.example");
    await email.press("Enter");
    // Done now, and said so, but it does not go away under the creator's hands.
    await expect(row(page, "en", "contact")).toHaveAccessibleName(`${k.sections.contact} ${k.checklist.done}`);
    await expect(email).toBeVisible();

    // The reach is folded. Its only account goes, and with it what made it done: the part stands open, and stays when
    // the account is back.
    await row(page, "en", "reach").click();
    await page.locator("#main [data-kit-account]").getByRole("button").last().click();
    await page.getByRole("menuitem", { name: k.reach.remove }).click();
    await expect(row(page, "en", "reach")).toHaveAccessibleName(`${k.sections.reach} ${k.checklist.todo}`);
    await page.locator("#main header").getByRole("button", { name: en.app.undo, exact: true }).click();
    await expect(row(page, "en", "reach")).toHaveAccessibleName(`${k.sections.reach} ${k.checklist.done}`);
    await expect(partHeading(page, "reach")).toBeVisible();
  });

  test("the footer link waits for the kit: a press does nothing while it is off, focus stays", async ({ page }) => {
    const k = await open(page, "de");
    const link = page.locator("#kit-footer-link");
    await expect(link).toHaveAttribute("aria-disabled", "true");
    await expect(link).toHaveAccessibleDescription(k.status.footerLinkOff);
    await link.focus();
    await page.keyboard.press("Space");
    await expect(link).toBeFocused();
    await expect(link).toHaveAttribute("aria-checked", "true");
    await page.locator("#kit-switch").click();
    await expect(page.locator("#kit-switch")).toHaveAttribute("aria-checked", "true");
    await expect(row(page, "de", "status")).toHaveAccessibleName(`${k.sections.status} ${k.status.on}`);
    await expect(link).not.toHaveAttribute("aria-disabled", "true");
    await link.click();
    await expect(link).toHaveAttribute("aria-checked", "false");
  });

  for (const [locale, scheme] of [["ar", "light"], ["en", "dark"]] as const) {
    test(`axe finds nothing (${locale}, ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, locale);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await expect(rows(page)).toHaveCount(8);
      expect(await axe(page)).toEqual([]);
    });
  }
});

test("on a laptop nothing folds: no overview, every part, and the checklist under the switch", async ({ page, isMobile }) => {
  test.skip(isMobile, "laptops have the section panel");
  await page.setViewportSize({ width: 1024, height: 768 });
  const k = await open(page, "de");
  await expect(page.locator("#kit-overview")).toBeHidden();
  for (const part of PARTS) await expect(partHeading(page, part)).toBeVisible();
  await expect(page.getByText(k.checklist.title)).toBeVisible();
});
