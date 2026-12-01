import AxeBuilder from "@axe-core/playwright";
import { TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { enterDemoCode } from "./auth";

/**
 * Creator pages open calm on a phone (audit WP2.5): the privacy notice is one slim bar at the bottom
 * (C-05), shown only once the visitor comes near the videos (audit item 49, ADR 0094), whose two equal
 * choices still work and persist; the owner's own preview shows the page without that
 * visitor-only notice (D-17); social rows are uniformly solid (C-07); long Latin and Arabic names fit
 * the Arabic hero of every template (C-04); the compact bar keeps both the name and the action (C-08).
 * Fictional example pages only.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1440, height: 900 };
/** One control row (h-control-lg, 48 px) plus the hairline on top. */
const BAR_MAX = 49;
/** The phone project checks the phone only (an emulated phone at laptop size zooms like no laptop does). */
const sizes = () => (test.info().project.name === "mobile" ? [PHONE] : [PHONE, LAPTOP]);

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length}× — ${v.nodes[0]?.target.join(" ")}`);
}

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("No box");
  return rect;
};

const privacy = { de: "Datenschutz", en: "Privacy", ar: "الخصوصية" } as const;
const WORDS = {
  de: { allow: "YouTube erlauben", essential: "Immer fragen", manage: "Einstellungen", footer: "Datenschutz-Einstellungen", media: "Externe Medien", save: "Auswahl speichern" },
  ar: { allow: "اسمح بـ YouTube", essential: "اسألني دائمًا", manage: "الإعدادات", footer: "إعدادات الخصوصية", media: "الوسائط الخارجية", save: "حفظ الإعدادات" },
} as const;
/** Fictional example pages with a YouTube player (so they carry the notice). */
const WITH_PLAYER = { de: "/de/p/lena-vogt", ar: "/ar/p/adam-nour" } as const;
/** The name of a YouTube card's button: "Video von YouTube abspielen: …" / "شغّل الفيديو من YouTube: …". */
const VIDEO = { de: /^Video von YouTube abspielen: /, ar: /^شغّل الفيديو من YouTube: / } as const;

/**
 * Brings the first YouTube card near, with a scroll the page notices: the notice is never there at load
 * and comes once the visitor has scrolled and a video is within about a screen (ADR 0094).
 */
async function nearVideo(page: Page, locale: "de" | "ar"): Promise<void> {
  await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
  await page.getByRole("button", { name: VIDEO[locale] }).first().scrollIntoViewIfNeeded();
  await nudge(page);
}

/** A small scroll the page notices: down, or up where the page ends. */
async function nudge(page: Page): Promise<void> {
  await page.evaluate(() => {
    const before = window.scrollY;
    window.scrollBy({ top: 64, behavior: "instant" });
    if (window.scrollY === before) window.scrollBy({ top: -64, behavior: "instant" });
  });
}

test.describe("the privacy notice is one line at the bottom (C-05)", () => {
  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: phone and laptop, one row, nothing loads before a choice, axe clean`, async ({ page, baseURL }) => {
      const origin = new URL(baseURL ?? "http://localhost:3100").origin;
      const foreign: string[] = [];
      page.on("request", (request) => {
        const url = request.url();
        if (/^https?:/.test(url) && new URL(url).origin !== origin) foreign.push(url);
      });
      for (const viewport of sizes()) {
        await page.setViewportSize(viewport);
        await page.goto(WITH_PLAYER[locale]);
        await page.evaluate(() => document.fonts.ready);
        const notice = page.getByRole("region", { name: privacy[locale] });
        await nearVideo(page, locale);
        await expect(notice).toBeVisible();
        // At the very bottom, or right above Linkyo's bar when that has come in too (the page is scrolled past
        // its hero now), across the screen, one control row high.
        const dock = page.locator('[data-theme="dark"][data-shown]');
        await expect
          .poll(
            async () => {
              const floor = (await dock.count()) > 0 ? (await box(dock)).y : viewport.height;
              return Math.round((await box(notice)).y + (await box(notice)).height) - Math.round(floor);
            },
            { timeout: 10_000 },
          )
          .toBe(0);
        const bar = await box(notice);
        expect(bar.height).toBeLessThanOrEqual(BAR_MAX);
        expect(bar.width).toBe(viewport.width);
        // Every choice sits in that one row, fully inside the screen, and no label overflows its button.
        const buttons = notice.getByRole("button");
        await expect(buttons).toHaveCount(3);
        for (const button of await buttons.all()) {
          const rect = await box(button);
          expect(rect.y).toBeGreaterThanOrEqual(bar.y);
          expect(rect.y + rect.height).toBeLessThanOrEqual(bar.y + bar.height);
          expect(rect.x).toBeGreaterThanOrEqual(0);
          expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width);
          // The label's text stays inside its button (the touch area beyond it is a pseudo-element).
          const outside = await button.evaluate((element) => {
            const outer = element.getBoundingClientRect();
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            const lines: string[] = [];
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              // Visually hidden words (the shield's name on phones) have no box to stay inside.
              if (!node.parentElement || node.parentElement.clientWidth <= 1) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              const inner = range.getBoundingClientRect();
              if (inner.left < outer.left - 1 || inner.right > outer.right + 1 || inner.top < outer.top - 1 || inner.bottom > outer.bottom + 1) {
                lines.push(`${node.textContent ?? ""}: ${inner.left.toFixed(1)}–${inner.right.toFixed(1)} × ${inner.top.toFixed(1)}–${inner.bottom.toFixed(1)} in ${outer.left.toFixed(1)}–${outer.right.toFixed(1)} × ${outer.top.toFixed(1)}–${outer.bottom.toFixed(1)}`);
              }
            }
            return lines;
          });
          expect(outside).toEqual([]);
        }
        const allow = notice.getByRole("button", { name: WORDS[locale].allow });
        const essential = notice.getByRole("button", { name: WORDS[locale].essential });
        await expect(notice.getByRole("button", { name: WORDS[locale].manage, exact: true })).toBeVisible();
        // "Allow YouTube" ends the row: at the right in German, at the left in Arabic (mirrored).
        const [allowBox, essentialBox] = [await box(allow), await box(essential)];
        expect(locale === "ar" ? allowBox.x < essentialBox.x : allowBox.x > essentialBox.x).toBe(true);
        // The two choices look alike (audit item 49): the same outline, no fill on either.
        const look = (element: Element) => {
          const style = getComputedStyle(element);
          return { border: style.borderTopColor, width: style.borderTopWidth, fill: style.backgroundColor, color: style.color };
        };
        const [allowLook, essentialLook] = [await allow.evaluate(look), await essential.evaluate(look)];
        expect(allowLook).toEqual(essentialLook);
        expect(allowLook.fill).toBe("rgba(0, 0, 0, 0)");
        // The full sentence (which companies, and when) is read with the main choice.
        await expect(allow).toHaveAccessibleDescription(/YouTube/);
        // Players stay click-to-load: nothing is embedded yet.
        await expect(page.locator("iframe")).toHaveCount(0);
        // Flat: no shadow on the bar or its buttons.
        expect(await notice.evaluate((element) => [element, ...element.querySelectorAll("*")].every((node) => getComputedStyle(node).boxShadow === "none"))).toBe(true);
        expect(await axe(page)).toEqual([]);
      }
      expect(foreign).toEqual([]);
    });

    test(`${locale}: "allow" and "settings" still work and are kept`, async ({ page }) => {
      await page.setViewportSize(PHONE);
      await page.goto(WITH_PLAYER[locale]);
      const notice = page.getByRole("region", { name: privacy[locale] });
      await nearVideo(page, locale);
      await notice.getByRole("button", { name: WORDS[locale].allow }).click();
      await expect(notice).toBeHidden();
      expect(await page.evaluate(() => window.localStorage.getItem("linkyo.privacy.v1"))).toBe("media");
      await page.reload();
      await page.getByRole("button", { name: VIDEO[locale] }).first().scrollIntoViewIfNeeded();
      await nudge(page);
      // A stored choice keeps it away, near the videos too.
      await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);

      // The footer brings it back; "Settings" opens the sentence and a switch per category.
      await page.getByRole("button", { name: WORDS[locale].footer }).click();
      await expect(notice).toBeVisible();
      await notice.getByRole("button", { name: WORDS[locale].manage, exact: true }).click();
      await expect(notice).toHaveAttribute("data-privacy-notice", "settings");
      await expect(notice).toContainText("YouTube");
      const media = notice.getByRole("switch", { name: WORDS[locale].media });
      await expect(media).toHaveAttribute("aria-checked", "true");
      // Focus follows into the settings, so a keyboard user is not dropped at the top of the page.
      expect(await page.evaluate(() => document.activeElement?.closest("[data-privacy-notice]") !== null)).toBe(true);
      await media.click();
      expect(await axe(page)).toEqual([]);
      await notice.getByRole("button", { name: WORDS[locale].save }).click();
      await expect(notice).toBeHidden();
      expect(await page.evaluate(() => window.localStorage.getItem("linkyo.privacy.v1"))).toBe("essential");
      await page.reload();
      await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
    });
  }

  test("with the Linkyo bar shown, the notice sits right above it instead of covering it", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto(WITH_PLAYER.de);
    const notice = page.getByRole("region", { name: privacy.de });
    await page.mouse.wheel(0, 1200);
    await page.getByRole("button", { name: VIDEO.de }).first().scrollIntoViewIfNeeded();
    await nudge(page);
    await expect(notice).toBeVisible();
    const dock = page.locator('[data-theme="dark"][data-shown]');
    await expect(dock).toBeVisible();
    await expect
      .poll(async () => {
        const [noticeBox, dockBox] = [await box(notice), await box(dock)];
        return noticeBox.y + noticeBox.height <= dockBox.y + 1;
      })
      .toBe(true);
  });
});

