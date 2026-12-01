import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

/**
 * The privacy notice and the players of a creator page after the audit of Elijah Buchan's page (ADR 0094,
 * "Privacy notice and players"), on his page in de, en and ar:
 *
 * - item 49: no notice at load; it comes once the visitor scrolls near the videos, where it stays (no slide
 *   in), with two choices that look alike ("Always ask", "Allow YouTube");
 * - item 37: after a choice focus goes back where it came from (else to "Privacy settings") and a status line
 *   says what was saved; a player takes focus when it starts; focus is never left on the page itself;
 * - item 23: one player at a time; after "Always ask" a card is a plain panel with one button, "Play from
 *   YouTube", and the link "Watch on YouTube", readable and whole at 320, 360 and 390 px.
 *
 * No request reaches YouTube: the player's address is answered here.
 */

type Locale = "de" | "en" | "ar";
const LOCALES = ["de", "en", "ar"] as const satisfies readonly Locale[];
const MESSAGES = { de: de.creator, en: en.creator, ar: ar.creator } as const;
const PATH = (locale: Locale) => `/${locale}/p/elijahbuchan`;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** A message with its `<bdi>` tags dropped and its values filled in, as the page shows it. */
const words = (message: string, values: Record<string, string> = {}) =>
  Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), message.replace(/<\/?bdi>/g, ""));
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const notice = (page: Page, locale: Locale) => page.getByRole("region", { name: MESSAGES[locale].privacyLabel });
/** The page's YouTube cards, by their button's name ("Play video from YouTube: …"). */
const cards = (page: Page, locale: Locale) => page.getByRole("button", { name: new RegExp(`^${escape(words(MESSAGES[locale].playVideo, { provider: "YouTube", title: "" }))}`) });
const players = (page: Page) => page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]');

/** The player's address is answered here, so no test reaches YouTube. */
async function fakePlayers(page: Page): Promise<void> {
  await page.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>player</title>" }));
}

/** Scrolls the card into view with a scroll the page notices (the notice waits for both). */
async function near(page: Page, card: Locator): Promise<void> {
  await card.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const before = window.scrollY;
    window.scrollBy({ top: 64, behavior: "instant" });
    if (window.scrollY === before) window.scrollBy({ top: -64, behavior: "instant" });
  });
}

