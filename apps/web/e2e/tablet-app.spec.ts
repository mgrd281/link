import AxeBuilder from "@axe-core/playwright";
import { tokens } from "@linkyo/tokens";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { AXE_TAGS, settle } from "./matrix";

/**
 * The dashboard on tablets (programme D5): Page, Arbeiten and Design have the live page beside them from the `md`
 * breakpoint, between the bars where those are. No small copy of it, no preview button, nothing sideways; a phone held
 * sideways and a low laptop window stay as they were. Demo mode: everything lives in this browser's storage. Each test sets
 * its own window, so the phone project leaves them out.
 */

const MESSAGES = { en, ar } as const;
type Locale = keyof typeof MESSAGES;
const STORAGE_KEY = "linkyo.demo.v1";
/** The shell's top bar and tab bar, and the column: the compact frame plus its padding. */
const BAR = 64;
const COLUMN = tokens.layout.previewCompact + 32;
const UPRIGHT = { width: 768, height: 1024 } as const;
const SIDEWAYS = { width: 1024, height: 768 } as const;
const SCREENS = ["/app/editor", "/app/work", "/app/design"] as const;

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

const heading = (page: Page) => page.locator("#main h1").first();
const aside = (page: Page) => page.locator("[data-preview-aside]");
const copy = (page: Page) => page.locator("[data-sticky-preview]");

/** A new account with a page that shows work: four links and three projects. */
async function signedIn(page: Page, locale: Locale) {
  const m = MESSAGES[locale];
  const name = `tb-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: m.app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(heading(page)).toBeVisible();
  await page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as {
      session: { accountId: string };
      sites: Record<string, { kind?: string; theme: unknown; page: { blocks: unknown[] } }>;
    };
    const site = db.sites[db.session.accountId];
    if (!site) throw new Error("no site");
    const block = (id: string, extra: Record<string, unknown>) => ({ id, visible: true, highlight: false, ...extra });
    site.kind = "photographer";
    site.theme = { template: "daylight" };
    site.page.blocks = [
      ...Array.from({ length: 4 }, (_, i) => block(`l-${i}`, { type: "link", title: `Link ${i + 1}`, url: `https://example.com/${i}` })),
      ...Array.from({ length: 3 }, (_, i) =>
        block(`p-${i}`, { type: "project", slug: `arbeit-${i + 1}`, title: `Arbeit ${i + 1}`, summary: "Ein Satz.", cover: { src: "sample:mila-avatar", alt: `Bild ${i + 1}`, tone: "dark", w: 800, h: 1000 } }),
      ),
    ];
    window.localStorage.setItem(key, JSON.stringify(db));
  }, STORAGE_KEY);
  return m;
}

async function open(page: Page, address: string) {
  await page.goto(address);
  await expect(heading(page)).toBeVisible();
}

/** What stands in the window: the column's box, the page's own edges (without a scrollbar's gutter) and what reaches past them. */
const measured = (page: Page, selector = "[data-preview-aside]") =>
  page.evaluate((marker) => {
    const box = document.querySelector(marker)?.getBoundingClientRect();
    const root = document.documentElement;
    // Whole pixels; `+ 0` makes a -0 a 0.
    const px = (value: number) => Math.round(value) + 0;
    return {
      column: box ? { left: px(box.left), right: px(box.right), top: px(box.top), bottom: px(box.bottom), width: px(box.width) } : null,
      sideways: Math.max(0, root.scrollWidth - root.clientWidth),
      start: Math.round(document.body.getBoundingClientRect().left),
      end: Math.round(document.body.getBoundingClientRect().right),
    };
  }, selector);