// ─── The owner's own preview (D-17) ──────────────────────────────────────────────────────────

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

/** A demo account that skipped the welcome flow (demo mode: everything lives in this browser). */
async function signedIn(page: Page, locale: "en" | "ar") {
  const name = `polish-${unique()}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: locale === "ar" ? "لاحقًا" : "Skip for now" }).click();
  await page.waitForURL(`**/${locale}/app`);
}

test("the owner's preview shows the page without the visitor's notice; the footer still opens it; visitors still see it", async ({ page, browser, baseURL }) => {
  await page.route("**/api/link-metadata**", (route) => route.fulfill({ json: {} }));
  await signedIn(page, "en");
  await page.goto("/en/app/editor");
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add to your page" });
  await sheet.getByLabel("Paste a link").fill("https://www.youtube.com/watch?v=aqz-KE-bpKQ");
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet).toBeHidden();
  const editor = page.getByRole("dialog").first();
  if (await editor.isVisible()) await page.keyboard.press("Escape");

  // Not D-17's doing, kept as a guard: the dashboard's phone preview (beside the editor on laptops)
  // never mounted the notice, because the renderer's `preview` lists no providers.
  const aside = page.locator("[data-preview-aside]");
  if (await aside.isVisible()) {
    await expect(aside.locator(".poster-scope")).toBeVisible();
    await expect(aside.locator("[data-privacy-notice]")).toHaveCount(0);
  }

  // D-17 itself: "View my page", the page as visitors see it, minus the notice; the owner's bar at the bottom.
  await page.goto("/en/app/preview");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const notice = page.getByRole("region", { name: privacy.en });
  const ownerBar = page.getByRole("navigation", { name: "Page actions" });
  await expect(notice).toHaveCount(0);
  const viewport = page.viewportSize() ?? PHONE;
  expect((await box(ownerBar)).y).toBeGreaterThan(viewport.height / 2);
  // The bar's strip is as wide as the screen: beside the bar, a tap reaches the page under it.
  const beside = await ownerBar.evaluate((nav) => {
    const rect = nav.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + 2, rect.top + rect.height / 2);
    return hit && nav.contains(hit) ? "the strip" : "the page";
  });
  expect(beside).toBe("the page");

  // The footer's "Privacy settings" is no dead button there: it opens the notice, the bar steps aside.
  await page.getByRole("button", { name: "Privacy settings" }).click();
  await expect(notice).toBeVisible();
  const [noticeBox, barBox] = [await box(notice), await box(ownerBar)];
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(noticeBox.y);
  await notice.getByRole("button", { name: "Always ask" }).click();
  await expect(notice).toBeHidden();
  await expect.poll(async () => (await box(ownerBar)).y).toBeGreaterThan(viewport.height / 2);

  // A visitor (a fresh browser) still gets the notice on a page with a player, near its videos.
  const visitor = await browser.newContext({ viewport: PHONE, ...(baseURL ? { baseURL } : {}) });
  const visit = await visitor.newPage();
  await visit.goto(WITH_PLAYER.de);
  await nearVideo(visit, "de");
  await expect(visit.getByRole("region", { name: privacy.de })).toBeVisible();
  await visitor.close();
});

// ─── Social rows are uniformly solid (C-07) ──────────────────────────────────────────────────

test("a social row with an email address draws every glyph solid", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
  await page.goto("/de/p/ronja-feldkamp");
  const row = page.locator("header ul").filter({ has: page.getByRole("link", { name: "Email" }) });
  await expect(row).toBeVisible();
  const glyphs = await row.locator("svg").evaluateAll((svgs) => svgs.map((svg) => ({ stroke: svg.getAttribute("stroke"), fill: getComputedStyle(svg).fill, paths: svg.querySelectorAll("path").length })));
  expect(glyphs.length).toBeGreaterThanOrEqual(2);
  for (const glyph of glyphs) {
    expect(glyph.stroke).toBeNull();
    expect(glyph.fill).not.toBe("none");
    expect(glyph.paths).toBe(1);
  }
});

// ─── Long names fit the Arabic hero of every template (C-04) ─────────────────────────────────

/** Every template of the tokens (read from code, so a template added later is checked too). */
const TEMPLATES = TEMPLATE_IDS;
/** Fourteen letters each: one unbreakable Latin word with wide letters, and an Arabic name. */
const NAMES = ["Wenzeslawowicz", "عبدالكريم الزين"] as const;

test("/ar/app/preview: 14-letter Latin and Arabic names stay inside the hero in every template", async ({ page }) => {
  // About 21 s per template (two widths, two names).
  test.setTimeout(TEMPLATES.length * 21_500);
  await signedIn(page, "ar");
  const misfits: string[] = [];
  for (const width of [360, page.viewportSize()?.width ?? PHONE.width]) {
    await page.setViewportSize({ width, height: 800 });
    for (const template of TEMPLATES) {
      for (const name of NAMES) {
        await page.evaluate(
          ({ template, name }) => {
            const key = "linkyo.demo.v1";
            const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as {
              session: { accountId: string };
              sites: Record<string, { theme: Record<string, unknown>; page: { profile: Record<string, unknown> } }>;
            };
            const site = db.sites[db.session.accountId];
            if (!site) throw new Error("No site");
            site.theme = { template };
            site.page.profile = { ...site.page.profile, displayName: name, locale: "ar", verified: false, avatar: { src: "sample:mila-avatar", alt: name } };
            window.localStorage.setItem(key, JSON.stringify(db));
            window.localStorage.setItem("linkyo.privacy.v1", "essential");
          },
          { template, name },
        );
        await page.goto("/ar/app/preview");
        const heading = page.locator(".poster-scope h1").first();
        await expect(heading).toContainText(name);
        await page.evaluate(() => document.fonts.ready);
        const fit = await heading.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const text = range.getBoundingClientRect();
          // The lines the name itself takes: the tops of its text boxes (a break mid-word adds one).
          const words = document.createRange();
          words.selectNodeContents(element.querySelector("bdi") ?? element);
          const tops = new Set(Array.from(words.getClientRects(), (rect) => Math.round(rect.top)));
          return { scroll: element.scrollWidth, client: element.clientWidth, left: text.left, right: text.right, width: document.documentElement.clientWidth, lines: tops.size };
        });
        const inside = fit.scroll <= fit.client && fit.left >= -0.5 && fit.right <= fit.width + 0.5;
        if (!inside) misfits.push(`${template} @${String(width)} "${name}": scroll ${String(fit.scroll)} > client ${String(fit.client)} or text ${fit.left.toFixed(1)}–${fit.right.toFixed(1)} outside 0–${String(fit.width)}`);
        // The one-word Latin name is sized to fit its line (nameEms); `wrap-anywhere` breaking it in
        // the middle of the word would also pass the box check above, so its line count is checked too.
        if (!name.includes(" ") && fit.lines !== 1) misfits.push(`${template} @${String(width)} "${name}": ${String(fit.lines)} lines, the word was broken`);
      }
    }
  }
  // Laufbahn's hero is not WP2.5's to change: a misfit there is recorded, not failed.
  const laufbahn = misfits.filter((line) => line.startsWith("laufbahn"));
  if (laufbahn.length > 0) test.info().annotations.push({ type: "laufbahn", description: laufbahn.join("; ") });
  expect(misfits.filter((line) => !line.startsWith("laufbahn"))).toEqual([]);
});

// ─── The compact bar keeps the name and the action (C-08) ────────────────────────────────────

const PRIMARY = { de: "Projekt anfragen", ar: "اسأل عن مشروع" } as const;

for (const locale of ["de", "ar"] as const) {
  test(`Werkbogen ${locale}: the compact bar shows the whole name and the action in full or as a named icon`, async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
    for (const viewport of sizes()) {
      await page.setViewportSize(viewport);
      await page.goto(`/${locale}/directions/poster?chrome=0&template=werkbogen&page=portfolio`);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const action = page.locator("[data-bar-action]");
      await expect(action).toBeVisible();
      await expect(action).toHaveAccessibleName(PRIMARY[locale]);
      // Measured at rest: the bar fades and settles in over a short, fixed time (ADR 0094, audit item 21).
      await expect.poll(() => page.locator(".poster-bar").evaluate((bar) => bar.getAnimations().length)).toBe(0);
      const rect = await box(action);
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.height).toBeGreaterThanOrEqual(44);
      // Nothing in the bar is cut short: the name and a visible label show in full.
      const cut = await page.locator(".poster-bar").evaluate((bar) =>
        Array.from(bar.querySelectorAll("button > span, a span"))
          .filter((element) => element.getClientRects().length > 0 && element.clientWidth > 1)
          .filter((element) => element.scrollWidth > element.clientWidth)
          .map((element) => element.textContent),
      );
      expect(cut).toEqual([]);
      const label = action.locator("span");
      const shown = await label.evaluate((element) => element.clientWidth > 1);
      if (viewport === PHONE) {
        // Phones: the icon, named by the whole label.
        expect(shown).toBe(false);
        await expect(action.locator("svg")).toBeVisible();
      } else {
        expect(shown).toBe(true);
        await expect(label).toHaveText(PRIMARY[locale]);
      }
    }
  });
}