/** What has focus: never the page itself. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return { body: active === null || active === document.body, tag: active?.tagName ?? "", mark: active?.getAttribute("data-test-origin") ?? null, settings: active?.hasAttribute("data-privacy-settings") ?? false };
  });

/** WCAG contrast of an element's text against the panel's fill, both read from the page. */
async function contrast(element: Locator, panel: Locator): Promise<number> {
  const fill = await panel.evaluate((node) => getComputedStyle(node).backgroundColor);
  return element.evaluate((node, under) => {
    const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (color: string) => {
      const [r = 0, g = 0, b = 0] = rgb(color).map((value) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = getComputedStyle(node);
    const background = style.backgroundColor === "rgba(0, 0, 0, 0)" ? under : style.backgroundColor;
    const [a, b] = [luminance(style.color), luminance(background)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }, fill);
}

for (const locale of LOCALES) {
  const t = MESSAGES[locale];
  const always = t.privacyEssential;
  const allow = words(t.privacyAllow, { providers: "YouTube" });

  test(`${locale}: no notice at load; near the videos it comes where it stays, with two choices that look alike`, async ({ page }) => {
    await fakePlayers(page);
    await page.goto(PATH(locale));
    await page.waitForLoadState("networkidle");
    await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
    await near(page, cards(page, locale).first());
    const bar = notice(page, locale);
    await expect(bar).toBeVisible();
    // No slide: it fades in where it stays (nothing moves it), and with reduced motion it is simply there.
    expect(await bar.evaluate((element) => [getComputedStyle(element).animationName, getComputedStyle(element).translate, getComputedStyle(element).transform])).toEqual(["fade-in", "none", "none"]);
    const choices = [bar.getByRole("button", { name: always, exact: true }), bar.getByRole("button", { name: allow, exact: true })];
    const look = (element: Element) => {
      const style = getComputedStyle(element);
      return { border: style.borderTopColor, width: style.borderTopWidth, fill: style.backgroundColor, color: style.color, size: style.fontSize };
    };
    const [askLook, allowLook] = [await choices[0]!.evaluate(look), await choices[1]!.evaluate(look)];
    expect(allowLook).toEqual(askLook);
    expect(allowLook.fill).toBe("rgba(0, 0, 0, 0)");
    await expect(choices[1]!).toHaveAccessibleDescription(/YouTube/);
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
  });

  test(`${locale}: after a choice focus goes back where it came from, and the choice is announced`, async ({ page }) => {
    await fakePlayers(page);
    await page.goto(PATH(locale));
    const card = cards(page, locale).first();
    await near(page, card);
    await expect(notice(page, locale)).toBeVisible();
    // Focus comes into the notice from the first card, and returns there after "Always ask".
    await card.evaluate((element) => element.setAttribute("data-test-origin", "card"));
    await card.focus();
    await notice(page, locale).getByRole("button", { name: always, exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
    expect(await focused(page)).toMatchObject({ body: false, mark: "card" });
    await expect(page.locator('[role="status"]', { hasText: t.privacySavedEssential })).toHaveCount(1);
    expect(await page.evaluate(() => window.localStorage.getItem("linkyo.privacy.v1"))).toBe("essential");
  });
}

test("with reduced motion the notice is simply there, without any animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fakePlayers(page);
  await page.goto(PATH("en"));
  await near(page, cards(page, "en").first());
  const bar = notice(page, "en");
  await expect(bar).toBeVisible();
  expect(await bar.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
});

test("focus that came from nowhere goes to \"Privacy settings\"; the settings' Save returns it too", async ({ page }) => {
  const t = MESSAGES.en;
  await fakePlayers(page);
  await page.goto(PATH("en"));
  await near(page, cards(page, "en").first());
  const bar = notice(page, "en");
  await expect(bar).toBeVisible();
  // Nothing had focus before (the page itself): after "Allow YouTube" focus lands on the footer's "Privacy settings".
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await bar.getByRole("button", { name: "Allow YouTube", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
  expect(await focused(page)).toMatchObject({ body: false, settings: true });
  await expect(page.locator('[role="status"]', { hasText: words(t.privacySavedMedia, { providers: "YouTube" }) })).toHaveCount(1);

  // Reopened from the footer by keyboard; into the settings; Save by keyboard: focus back on the footer's button.
  await page.keyboard.press("Enter");
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: t.privacyManage, exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(bar).toHaveAttribute("data-privacy-notice", "settings");
  expect(await focused(page)).toMatchObject({ body: false });
  await bar.getByRole("switch", { name: t.privacyMedia }).focus();
  await page.keyboard.press("Space");
  await bar.getByRole("button", { name: t.privacySave }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
  expect(await focused(page)).toMatchObject({ body: false, settings: true });
  await expect(page.locator('[role="status"]', { hasText: t.privacySavedEssential })).toHaveCount(1);
});

test("a started player takes focus, and starting another returns the first to its poster", async ({ page }) => {
  await fakePlayers(page);
  await page.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "media"));
  await page.goto(PATH("en"));
  const first = cards(page, "en").first();
  const name = await first.evaluate((element) => element.textContent);
  await first.scrollIntoViewIfNeeded();
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(players(page)).toHaveCount(1);
  expect(await focused(page)).toMatchObject({ body: false, tag: "IFRAME" });
  const second = cards(page, "en").first();
  await second.scrollIntoViewIfNeeded();
  await second.click();
  // One player on the page: the first is its poster again.
  await expect(players(page)).toHaveCount(1);
  await expect(cards(page, "en").filter({ hasText: name })).toHaveCount(1);
  expect(await focused(page)).toMatchObject({ body: false, tag: "IFRAME" });
});

test("small cards name YouTube in their one chip (\"YouTube · 8:05\"), with no corner over the picture", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PATH("en"));
  await expect(page.getByText(/^From YouTube$/)).toHaveCount(0);
  const chips = page.locator("button span[dir='ltr']").filter({ hasText: /^YouTube\s*·\s*\d+:\d{2}$/ });
  expect(await chips.count()).toBeGreaterThan(0);
});

for (const locale of LOCALES) {
  const t = MESSAGES[locale];
  for (const width of [320, 360, 390]) {
    test(`${locale} at ${String(width)} px: after "Always ask" a short is a plain panel, its words whole and readable`, async ({ page }) => {
      await fakePlayers(page);
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
      await page.goto(PATH(locale));
      await page.evaluate(() => document.fonts.ready);
      const card = cards(page, locale).first();
      await card.scrollIntoViewIfNeeded();
      await card.click();
      const panel = page.locator("[data-video-ask]");
      await expect(panel).toHaveCount(1);
      // No picture under the words: the creator's surface.
      await expect(panel.locator("img")).toHaveCount(0);
      const play = panel.getByRole("button", { name: words(t.askPlay, { provider: "YouTube" }) });
      const watch = panel.getByRole("link", { name: words(t.askOpen, { provider: "YouTube" }) });
      await expect(play).toBeFocused();
      await expect(watch).toBeVisible();
      await expect(watch).toHaveAttribute("href", /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/);
      // Whole: the button holds its words, and both controls stand inside the panel.
      // (Its words' box, not the button's scroll size: on a touch screen the target's extension reaches 2 px past it.)
      expect(
        await play.evaluate((element) => {
          const [outer, words] = [element.getBoundingClientRect(), element.querySelector("span")?.getBoundingClientRect()];
          return words !== undefined && words.width > 0 && words.left >= outer.left - 0.5 && words.right <= outer.right + 0.5 && words.top >= outer.top - 0.5 && words.bottom <= outer.bottom + 0.5;
        }),
      ).toBe(true);
      const inside = await panel.evaluate((element) => {
        const outer = element.getBoundingClientRect();
        return [...element.querySelectorAll("button, a")].every((control) => {
          const box = control.getBoundingClientRect();
          return box.top >= outer.top - 0.5 && box.bottom <= outer.bottom + 0.5 && box.left >= outer.left - 0.5 && box.right <= outer.right + 0.5;
        });
      });
      expect(inside).toBe(true);
      expect(await play.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(40);
      // Readable (WCAG 1.4.3): the link on the panel, the button's label on its fill.
      expect(await contrast(watch, panel)).toBeGreaterThanOrEqual(4.5);
      expect(await contrast(play, panel)).toBeGreaterThanOrEqual(4.5);
      // The button loads the player, and focus goes into it.
      await page.keyboard.press("Enter");
      await expect(players(page)).toHaveCount(1);
      expect(await focused(page)).toMatchObject({ body: false, tag: "IFRAME" });
    });
  }
}
