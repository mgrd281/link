import AxeBuilder from "@axe-core/playwright";
import { tokens } from "@linkyo/tokens";
import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * The media kit's editor (ADR 0095, P6) in the demo: its place in the rail and in ⌘K, the switch gated by what
 * brands need, an account typed as people write numbers, the business e-mail, the preview beside it in the page's
 * own language, ⌘Z, "Update numbers", Arabic, axe in light and dark, the console's colours, and the owner's full
 * view on a dark template with its paper palette. The Home and Settings doors follow with P7.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const STORAGE_KEY = "linkyo.demo.v1";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const s = tokens.semantic;

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const heading = (page: Page) => page.locator("#main h1").first();

async function signedIn(page: Page, locale: Locale = "en") {
  const name = `mk-${unique()}`;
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
  return MESSAGES[locale];
}

interface Seed {
  /** The page's own language (the kit speaks it). */
  pageLocale?: Locale;
  kit?: Record<string, unknown>;
  email?: boolean;
  template?: string;
}

/** Writes a page with social profiles (and an e-mail link) and, optionally, a kit straight into the demo's storage. */
async function seed(page: Page, { pageLocale = "en", kit, email = true, template }: Seed = {}) {
  await page.evaluate(
    ([key, options]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as {
        session: { accountId: string };
        sites: Record<string, { theme: Record<string, unknown>; page: { blocks: unknown[]; profile: Record<string, unknown> } }>;
      };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      const block = (id: string, extra: Record<string, unknown>) => ({ id, visible: true, highlight: false, ...extra });
      site.page.profile.displayName = "Mila Aurel";
      site.page.profile.locale = options.pageLocale;
      site.page.blocks = [
        block("s-1", {
          type: "socials",
          items: [
            { platform: "instagram", url: "https://www.instagram.com/mila.aurel/" },
            { platform: "tiktok", url: "https://www.tiktok.com/@mila.aurel" },
          ],
        }),
        block("l-1", { type: "link", title: "Booking", url: "https://example.com/booking" }),
        ...(options.email ? [block("l-2", { type: "link", title: "E-Mail", url: "mailto:hello@mila-aurel.example" })] : []),
      ];
      if (options.kit) site.page.profile.mediaKit = options.kit;
      if (options.template) site.theme = { template: options.template };
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, { pageLocale, kit, email, template }] as const,
  );
  await page.reload();
  await expect(heading(page)).toBeVisible();
}

/** The kit as the demo stored it. */
const storedKit = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { profile: { mediaKit?: Record<string, unknown> } } }> };
    return db.sites[db.session.accountId]?.page.profile.mediaKit;
  }, STORAGE_KEY);

const TWO_ACCOUNTS = {
  reachAsOf: "2026-01-15",
  reach: [
    { id: "r1", platform: "instagram", handle: "@mila.aurel", url: "https://www.instagram.com/mila.aurel/", metric: "followers", value: 128_400 },
    { id: "r2", platform: "tiktok", handle: "@mila.aurel", url: "https://www.tiktok.com/@mila.aurel", metric: "followers", value: 83_117 },
  ],
};

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

