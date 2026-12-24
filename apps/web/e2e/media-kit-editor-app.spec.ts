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
 * view on a dark template with its paper palette. P7: the introduction, collaborations taken from the page (moved,
 * removed and back with Undo), services with a price and how VAT is noted (the kit's caption only then), the audience
 * and its bars, the work checklist and its cap of eight, the Home and Settings doors, and Arabic. Review fixes: focus
 * after a removal and after the audience's rows change, moves said out loud, accounts named by their platform, a badly
 * formed e-mail kept while another field is written, a language added only with its button, the work's place in the
 * checkbox's name, an error folded into "More options", and the full view's own title.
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
  /** More blocks after the profiles and links (P7: brands, projects, videos, quotes). */
  blocks?: Record<string, unknown>[];
}

/** Writes a page with social profiles (and an e-mail link) and, optionally, a kit straight into the demo's storage. */
async function seed(page: Page, { pageLocale = "en", kit, email = true, template, blocks = [] }: Seed = {}) {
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
        ...options.blocks.map((extra) => block(String(extra.id), extra)),
      ];
      if (options.kit) site.page.profile.mediaKit = options.kit;
      if (options.template) site.theme = { template: options.template };
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, { pageLocale, kit, email, template, blocks }] as const,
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
/**
 * Phones fold away what was done when the editor opened (e2e/media-kit-overview-app.spec.ts): the overview's rows bring
 * these parts back. On a laptop nothing folds, and there is no overview.
 */