test.describe("tablets", () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, "each test sets its own window");
  });

  for (const locale of ["en", "ar"] as const) {
    for (const size of [UPRIGHT, SIDEWAYS]) {
      test(`${locale} at ${String(size.width)} × ${String(size.height)}: the page stands beside Page, Arbeiten and Design`, async ({ page }) => {
        test.slow();
        const m = await signedIn(page, locale);
        await page.setViewportSize(size);
        const upright = size.width < tokens.breakpoint.lg;
        for (const screen of SCREENS) {
          await open(page, `/${locale}${screen}`);
          await expect(aside(page), screen).toBeVisible();
          await expect(copy(page), screen).toHaveCount(0);
          await expect(page.locator("#main").getByRole("button", { name: m.app.preview.show, exact: true }), screen).toHaveCount(0);
          const { column, sideways, start, end } = await measured(page);
          if (!column) throw new Error("no column");
          expect(sideways, `${screen}: nothing sideways`).toBe(0);
          expect(column.width, screen).toBe(COLUMN);
          // At the end of the line (in Arabic the left edge); between the bars, or the whole height where there are none.
          expect(locale === "ar" ? column.left : column.right, screen).toBe(locale === "ar" ? start : end);
          expect([column.top, column.bottom], screen).toEqual(upright ? [BAR, size.height - BAR] : [0, size.height]);
          // It stays there at the page's very end.
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await expect.poll(async () => (await measured(page)).column, screen).toEqual(column);
          await page.evaluate(() => window.scrollTo(0, 0));
          await settle(page);
          const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
          expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ") ?? ""}`), screen).toEqual([]);
        }
      });
    }
  }

  test("switching Inhalte and Arbeiten keeps the column, with two covers across", async ({ page }) => {
    const m = await signedIn(page, "en");
    for (const size of [UPRIGHT, SIDEWAYS]) {
      await page.setViewportSize(size);
      await open(page, "/en/app/editor");
      const before = (await measured(page)).column;
      const views = page.getByRole("navigation", { name: m.app.work.viewsLabel });
      await views.getByRole("link", { name: m.app.work.title }).click();
      await page.waitForURL("**/en/app/work");
      await expect(heading(page)).toHaveText(m.app.work.title);
      expect((await measured(page)).column).toEqual(before);
      const covers = page.locator("#main ul[aria-label] > li");
      await expect(covers).toHaveCount(3);
      const tops = await covers.evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)));
      expect(tops.filter((top) => top === tops[0]), String(size.width)).toHaveLength(2);
      await views.getByRole("link", { name: m.app.editor.blocks }).click();
      await page.waitForURL("**/en/app/editor");
      await expect(heading(page)).toHaveText(m.app.editor.title);
      expect((await measured(page)).column).toEqual(before);
    }
  });

  test("Design's cards follow the room beside the page, and no word of theirs is cut", async ({ page }) => {
    const m = await signedIn(page, "en");
    await page.setViewportSize(UPRIGHT);
    await open(page, "/en/app/design");
    for (const tab of [m.app.design.tabs.fonts, m.app.design.tabs.buttons]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      const cards = page.getByRole("tabpanel", { name: tab, exact: true }).locator("fieldset label:has(input[type=radio])");
      await expect(cards.first()).toBeVisible();
      const look = await cards.evaluateAll((labels) => ({
        tops: labels.map((label) => Math.round(label.getBoundingClientRect().top)),
        cut: labels.filter((label) => label.scrollWidth > label.clientWidth).map((label) => label.textContent),
      }));
      expect(look.tops.filter((top) => top === look.tops[0]), tab).toHaveLength(2);
      expect(look.cut, tab).toEqual([]);
    }
  });

  test("a phone held sideways and a low laptop window stay as they were", async ({ page }) => {
    const m = await signedIn(page, "en");
    const button = page.locator("#main").getByRole("button", { name: m.app.preview.show, exact: true });
    await page.setViewportSize({ width: 844, height: 390 });
    for (const screen of SCREENS) {
      await open(page, `/en${screen}`);
      await expect(aside(page), screen).toHaveCount(0);
      await expect(button, screen).toHaveCount(0);
      await expect(copy(page), screen).toHaveCount(screen === "/app/design" ? 1 : 0);
      expect((await measured(page)).sideways, screen).toBe(0);
    }
    await page.setViewportSize({ width: 1024, height: 460 });
    for (const screen of SCREENS) {
      await open(page, `/en${screen}`);
      await expect(aside(page), screen).toHaveCount(0);
      await expect(copy(page), screen).toHaveCount(0);
      await expect(button, screen).toBeVisible();
    }
    // The window grows: the column comes and the button goes, at once.
    await page.setViewportSize(SIDEWAYS);
    await expect(aside(page)).toBeVisible();
    await expect(button).toHaveCount(0);
  });

  test("a sheet covers the column on a tablet held upright, and stands beside it held sideways", async ({ page }) => {
    await signedIn(page, "en");
    for (const size of [UPRIGHT, SIDEWAYS]) {
      await page.setViewportSize(size);
      await open(page, "/en/app/editor");
      const { column } = await measured(page);
      if (!column) throw new Error("no column");
      await page.locator("[data-row-edit]").first().click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      await expect.poll(() => sheet.evaluate((element) => element.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
      const boxes = await sheet.evaluate((element) => {
        const scrim = element.previousElementSibling;
        if (!scrim || getComputedStyle(scrim).position !== "fixed") throw new Error("no scrim");
        const [a, b] = [element.getBoundingClientRect(), scrim.getBoundingClientRect()];
        return { sheet: { left: Math.round(a.left), right: Math.round(a.right) }, scrim: { left: Math.round(b.left), right: Math.round(b.right) } };
      });
      if (size === UPRIGHT) {
        expect(boxes.scrim).toEqual({ left: 0, right: size.width });
        expect(boxes.sheet).toEqual({ left: 0, right: size.width });
      } else {
        expect(boxes.scrim.right, "the page beside the sheet is not dimmed").toBe(column.left);
        expect(boxes.sheet.right).toBe(column.left);
        expect(boxes.sheet.left).toBeGreaterThanOrEqual(0);
      }
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    }
  });

  test("a toast stands over the screen, not over the page beside it", async ({ page }) => {
    await signedIn(page, "en");
    await page.setViewportSize(UPRIGHT);
    await open(page, "/en/app/design");
    await page.locator("#main label:has(input[name=poster-template]:not(:checked))").first().click();
    const toast = page.locator('li[data-state="open"]').first();
    await expect(toast).toBeVisible();
    const box = await toast.boundingBox();
    const { column } = await measured(page);
    expect((box?.x ?? 0) + (box?.width ?? Number.POSITIVE_INFINITY)).toBeLessThanOrEqual(column?.left ?? 0);
  });

  test("inside the iPhone app, which draws the bars itself, the column has the whole height", async ({ page }) => {
    await signedIn(page, "en");
    await page.addInitScript(() => {
      // Before the first paint, as the app does it: the root may not be there yet.
      const root = () => document.querySelector("html");
      const mark = () => root()?.setAttribute("data-app", "ios");
      mark();
      new MutationObserver(mark).observe(document, { childList: true });
    });
    await page.setViewportSize(UPRIGHT);
    for (const screen of SCREENS) {
      await open(page, `/en${screen}`);
      await expect(aside(page), screen).toBeVisible();
      const { column, sideways } = await measured(page);
      expect([column?.top, column?.bottom], screen).toEqual([0, UPRIGHT.height]);
      expect(sideways, screen).toBe(0);
    }
  });

  for (const size of [UPRIGHT, SIDEWAYS, { width: 844, height: 390 }]) {
    test(`the loading frame keeps the column's place at ${String(size.width)} × ${String(size.height)}`, async ({ page, browser, baseURL }) => {
      // Without scripts the session is never read: what the server sends is the loading frame.
      const context = await browser.newContext({ javaScriptEnabled: false, viewport: size, ...(baseURL ? { baseURL } : {}) });
      const still = await context.newPage();
      await signedIn(page, "en");
      await page.setViewportSize(size);
      for (const screen of SCREENS) {
        await open(page, `/en${screen}`);
        const real = (await measured(page)).column;
        await still.goto(`/en${screen}`);
        const frame = await still.locator("[data-splash-aside]").boundingBox();
        const shown = frame && { left: Math.round(frame.x), right: Math.round(frame.x + frame.width), top: Math.round(frame.y), bottom: Math.round(frame.y + frame.height), width: Math.round(frame.width) };
        expect(shown, screen).toEqual(real);
      }
      // Home's column still begins at the desk width.
      await still.goto("/en/app");
      await expect(still.locator("[data-splash-aside]")).toBeHidden();
      await context.close();
    });
  }
});