const kitSwitch = (page: Page, locale: Locale = "en") => page.getByRole("switch", { name: MESSAGES[locale].app.mediaKit.status.switch });
const accounts = (page: Page) => page.locator("#main [data-kit-account]");
/** The kit as the screen shows it: the aside on wide screens, the preview button's dialog on smaller ones. */
async function preview(page: Page, isMobile: boolean, locale: Locale = "en"): Promise<Locator> {
  const label = MESSAGES[locale].app.mediaKit.preview.label;
  if (!isMobile) return page.getByRole("complementary", { name: label }).locator("[data-kit-preview]");
  await page.locator("#main header").getByRole("button", { name: MESSAGES[locale].app.preview.show }).click();
  return page.getByRole("dialog", { name: label }).locator("[data-kit-preview]");
}
/** "15 January 2026" as the kit writes a day in English (en-GB, Berlin). */
const longDate = (day: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", day: "numeric", month: "long", year: "numeric" }).format(day);

/** "#1C1C1F" → "rgb(28, 28, 31)", as getComputedStyle reports it. */
const rgb = (hex: string) => {
  const n = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
  return `rgb(${String(n(1))}, ${String(n(3))}, ${String(n(5))})`;
};

test.describe("the media kit's editor (ADR 0095)", () => {
  test("1. opens from the rail on laptops and from ⌘K on phones, as a pushed screen", async ({ page, isMobile }) => {
    const m = await signedIn(page);
    if (isMobile) {
      // Phones have no rail: the top bar's search opens the palette, which knows the kit by its words.
      await page.getByRole("button", { name: m.app.palette.open }).click();
      await page.getByRole("combobox", { name: m.app.palette.label }).fill("brands");
      await page.getByRole("option", { name: m.app.nav.mediaKit }).click();
    } else {
      await page.getByRole("navigation", { name: m.app.nav.label }).getByRole("link", { name: m.app.nav.mediaKit }).click();
    }
    await page.waitForURL("**/en/app/media-kit");
    await expect(heading(page)).toHaveText(m.app.nav.mediaKit);
    if (isMobile) {
      // A pushed screen: back leads to the tab it came from, and no tab is marked.
      await expect(page.getByRole("link", { name: `${m.app.back}: ${m.app.nav.home}` })).toBeVisible();
      await expect(page.locator("[data-tabbar] [aria-current]")).toHaveCount(0);
    } else {
      await expect(page.getByRole("navigation", { name: m.app.nav.label }).getByRole("link", { name: m.app.nav.mediaKit })).toHaveAttribute("aria-current", "page");
    }
  });

  test("2, 3, 5. the switch waits for an address and a number; 83.1K is stored as 83100; ⌘Z takes a step back", async ({ page }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { email: false });
    await page.goto("/en/app/media-kit");
    const on = kitSwitch(page);
    await expect(on).toHaveAttribute("aria-checked", "false");

    // 2. Without an e-mail and a number the switch stays off and says what is missing, with a way to each.
    await on.click();
    const alert = page.getByRole("alert").filter({ hasText: k.errors.needsEmail });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(k.errors.needsReach);
    await expect(on).toHaveAttribute("aria-checked", "false");
    await alert.getByRole("button", { name: k.needs.email }).click();
    await expect(page.getByLabel(k.contact.email, { exact: true })).toBeFocused();
    await alert.getByRole("button", { name: k.needs.reach }).click();
    await expect(page.getByRole("button", { name: k.reach.add })).toBeFocused();

    // 3. An account: "83.1" could mean anything and is refused in words; "83.1K" is stored as 83100.
    await page.getByRole("button", { name: k.reach.add }).click();
    const sheet = page.getByRole("dialog", { name: k.reach.addTitle });
    await sheet.getByLabel(k.reach.handle, { exact: true }).fill("mila.aurel");
    await sheet.getByLabel(k.reach.url, { exact: true }).fill("https://www.instagram.com/mila.aurel/");
    await sheet.getByLabel(k.reach.value, { exact: true }).fill("83.1");
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet.getByText(k.errors.count)).toBeVisible();
    await expect(sheet.getByLabel(k.reach.value, { exact: true })).toBeFocused();
    await sheet.getByLabel(k.reach.value, { exact: true }).fill("83.1K");
    await expect(sheet.getByText("Shown as 83.1K")).toBeVisible();
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet).toBeHidden();
    await expect(accounts(page)).toHaveCount(1);
    await expect(accounts(page).first()).toContainText("@mila.aurel");
    await expect(accounts(page).first()).toContainText("83.1K");
    await expect.poll(async () => ((await storedKit(page))?.reach as { value?: number; handle?: string }[] | undefined)?.[0]).toMatchObject({ value: 83_100, handle: "@mila.aurel" });
    // Still off, and the alert names only what is still missing.
    await expect(alert).not.toContainText(k.errors.needsReach);

    // The business e-mail, then the switch: on, and said so.
    const email = page.getByLabel(k.contact.email, { exact: true });
    await email.fill("hello@mila-aurel.example");
    await email.press("Enter");
    await expect(alert).toBeHidden();
    await on.click();
    await expect(on).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(k.status.published, { exact: true })).toBeVisible();
    await expect.poll(async () => (await storedKit(page))?.on).toBe(true);

    // 5. ⌘Z: one step back, and the kit is off again; ⇧⌘Z brings it back.
    await on.focus();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(on).toHaveAttribute("aria-checked", "false");
    await expect.poll(async () => (await storedKit(page))?.on).toBeUndefined();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(on).toHaveAttribute("aria-checked", "true");
  });

  test("4. the preview follows the sheet and speaks the page's language, not the dashboard's", async ({ page, isMobile }) => {
    await signedIn(page);
    await seed(page, { pageLocale: "en", kit: TWO_ACCOUNTS });
    // A German dashboard for an English page.
    await page.goto("/de/app/media-kit");
    await expect(heading(page)).toHaveText(de.app.nav.mediaKit);
    const kit = await preview(page, isMobile, "de");
    await expect(kit.locator("[data-media-kit]")).toHaveAttribute("lang", "en");
    await expect(kit.getByRole("heading", { name: en.mediaKit.sections.reach })).toHaveCount(1);
    await expect(kit.getByText(de.mediaKit.sections.reach, { exact: true })).toHaveCount(0);
    await expect(kit.getByText("128.4K")).toBeVisible();
    if (isMobile) return;
    // The open sheet's draft shows beside it before anything is saved.
    await accounts(page).first().locator("button[id^=kit-row-]").click();
    const sheet = page.getByRole("dialog", { name: de.app.mediaKit.reach.editTitle });
    await sheet.getByLabel(de.app.mediaKit.reach.value, { exact: true }).fill("90K");
    await expect(kit.getByText("90K")).toBeVisible();
    await expect(sheet.getByText("Wird als 90K gezeigt")).toBeVisible();
  });

  test("6. Update numbers changes two numbers in one step and dates them today; accounts come from the page", async ({ page }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: TWO_ACCOUNTS });
    await page.goto("/en/app/media-kit");
    // Old numbers: the status says so, the group's footer dates them.
    await expect(page.getByText(k.status.stale.replace("{date}", longDate(new Date("2026-01-15T12:00:00Z"))))).toBeVisible();
    await page.locator("#main").getByRole("button", { name: k.reach.update }).last().click();
    const sheet = page.getByRole("dialog", { name: k.reach.update });
    const fields = sheet.getByLabel(k.reach.metrics.followers, { exact: true });
    await expect(fields).toHaveCount(2);
    await fields.nth(0).fill("130K");
    await fields.nth(1).fill("90.000");
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet).toBeHidden();
    await expect(accounts(page).nth(0)).toContainText("130K");
    await expect(accounts(page).nth(1)).toContainText("90K");
    const today = longDate(new Date());
    await expect(page.getByText(k.reach.footer.replace("{date}", today))).toBeVisible();
    await expect(page.getByText(k.status.stale.split("{date}")[0] ?? "-")).toHaveCount(0);
    // One step: one ⌘Z brings both numbers and the old date back.
    // The screen's own title (the kit beside it has its own h1, inert).
    await heading(page).focus();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(accounts(page).nth(0)).toContainText("128.4K");
    await expect(accounts(page).nth(1)).toContainText("83.1K");
    await expect.poll(async () => (await storedKit(page))?.reachAsOf).toBe("2026-01-15");

    // The page's own profiles, without numbers, in one step: none here is new (both are listed by address).
    await page.getByRole("button", { name: k.reach.suggest }).click();
    await expect(page.getByText(k.reach.nothingToTake, { exact: true })).toBeVisible();
  });

  test("the page's profiles become accounts without a number, each still to fill in", async ({ page }) => {
    const m = await signedIn(page);
    await seed(page);
    await page.goto("/en/app/media-kit");
    await page.getByRole("button", { name: m.app.mediaKit.reach.suggest }).click();
    await expect(page.getByText("2 accounts added", { exact: true })).toBeVisible();
    await expect(accounts(page)).toHaveCount(2);
    await expect(accounts(page).first()).toContainText(m.app.mediaKit.reach.noValue);
    // Saved a moment later (autosave), without a number for any of them.
    await expect.poll(async () => ((await storedKit(page))?.reach as { value?: number }[] | undefined)?.map((account) => account.value ?? null)).toEqual([null, null]);
  });

  test("7. Arabic is mirrored; handles and the address read left to right", async ({ page, isMobile }) => {
    const m = await signedIn(page, "ar");
    await seed(page, { pageLocale: "ar", kit: { ...TWO_ACCOUNTS, on: true } });
    await page.goto("/ar/app/media-kit");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(heading(page)).toHaveText(m.app.nav.mediaKit);
    await expect(accounts(page).first().locator("bdi[dir=ltr]").first()).toHaveText("@mila.aurel");
    const row = await accounts(page).first().evaluate((item) => {
      const glyph = item.querySelector("button span")?.getBoundingClientRect();
      const box = item.getBoundingClientRect();
      return { glyphRight: glyph?.right ?? 0, right: box.right };
    });
    // The platform's glyph leads at the start of the line: the right in Arabic.
    expect(row.right - row.glyphRight).toBeLessThan(40);
    if (!isMobile) {
      // The rail stands at the right (the window's scrollbar beside it), the kit's preview at the left.
      const rail = await page.locator("[data-nav]").boundingBox();
      const aside = await page.getByRole("complementary", { name: m.app.mediaKit.preview.label }).boundingBox();
      expect(rail?.x ?? 0).toBeGreaterThan((page.viewportSize()?.width ?? 0) / 2);
      expect(aside?.x ?? Infinity).toBeLessThan(100);
    }
    expect(await axe(page)).toEqual([]);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`8. axe finds nothing on the screen and in its sheet (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const m = await signedIn(page);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await seed(page, { kit: { ...TWO_ACCOUNTS, on: true } });
      await page.goto("/en/app/media-kit");
      await expect(kitSwitch(page)).toHaveAttribute("aria-checked", "true");
      expect(await axe(page)).toEqual([]);
      await accounts(page).first().locator("button[id^=kit-row-]").click();
      await expect(page.getByRole("dialog", { name: m.app.mediaKit.reach.editTitle })).toBeVisible();
      expect(await axe(page)).toEqual([]);
    });
  }

  test("9. the console's colours: black and grey, the kit beside it in the page's own", async ({ page, isMobile }) => {
    await signedIn(page);
    await seed(page, { kit: { ...TWO_ACCOUNTS, on: true } });
    await page.goto("/en/app/media-kit");
    const html = page.locator("html");
    await expect.poll(() => html.evaluate((element) => getComputedStyle(element).getPropertyValue("--color-primary").trim().toLowerCase())).toBe(s.primary.console.light.toLowerCase());
    // The switch, on: the console's primary, never the brand's teal.
    await expect(kitSwitch(page)).toHaveCSS("background-color", rgb(s.primary.console.light));
    if (isMobile) return;
    const kit = page.getByRole("complementary", { name: en.app.mediaKit.preview.label }).locator("[data-kit-preview]");
    await expect(kit).toBeVisible();
    expect(await kit.evaluate((element) => getComputedStyle(element).getPropertyValue("--creator-accent").trim())).not.toBe("");
  });

  test("10. the owner's full view on a dark template: no axe findings, and dark words on paper", async ({ page }) => {
    const m = await signedIn(page);
    await seed(page, { kit: TWO_ACCOUNTS, template: "nocturne" });
    await page.goto("/en/app/preview/media-kit");
    const name = page.locator("[data-media-kit] h1");
    await expect(name).toHaveText("Mila Aurel");
    await expect(page.getByRole("navigation", { name: m.app.mediaKit.preview.owner })).toBeVisible();
    // Exactly as brands see it: no placeholders, no Share.
    await expect(page.locator("[data-kit-placeholder]")).toHaveCount(0);
    await expect(page.locator("[data-kit-bar]").getByRole("button", { name: /share/i })).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    const luminance = () =>
      name.evaluate((element) => {
        const [r = 0, g = 0, b = 0] = (getComputedStyle(element).color.match(/\d+(\.\d+)?/g) ?? []).map(Number);
        const channel = (value: number) => {
          const c = value / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      });
    // On screen the template is dark (light words); on paper its light palette (dark words).
    expect(await luminance()).toBeGreaterThan(0.5);
    await page.emulateMedia({ media: "print" });
    expect(await luminance()).toBeLessThan(0.2);
    await expect(page.getByRole("navigation", { name: m.app.mediaKit.preview.owner })).toBeHidden();
    // "Done" leads back where the owner came from.
    await page.emulateMedia({ media: "screen" });
    await page.getByRole("link", { name: m.app.ownPage.back }).click();
    await page.waitForURL(/\/en\/app(\/|$)/);
  });
});