async function openParts(page: Page, locale: Locale, ...parts: (keyof typeof en.app.mediaKit.sections)[]) {
  if ((page.viewportSize()?.width ?? 0) >= 1024) return;
  const overview = page.locator("section:has(> div > #kit-overview)");
  for (const part of parts) {
    await overview.getByRole("button", { name: MESSAGES[locale].app.mediaKit.sections[part] }).click();
    await expect(page.locator(`#kit-${part}`)).toBeFocused();
  }
}
/** The kit as the screen shows it: the aside on wide screens, the preview button's dialog on smaller ones. */
async function preview(page: Page, isMobile: boolean, locale: Locale = "en"): Promise<Locator> {
  const label = MESSAGES[locale].app.mediaKit.preview.label;
  if (!isMobile) return page.getByRole("complementary", { name: label }).locator("[data-kit-preview]");
  await page.locator("#main header").getByRole("button", { name: MESSAGES[locale].app.preview.show }).click();
  return page.getByRole("dialog", { name: label }).locator("[data-kit-preview]");
}
/** What the dashboard's polite live region for moves, undo and redo says (visually hidden; "Saved" has its own). */
const announced = (page: Page, text: RegExp) => page.locator("p[role=status].sr-only").filter({ hasText: text });
/** "More for @mila.aurel (Instagram)": a reach account's ⋯ button, by its handle and platform (isolated in the name). */
const accountMore = (page: Page, platform: string) => page.locator("#main").getByRole("button", { name: new RegExp(`^More for \u2068?@mila\\.aurel \\(${platform}\\)\u2069?$`) });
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
    // An unreadable second number folded away under "More options": the save opens the fold and focuses the field.
    const fold = sheet.getByRole("button", { name: m.app.fields.moreOptions });
    await fold.click();
    await sheet.getByLabel(k.reach.extraValue, { exact: true }).fill("1.2");
    await fold.click();
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await expect(sheet.getByLabel(k.reach.extraValue, { exact: true })).toBeFocused();
    await expect(sheet.getByText(k.errors.count)).toBeVisible();
    await sheet.getByLabel(k.reach.extraValue, { exact: true }).fill("");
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
    // The demo has no public page: "switched on", never "public".
    await expect(page.getByText(k.status.switchedOn, { exact: true })).toBeVisible();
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
    await openParts(page, "en", "reach");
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

  test("accounts: each ⋯ names its platform; a move is said; a removal hands focus to the next row", async ({ page }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: TWO_ACCOUNTS });
    await page.goto("/en/app/media-kit");
    await openParts(page, "en", "reach");
    // One handle on two platforms: two ⋯ buttons, two names.
    await expect(accountMore(page, "Instagram")).toHaveCount(1);
    await expect(accountMore(page, "TikTok")).toHaveCount(1);
    await accountMore(page, "Instagram").click();
    await page.getByRole("menuitem", { name: m.app.editor.moveDown }).click();
    await expect(accounts(page).nth(1)).toContainText("128.4K");
    await expect(announced(page, /^\u2068?@mila\.aurel \(Instagram\)\u2069? moved to position 2\.\s?$/)).toBeAttached();
    // Removed with its ⋯ menu: the row that takes its place has focus, not the page's top.
    await accountMore(page, "TikTok").click();
    await page.getByRole("menuitem", { name: k.reach.remove }).click();
    await expect(accounts(page)).toHaveCount(1);
    await expect(accounts(page).first().getByRole("button").first()).toBeFocused();
    await expect(page.getByText(/^\u2068?@mila\.aurel \(TikTok\)\u2069? removed/)).toBeVisible();
  });

  test("a badly formed e-mail stays as typed, with its error, while another field is written", async ({ page }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: { ...TWO_ACCOUNTS, email: "hello@mila-aurel.example" } });
    await page.goto("/en/app/media-kit");
    await openParts(page, "en", "contact");
    const email = page.getByLabel(k.contact.email, { exact: true });
    await email.fill("mila@");
    await email.press("Tab");
    const error = page.locator("#main").getByText(m.app.errors.invalidEmail);
    await expect(error).toBeVisible();
    const reply = page.getByLabel(k.contact.reply, { exact: true });
    await reply.fill("Replies within 2 working days");
    await reply.press("Tab");
    await expect.poll(async () => (await storedKit(page))?.reply).toBe("Replies within 2 working days");
    await expect(email).toHaveValue("mila@");
    await expect(error).toBeVisible();
    expect((await storedKit(page))?.email).toBe("hello@mila-aurel.example");
  });

  test("7. Arabic is mirrored; handles and the address read left to right", async ({ page, isMobile }) => {
    const m = await signedIn(page, "ar");
    await seed(page, { pageLocale: "ar", kit: { ...TWO_ACCOUNTS, on: true } });
    await page.goto("/ar/app/media-kit");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(heading(page)).toHaveText(m.app.nav.mediaKit);
    await openParts(page, "ar", "reach");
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
      await openParts(page, "en", "reach");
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
    // Its own title, apart from the editor's.
    await expect(page).toHaveTitle(new RegExp(`^${m.app.mediaKit.preview.label}`));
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

test.describe("the media kit's editor, part two (ADR 0095, P7)", () => {
  /** A brands block and two projects with a client, one of them confidential. */
  const PARTNERS = [
    { id: "b-1", type: "brands", title: "Worked with", columns: 2, items: [{ name: "Dünenwerk", role: "Remix" }, { name: "Kolibri Records" }] },
    { id: "p-1", type: "project", slug: "nachtfahrt", title: "Nachtfahrt", summary: "A live set.", client: "Funkhaus Ost", year: { from: 2025 } },
    { id: "p-2", type: "project", slug: "secret", title: "Secret", summary: "Under NDA.", client: "Hidden Co", confidential: true },
  ];
  const video = (n: number) => ({ id: `v-${String(n)}`, type: "video", title: `Session ${String(n)}`, provider: "youtube", url: `https://www.youtube.com/watch?v=s${String(n)}`, poster: { src: "sample:mila-avatar", alt: "" } });

  test("collaborations come from the page in one step, move, and come back with Undo after a removal", async ({ page }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: TWO_ACCOUNTS, blocks: PARTNERS });
    await page.goto("/en/app/media-kit");
    const rows = page.locator("#main [data-kit-item^=collab-]");
    await page.getByRole("button", { name: k.collabs.take, exact: true }).click();
    await expect(page.getByText("3 collaborations added", { exact: true })).toBeVisible();
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Dünenwerk");
    await expect(rows.nth(0)).toContainText("Remix");
    await expect(rows.nth(2)).toContainText("Funkhaus Ost");
    await expect(rows.nth(2)).toContainText("2025");
    await expect(page.locator("#main")).not.toContainText("Hidden Co");
    // Nothing new on a second tap.
    await page.getByRole("button", { name: k.collabs.take, exact: true }).click();
    await expect(page.getByText(k.collabs.nothingToTake, { exact: true })).toBeVisible();

    // The ⋯ menu moves a row, and removes it with Undo.
    await rows.nth(0).getByRole("button", { name: m.app.editor.more.replace("{title}", "Dünenwerk") }).click();
    await page.getByRole("menuitem", { name: m.app.editor.moveDown }).click();
    await expect(rows.nth(1)).toContainText("Dünenwerk");
    // Said out loud, in the page editor's words.
    await expect(announced(page, /^\u2068?Dünenwerk\u2069? moved to position 2\.\s?$/)).toBeAttached();
    await rows.nth(1).getByRole("button", { name: m.app.editor.more.replace("{title}", "Dünenwerk") }).click();
    await page.getByRole("menuitem", { name: k.collabs.remove }).click();
    await expect(rows).toHaveCount(2);
    // Focus goes to the row now in its place (Funkhaus Ost), never to the page's top.
    await expect(rows.nth(1).getByRole("button").first()).toBeFocused();
    // The toast's Undo (the toolbar's has the same name, as an icon).
    await page.getByText(m.app.undo, { exact: true }).click();
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1)).toContainText("Dünenwerk");
    await expect.poll(async () => ((await storedKit(page))?.collabs as { brand: string }[] | undefined)?.map((collab) => collab.brand)).toEqual(["Kolibri Records", "Dünenwerk", "Funkhaus Ost"]);

    // A collaboration of its own: a year is four digits.
    await page.getByRole("button", { name: k.collabs.add, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: k.collabs.addTitle });
    await sheet.getByLabel(k.collabs.brand, { exact: true }).fill("Nordlicht");
    await sheet.getByLabel(k.collabs.year, { exact: true }).fill("26");
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet.getByText(k.errors.year)).toBeVisible();
    await expect(sheet.getByLabel(k.collabs.year, { exact: true })).toBeFocused();
    expect(await axe(page)).toEqual([]);
    await sheet.getByLabel(k.collabs.year, { exact: true }).fill("2026");
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet).toBeHidden();
    await expect(rows).toHaveCount(4);
  });

  test("a service with a price brings the kit's VAT line; on request it has none", async ({ page, isMobile }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: TWO_ACCOUNTS });
    await page.goto("/en/app/media-kit");
    const kit = isMobile ? null : await preview(page, false);
    const caption = (vat: keyof typeof en.mediaKit.offer.vat) => `${en.mediaKit.offer.vat[vat]} ${en.mediaKit.offer.guide}`;

    await page.getByRole("button", { name: k.offer.add, exact: true }).click();
    let sheet = page.getByRole("dialog", { name: k.offer.addTitle });
    await sheet.getByLabel(k.offer.title, { exact: true }).fill("Sponsored video");
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet).toBeHidden();
    const row = page.locator("#main [data-kit-item^=offer-]");
    await expect(row).toContainText(k.offer.onRequest);
    // No price anywhere: no VAT line, and no currency or VAT to choose.
    if (kit) {
      await expect(kit.getByText(en.mediaKit.offer.allOnRequest, { exact: true })).toBeVisible();
      await expect(kit.getByText(caption("plus"))).toHaveCount(0);
    }
    await expect(page.getByRole("combobox", { name: k.offer.vat })).toHaveCount(0);

    // A price: typed as people write it, shown back as the kit will write it.
    await row.locator("button").first().click();
    sheet = page.getByRole("dialog", { name: k.offer.editTitle });
    await sheet.getByText(k.offer.from, { exact: true }).click();
    await sheet.getByLabel(k.offer.amount, { exact: true }).fill("1.200");
    // The kit's words stand isolated in the dashboard's sentence (first-strong isolates around them).
    await expect(sheet.getByText(/^Shown as \u2068?from €1,200\u2069?$/)).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet).toBeHidden();
    await expect(row).toContainText(/from \u2068?€1,200/);
    if (kit) await expect(kit.getByText(caption("plus"))).toBeVisible();

    // How VAT is noted: the kit's line follows.
    await page.getByRole("combobox", { name: k.offer.vat }).selectOption("incl");
    if (kit) await expect(kit.getByText(caption("incl"))).toBeVisible();
    await expect.poll(async () => await storedKit(page)).toMatchObject({ offers: [{ title: "Sponsored video", from: 1200 }], vat: "incl" });
  });

  test("audience facts: shares that add up past 100 % are refused, the kit draws its bars", async ({ page, isMobile }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: TWO_ACCOUNTS });
    await page.goto("/en/app/media-kit");
    await page.getByRole("button", { name: k.audience.add, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: k.audience.add });
    // A new audience names the kit's first platform and today.
    await expect(sheet.getByLabel(k.audience.source, { exact: true })).toHaveValue("instagram");
    await sheet.getByLabel(k.audience.country, { exact: true }).selectOption("DE");
    await sheet.getByLabel(k.audience.share, { exact: true }).fill("62");
    await sheet.getByRole("button", { name: k.audience.addCountry }).click();
    await sheet.getByLabel(k.audience.country, { exact: true }).nth(1).selectOption("AT");
    await sheet.getByLabel(k.audience.share, { exact: true }).nth(1).fill("41");
    await sheet.getByLabel("18–24", { exact: true }).fill("31,5");
    await sheet.getByLabel(k.audience.inPercent.replace("{label}", k.audience.women), { exact: true }).fill("61");
    await sheet.getByLabel(k.audience.inPercent.replace("{label}", k.audience.men), { exact: true }).fill("38");
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet.getByText(k.errors.sharesOver)).toBeVisible();
    // The group's share fields are marked and described by the group's message; the first takes focus.
    await expect(sheet.getByLabel(k.audience.share, { exact: true }).first()).toBeFocused();
    await expect(sheet.getByLabel(k.audience.share, { exact: true }).nth(1)).toHaveAttribute("aria-invalid", "true");
    await expect(sheet.getByLabel(k.audience.share, { exact: true }).first()).toHaveAccessibleDescription(new RegExp(k.errors.sharesOver));
    expect(await axe(page)).toEqual([]);
    await sheet.getByLabel(k.audience.share, { exact: true }).nth(1).fill("18");
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet).toBeHidden();
    await expect.poll(async () => (await storedKit(page))?.audience).toMatchObject({ platform: "instagram", countries: [{ code: "DE", share: 62 }, { code: "AT", share: 18 }], ages: [{ band: "18-24", share: 31.5 }], women: 61, men: 38 });
    await expect(page.locator("#main").getByText("Germany 62%")).toBeVisible();
    const kit = await preview(page, isMobile);
    await expect(kit.getByRole("heading", { name: en.mediaKit.sections.audience })).toBeVisible();
    // The bars: one per row, as wide as its share.
    await expect(kit.locator("[style*='--w']").first()).toBeAttached();
    expect(await kit.locator("[style*='--w']").count()).toBeGreaterThanOrEqual(5);
  });

  test("audience facts: focus keeps its place as country rows come and go, and after the facts are removed", async ({ page }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: { ...TWO_ACCOUNTS, audience: { asOf: "2026-11-20", countries: [{ code: "DE", share: 42 }] } } });
    await page.goto("/en/app/media-kit");
    await openParts(page, "en", "audience");
    await page.getByRole("button", { name: new RegExp(`^${k.audience.countries}`) }).click();
    const sheet = page.getByRole("dialog", { name: k.audience.edit });
    const add = sheet.getByRole("button", { name: k.audience.addCountry });
    // Each new row's country takes focus; the fifth row takes the button's place.
    for (let row = 1; row <= 4; row++) {
      await add.click();
      await expect(sheet.locator(`[data-kit-country="${String(row)}"] select`)).toBeFocused();
    }
    await expect(add).toHaveCount(0);
    // The last row's ✕ goes with it: the row before takes focus.
    await sheet.locator('[data-kit-country="4"] [data-kit-country-remove]').click();
    await expect(sheet.locator('[data-kit-country="3"] [data-kit-country-remove]')).toBeFocused();
    for (const row of [3, 2, 1]) await sheet.locator(`[data-kit-country="${String(row)}"] [data-kit-country-remove]`).click();
    await expect(sheet.locator("[data-kit-country]")).toHaveCount(1);
    // Nothing changed: saved without a step, closed.
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet).toBeHidden();

    // Removing the facts takes their rows: "Add audience facts" keeps the place.
    await page.getByRole("button", { name: k.audience.remove }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: k.audience.removeConfirm }).click();
    await expect(page.getByRole("button", { name: k.audience.add, exact: true })).toBeFocused();
  });

  test("the work checklist offers the page's videos and stops at eight", async ({ page }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: TWO_ACCOUNTS, blocks: Array.from({ length: 9 }, (_, index) => video(index + 1)) });
    await page.goto("/en/app/media-kit");
    await expect(page.locator("#main").getByText(k.work.empty)).toBeVisible();
    await page.getByRole("button", { name: k.work.choose }).click();
    const sheet = page.getByRole("dialog", { name: k.work.choose });
    const boxes = sheet.getByRole("checkbox");
    await expect(boxes).toHaveCount(9);
    for (let index = 0; index < 8; index++) await sheet.locator("[data-kit-work-choice]").nth(index).click();
    await expect(sheet.getByText("8 of 8 chosen")).toBeVisible();
    await expect(boxes.nth(8)).toBeDisabled();
    await expect(boxes.nth(0)).toBeChecked();
    // The place in the kit is part of each ticked box's name, not only drawn in its circle.
    await expect(boxes.nth(0)).toHaveAccessibleName(/No\. 1 in the media kit$/);
    await expect(boxes.nth(7)).toHaveAccessibleName(/No\. 8 in the media kit$/);
    expect(await axe(page)).toEqual([]);
    await sheet.getByRole("button", { name: m.app.edit.save }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator("#main [data-kit-item^=work-]")).toHaveCount(8);
    await expect.poll(async () => ((await storedKit(page))?.work as unknown[] | undefined)?.length).toBe(8);
  });

  test("the introduction: its own words, topics and languages, written as the creator leaves them", async ({ page }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: TWO_ACCOUNTS });
    await page.goto("/en/app/media-kit");
    const intro = page.getByLabel(k.intro.label, { exact: true });
    await intro.fill("Sound design and live sets for fashion and film.");
    await intro.blur();
    const topics = page.getByLabel(k.topics.label, { exact: true });
    await topics.fill("Music, Fashion,");
    // Choosing in the list adds nothing (arrow keys change a closed list on Windows, Linux and ChromeOS): "Add
    // language" does, and focus stays on the list.
    const languages = page.getByRole("combobox", { name: k.languages.label });
    await languages.focus();
    for (let step = 0; step < 3; step++) await languages.press("ArrowDown");
    await languages.selectOption("de");
    await page.getByRole("button", { name: k.languages.add }).click();
    await expect.poll(async () => await storedKit(page)).toMatchObject({ intro: "Sound design and live sets for fashion and film.", topics: ["Music", "Fashion"], languages: ["de"] });
    await expect(languages).toBeFocused();
    await expect(page.getByRole("list", { name: k.languages.label })).toContainText("German");
    // Its chip's ✕ goes with it: focus returns to the list.
    await page.getByRole("button", { name: m.app.portfolio.removeChip.replace("{label}", "German") }).click();
    await expect(page.getByRole("list", { name: k.languages.label })).toHaveCount(0);
    await expect(languages).toBeFocused();
  });

  test("the doors: Home and Settings lead to the kit on phones", async ({ page }) => {
    // On a laptop the rail is the door: the row in Settings is not drawn beside it.
    await page.setViewportSize({ width: 390, height: 844 });
    const m = await signedIn(page);
    await seed(page, { kit: { ...TWO_ACCOUNTS, on: true } });
    await page.goto("/en/app");
    const home = page.locator("#main").getByRole("link", { name: new RegExp(`^${m.app.nav.mediaKit}`) });
    // Its numbers are from January: the door says so.
    await expect(home).toContainText(m.app.mediaKit.status.stale.split("{date}")[0] ?? "-");
    await expect(home).toContainText(m.app.mediaKit.status.on);
    await home.click();
    await page.waitForURL("**/en/app/media-kit");
    await expect(heading(page)).toHaveText(m.app.nav.mediaKit);
    await page.goto("/en/app/settings");
    const settings = page.locator("#main").getByRole("link", { name: new RegExp(`^${m.app.nav.mediaKit}`) });
    await expect(settings).toContainText(m.app.mediaKit.status.on);
    await settings.click();
    await page.waitForURL("**/en/app/media-kit");
  });

  test("Arabic: the new parts mirror, numbers and shares read left to right, axe finds nothing", async ({ page }) => {
    const m = await signedIn(page, "ar");
    const k = m.app.mediaKit;
    await seed(page, {
      pageLocale: "ar",
      kit: { ...TWO_ACCOUNTS, collabs: [{ id: "c1", brand: "Dünenwerk", work: "ريمكس", year: 2025 }], offers: [{ id: "o1", title: "فيديو مموَّل", from: 1200 }], audience: { asOf: "2026-11-20", countries: [{ code: "DE", share: 42 }], engagement: 4.8 } },
      blocks: PARTNERS,
    });
    await page.goto("/ar/app/media-kit");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await openParts(page, "ar", "reach", "collabs", "offer", "audience");
    await expect(page.locator("#main [data-kit-item^=offer-]")).toContainText("1,200");
    await expect(page.getByRole("button", { name: new RegExp(`^${k.audience.countries}`) })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await page.getByRole("button", { name: k.audience.engagement }).click();
    const sheet = page.getByRole("dialog", { name: k.audience.edit });
    await expect(sheet.getByLabel(k.audience.inPercent.replace("{label}", k.audience.engagement), { exact: true })).toHaveValue("4.8");
    expect(await axe(page)).toEqual([]);
  });
});

test.describe("the media kit's editor loads its forms and our own pictures later (ADR 0137)", () => {
  /** The scripts whose text has a word of `words`: held back until `release`, or refused while `away`. */
  async function keepBack(page: Page, words: RegExp, how: "hold" | "refuse") {
    let away = true;
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    const kept: string[] = [];
    await page.route("**/_next/static/chunks/*.js", async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (words.test(body) && away) {
        kept.push(route.request().url());
        if (how === "refuse") return route.abort();
        await released;
      }
      return route.fulfill({ response, body });
    });
    return {
      kept,
      release: () => {
        away = false;
        release();
      },
    };
  }

  test("a piece of work has its frame before the list of our own pictures is there, and nothing moves when it comes", async ({ page, isMobile }) => {
    // Below the desk width: beside the editor the kit's preview needs the list as well, and the screen waits for it.
    if (!isMobile) await page.setViewportSize({ width: 900, height: 900 });
    await signedIn(page);
    const cover = { src: "sample:mila-avatar", alt: "", tone: "dark", w: 800, h: 1000 };
    await seed(page, { kit: { ...TWO_ACCOUNTS, work: [{ block: "v-1" }] }, blocks: [{ id: "v-1", type: "video", title: "Session 1", provider: "youtube", url: "https://www.youtube.com/watch?v=s1", poster: cover }] });
    // The list is the only script that names this picture as one of its entries.
    const list = await keepBack(page, /journalist-hero/, "hold");
    await page.goto("/en/app/media-kit");
    await openParts(page, "en", "work");
    const row = page.locator("#main [data-kit-item^=work-]");
    const frame = row.locator("span.aspect-portrait");
    await expect(frame).toBeVisible();
    await expect.poll(() => list.kept.length).toBeGreaterThan(0);
    await expect(frame.locator("img")).toHaveCount(0);
    const [before, line] = [await frame.boundingBox(), await row.boundingBox()];
    expect(before?.width).toBeGreaterThanOrEqual(32);
    expect(before?.height).toBeGreaterThanOrEqual(40);
    list.release();
    await expect(frame.locator("img")).toHaveCount(1);
    await expect.poll(() => frame.locator("img").evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const [after, lineAfter] = [await frame.boundingBox(), await row.boundingBox()];
    expect({ width: after?.width, height: after?.height }).toEqual({ width: before?.width, height: before?.height });
    expect(lineAfter?.height).toBe(line?.height);
  });

  test("each form opens with its movement and gives the focus back to the button it came from", async ({ page }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: TWO_ACCOUNTS, blocks: [{ id: "v-1", type: "video", title: "Session 1", provider: "youtube", url: "https://www.youtube.com/watch?v=s1", poster: { src: "sample:mila-avatar", alt: "" } }] });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/en/app/media-kit");
    await openParts(page, "en", "reach");
    await page.evaluate(() => {
      const moved: string[] = [];
      Object.assign(window, { linkyoMoved: moved });
      document.addEventListener("animationstart", (event) => {
        if (event.target instanceof Element && event.target.getAttribute("role") === "dialog") moved.push(event.animationName);
      });
    });
    const moved = () => page.evaluate(() => (window as unknown as { linkyoMoved: string[] }).linkyoMoved.length);
    const doors: [Locator, string][] = [
      [page.locator("#main").getByRole("button", { name: k.collabs.add, exact: true }), k.collabs.addTitle],
      [page.locator("#main").getByRole("button", { name: k.work.choose, exact: true }), k.work.choose],
      [accounts(page).first().locator("button[id^=kit-row-]"), k.reach.editTitle],
    ];
    for (const [at, [door, title]] of doors.entries()) {
      await door.focus();
      await page.keyboard.press("Enter");
      const sheet = page.getByRole("dialog", { name: title });
      await expect(sheet).toBeVisible();
      await expect.poll(moved, title).toBe(at + 1);
      // In the sheet: on its first field, on a phone on the sheet itself (no keyboard over it).
      await expect.poll(() => sheet.evaluate((element) => element.contains(document.activeElement)), title).toBe(true);
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      await expect(door, title).toBeFocused();
    }
  });

  test("a form whose file is refused says so, and \"Neu laden\" brings the screen back with everything saved", async ({ page }) => {
    const m = await signedIn(page, "de");
    const k = m.app.mediaKit;
    await seed(page, { pageLocale: "de", kit: TWO_ACCOUNTS });
    await page.goto("/de/app/media-kit");
    await expect(heading(page)).toHaveText(m.app.nav.mediaKit);
    await page.waitForLoadState("networkidle");
    const add = page.locator("#main").getByRole("button", { name: k.collabs.add, exact: true });
    const form = await keepBack(page, /data-kit-|kit-collab/, "refuse");
    await add.click();
    await expect(page.getByRole("heading", { level: 1, name: m.app.crash.title })).toBeVisible();
    expect(form.kept.length).toBeGreaterThan(0);
    form.release();
    await page.getByRole("button", { name: m.app.crash.retry }).click();
    await expect(heading(page)).toHaveText(m.app.nav.mediaKit);
    await expect.poll(async () => ((await storedKit(page))?.reach as unknown[] | undefined)?.length).toBe(2);
    await add.click();
    await expect(page.getByRole("dialog", { name: k.collabs.addTitle })).toBeVisible();
  });
});

test.describe("the media kit's editor, every part at once and at every width (ADR 0095)", () => {
  /** A kit with every part filled: two accounts, an audience, collaborations, services and a business e-mail. */
  const FILLED = {
    ...TWO_ACCOUNTS,
    email: "hello@mila-aurel.example",
    intro: "Night drives and city light, filmed in Berlin.",
    topics: ["music", "film"],
    languages: ["de", "en"],
    audience: { platform: "instagram", asOf: "2026-11-20", countries: [{ code: "DE", share: 62 }, { code: "AT", share: 18 }], ages: [{ band: "18-24", share: 31.5 }], women: 61, men: 38 },
    collabs: [
      { id: "c1", brand: "Dünenwerk", work: "Remix", year: 2025 },
      { id: "c2", brand: "Kolibri Records", year: 2024 },
    ],
    offers: [
      { id: "o1", title: "Sponsored video", from: 1200 },
      { id: "o2", title: "Live set" },
    ],
  };
  /** The ids in the whole document, and those that stand on more than one element. */
  const ids = (page: Page) =>
    page.evaluate(() => {
      const all = [...document.querySelectorAll("[id]")].map((element) => element.id);
      return { count: all.length, twice: [...new Set(all.filter((id, index) => all.indexOf(id) !== index))] };
    });

  test("no id is used twice: the editor, an account's sheet and the kit beside it, or in the phone's preview", async ({ page, isMobile }) => {
    const m = await signedIn(page);
    const k = m.app.mediaKit;
    await seed(page, { kit: FILLED });
    await page.goto("/en/app/media-kit");
    await expect(accounts(page)).toHaveCount(2);
    await openParts(page, "en", "intro", "audience", "collabs", "offer", "contact", "reach");
    // The editor and its kit, every section drawn: the aside on laptops, the preview's dialog on phones.
    let kit = await preview(page, isMobile);
    await expect(kit.getByRole("heading", { name: en.mediaKit.sections.audience })).toBeVisible();
    await expect(kit.getByRole("heading", { name: en.mediaKit.sections.collabs })).toBeVisible();
    let found = await ids(page);
    expect(found.count).toBeGreaterThan(20);
    expect(found.twice).toEqual([]);
    if (isMobile) {
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: k.preview.label })).toBeHidden();
    }

    // An account's sheet over it, with the kit showing its draft: beside it on laptops (outside the modal sheet, so
    // hidden from the accessibility tree and found by its markup), from the sheet's own preview button on phones (the
    // sheet and the preview open at once).
    await accounts(page).first().locator("button[id^=kit-row-]").click();
    const sheet = page.getByRole("dialog", { name: k.reach.editTitle });
    await expect(sheet).toBeVisible();
    if (isMobile) {
      await sheet.getByRole("button", { name: m.app.preview.show }).click();
      kit = page.getByRole("dialog", { name: k.preview.label }).locator("[data-kit-preview]");
    } else {
      kit = page.locator("[data-preview-aside] [data-kit-preview]");
    }
    await expect(kit).toContainText(en.mediaKit.sections.audience);
    found = await ids(page);
    expect(found.twice).toEqual([]);
  });

  for (const locale of ["de", "ar"] as const) {
    test(`${locale} at 1024 and 1920 px: every section label inside its panel, nothing sideways, the rail on the reading side`, async ({ page, isMobile }) => {
      test.skip(isMobile, "the rail and its section panel are for laptops");
      await signedIn(page, locale);
      await seed(page, { pageLocale: locale, kit: FILLED });
      for (const [width, height] of [
        [1024, 768],
        [1920, 1080],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(`/${locale}/app/media-kit`);
        await expect(heading(page)).toBeVisible();
        const layout = await page.evaluate(() => {
          const box = (element: Element | null) => {
            const rect = element?.getBoundingClientRect();
            return rect ? { left: rect.left, right: rect.right } : null;
          };
          const nav = document.querySelector("#nav-panel nav");
          return {
            panel: box(document.querySelector("#nav-panel")),
            column: box(document.querySelector("#main [data-screen-column]")),
            links: [...document.querySelectorAll("#nav-panel nav a")].map((link) => ({ text: link.textContent, ...box(link) })),
            panelScrolls: nav ? nav.scrollWidth > nav.clientWidth : true,
            pageScrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          };
        });
        const where = `${locale} at ${String(width)}`;
        expect(layout.pageScrolls, `${where}: the page scrolls sideways`).toBe(false);
        // "Bisherige Kooperationen" used to push its link 7 px past the panel, which then scrolled sideways.
        expect(layout.panelScrolls, `${where}: the section panel scrolls sideways`).toBe(false);
        expect(layout.links).toHaveLength(8);
        const panel = layout.panel ?? { left: 0, right: 0 };
        for (const link of layout.links) expect((link.left ?? 0) >= panel.left - 0.5 && (link.right ?? 0) <= panel.right + 0.5, `${where}: "${link.text}" inside the panel`).toBe(true);
        // The rail and its panel stand where reading starts: on the left in German, on the right in Arabic.
        if (locale === "ar") expect(panel.left).toBeGreaterThanOrEqual(layout.column?.right ?? Infinity);
        else expect(panel.right).toBeLessThanOrEqual(layout.column?.left ?? 0);
      }
    });
  }
});

test.describe("the media kit's editor, design pass (ADR 0095)", () => {
  test("on a 320 px phone in German nothing in a row is cut off: a number moves under its words, segments share the row", async ({ page, isMobile }) => {
    test.skip(!isMobile, "the narrowest phone");
    await page.setViewportSize({ width: 320, height: 700 });
    const m = await signedIn(page, "de");
    const k = m.app.mediaKit;
    await seed(page, { pageLocale: "de", email: false, kit: { ...TWO_ACCOUNTS, offers: [{ id: "o1", title: "Gesponsertes Video", detail: "Ein Video, 60 Sekunden", from: 1200 }] } });
    await page.goto("/de/app/media-kit");
    await openParts(page, "de", "offer", "reach");
    // Before a tap, the switch's line says what it waits for.
    await expect(page.getByText("Aus. Zum Einschalten fehlt noch eine geschäftliche E-Mail.")).toBeVisible();
    // The handle and the service's title keep their room: the number and the price stand under the words, nothing is
    // cut off with an ellipsis.
    for (const row of [accounts(page).first(), page.locator("#main [data-kit-item^=offer-]").first()]) {
      const [words, value] = [row.locator("button > span").nth(1), row.locator("button > span").nth(2)];
      const [above, below] = [await words.boundingBox(), await value.boundingBox()];
      expect(below!.y).toBeGreaterThanOrEqual(above!.y + above!.height - 1);
      expect(await row.evaluate((item) => [...item.querySelectorAll("*")].filter((node) => node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).textOverflow === "ellipsis").length)).toBe(0);
    }
    await expect(accounts(page).first()).toContainText("@mila.aurel");
    // The account's sheet: what is counted fits the row, every segment inside the sheet.
    await accounts(page).first().locator("button[id^=kit-row-]").click();
    const sheet = page.getByRole("dialog", { name: k.reach.editTitle });
    const group = sheet.getByRole("radiogroup", { name: k.reach.metric });
    const box = (await group.boundingBox())!;
    for (const segment of await group.getByRole("radio").all()) {
      const own = (await segment.boundingBox())!;
      expect(own.x).toBeGreaterThanOrEqual(box.x - 1);
      expect(own.x + own.width).toBeLessThanOrEqual(box.x + box.width + 1);
    }
  });

  test("the kit's preview on a phone closes with one Escape: focus starts on the dialog, no tooltip in the way", async ({ page, isMobile }) => {
    test.skip(!isMobile, "the preview button shows below the desk width");
    const m = await signedIn(page);
    await seed(page, { kit: TWO_ACCOUNTS });
    await page.goto("/en/app/media-kit");
    await preview(page, true);
    const dialog = page.getByRole("dialog", { name: m.app.mediaKit.preview.label });
    await expect(dialog).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});
