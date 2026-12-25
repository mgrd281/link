import type { Block } from "@linkyo/blocks";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { largeText } from "./admin-bookings";
import { enterDemoCode } from "./auth";

/**
 * Home and its bar, looked at once more (demo build): the step "Design wählen" is done by choosing a look, also the one
 * every page starts with, and stays done; "Veröffentlichen" has the glyph of its settings row, and its word where there
 * is room; the page's address breaks after the slash only; the tab bar keeps its words apart, also twice as large, and
 * the end of the page, a focused control and a toast stand clear of it then too.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const STORAGE_KEY = "linkyo.demo.v1";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** The longest address an account can have. */
const LONGEST = 30;

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const link = (id: string, title: string): Block => ({ id, type: "link", title, url: `https://example.com/${id}`, visible: true, highlight: false });

/** Signs up and stands in the welcome flow. */
async function signUp(page: Page, locale: Locale, name = `hp-${unique()}`) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  return name;
}

async function skip(page: Page, locale: Locale) {
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip, exact: true }).click();
  await page.waitForURL(`**/${locale}/app`);
}

const step = (page: Page) => page.locator("main section:has(#home-next)");

/** Home's step about the look: open in the list, or among what is done. */
async function expectLook(page: Page, done: boolean) {
  await page.goto("/de/app");
  await expect(step(page)).toBeVisible();
  const { title } = de.app.home.checklist.items.look;
  await expect(step(page).getByRole("button", { name: title, exact: true })).toHaveCount(done ? 0 : 1);
  if (!done) return;
  await step(page).getByRole("button", { name: /^Erledigte anzeigen/ }).click();
  await expect(step(page).getByRole("button", { name: `${title} ${de.app.home.checklist.isDone}`, exact: true })).toBeVisible();
}

/** How many accounts of this browser have the mark of a chosen look (features/app/home/look-chosen.ts). */
const chosenLooks = (page: Page) => page.evaluate(() => Object.keys(window.localStorage).filter((key) => key.startsWith("linkyo.app.lookChosen.")).length);

const template = (page: Page, id: string) => page.locator("main label").filter({ has: page.locator(`input[name=poster-template][value=${id}]`) });

test.describe("the step \"Design wählen\"", () => {
  test("a tap on Nocturne, the look the page has already, is a choice: the step is done and stays done", async ({ page }) => {
    await signUp(page, "de");
    await skip(page, "de");
    await expectLook(page, false);

    // Looking at the screen is no choice, and neither is the filter above the looks.
    await page.goto("/de/app/design");
    await expect(template(page, "nocturne")).toBeVisible();
    await page.getByRole("radio", { name: de.app.design.filter.portfolio, exact: true }).click();
    await expectLook(page, false);

    await page.goto("/de/app/design");
    await expect(page.locator("input[name=poster-template]:checked")).toHaveAttribute("value", "nocturne");
    await template(page, "nocturne").click();
    await expectLook(page, true);

    // Another look and back to the first one: a finished step is never taken back.
    await page.goto("/de/app/design");
    await template(page, "daylight").click();
    await expect(page.locator("input[name=poster-template]:checked")).toHaveAttribute("value", "daylight");
    await template(page, "nocturne").click();
    await expect(page.locator("input[name=poster-template]:checked")).toHaveAttribute("value", "nocturne");
    await expectLook(page, true);
  });

  for (const tab of ["color", "fonts"] as const) {
    test(`so is a tap on what is on already under "${de.app.design.tabs[tab]}"`, async ({ page }) => {
      await signUp(page, "de");
      await skip(page, "de");
      await page.goto(`/de/app/design?tab=${tab}`);
      await page.getByRole("tabpanel").locator("label").filter({ has: page.locator("input[type=radio]:checked") }).first().click();
      await expectLook(page, true);
    });
  }

  for (const key of ["Space", "Enter"] as const) {
    for (const [what, tab, radio] of [
      ["look", "", "input[name=poster-template]:checked"],
      ["colour", "?tab=color", "[role=tabpanel] input[type=radio]:checked"],
      ["typeface", "?tab=fonts", "[role=tabpanel] input[type=radio]:checked"],
    ] as const) {
      test(`${key} on the ${what} that is on already is a choice too`, async ({ page }) => {
        await signUp(page, "de");
        await skip(page, "de");
        await page.goto(`/de/app/design${tab}`);
        const chosen = page.locator(radio).first();
        // Coming to it with Tab is no choice yet.
        await chosen.focus();
        expect(await chosenLooks(page)).toBe(0);
        await page.keyboard.press(key);
        await expect(chosen).toBeChecked();
        await expect.poll(() => chosenLooks(page)).toBe(1);
        await expectLook(page, true);
      });
    }
  }

  /** The look step of the welcome flow, for a page that starts with `suggested`. */
  async function atTheLooks(page: Page, kind: "youtube" | "tiktok", suggested: string) {
    const words = de.app.welcome;
    await signUp(page, "de");
    const next = page.locator("footer").getByRole("button", { name: words.continue, exact: true });
    await page.locator("label").filter({ has: page.locator(`input[name=kind][value=${kind}]`) }).click();
    await next.click();
    await page.getByLabel(words.kinds[kind].name, { exact: true }).fill("Mila Aurel");
    await next.click();
    await expect(page.locator("#welcome-step")).toHaveText(words.steps.look.title);
    await expect(page.locator("input[name=poster-template]:checked")).toHaveAttribute("value", suggested);
    return next;
  }

  test("a tap on Nocturne in the welcome flow is a choice, also when the rest is skipped", async ({ page }) => {
    await atTheLooks(page, "tiktok", "pulse");
    await template(page, "nocturne").click();
    await expect(page.locator("input[name=poster-template]:checked")).toHaveAttribute("value", "nocturne");
    await skip(page, "de");
    await expectLook(page, true);
    // On another device, which has no mark: the kind brought another look, so the page itself says that this one was chosen.
    await page.evaluate(() => Object.keys(window.localStorage).filter((key) => key.startsWith("linkyo.app.lookChosen.")).forEach((key) => window.localStorage.removeItem(key)));
    expect(await chosenLooks(page)).toBe(0);
    await expectLook(page, true);
  });

  for (const goesOn of [true, false]) {
    test(`in the welcome flow ${goesOn ? "going on with the suggested Nocturne is the choice" : "leaving at the looks is none"}`, async ({ page }) => {
      // Nocturne is the look a YouTube page starts with.
      const next = await atTheLooks(page, "youtube", "nocturne");
      if (goesOn) {
        await next.click();
        await expect(page.locator("#welcome-step")).toHaveText(de.app.welcome.steps.links.title);
      }
      await skip(page, "de");
      await expectLook(page, goesOn);
    });
  }
});

/** The demo account with one saved change its visitors do not see, written on a screen that is left at once. */
async function withPrivateChange(page: Page, locale: Locale) {
  // Manual publishing goes on by itself in a new account (ADR 0098): only then is the site at rest.
  await expect.poll(() => page.evaluate((key) => (window.localStorage.getItem(key) ?? "").includes('"release":'), STORAGE_KEY)).toBe(true);
  await page.goto(`/${locale}/app/settings`);
  await expect(page.locator("#main h1").first()).toBeVisible();
  await page.evaluate(
    ([key, block]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { blocks: unknown[] } }> };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      site.page.blocks = [...site.page.blocks, block];
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, link("neu", "Neu")] as const,
  );
}

const bar = (page: Page) => page.locator("header[data-app-hide]");

/** What stands in the bar's row, from the start: nothing overlaps, nothing reaches past the window. */
const barProblems = (page: Page) =>
  bar(page).evaluate((header) => {
    const boxes = [...header.querySelectorAll("a, button")].map((element) => ({ name: element.getAttribute("aria-label") ?? element.textContent, box: element.getBoundingClientRect() })).filter(({ box }) => box.width > 0);
    const found = boxes.filter(({ box }) => box.left < 0 || box.right > window.innerWidth).map(({ name }) => `${name} leaves the window`);
    for (const [index, one] of boxes.entries()) for (const other of boxes.slice(index + 1)) if (one.box.left < other.box.right - 0.5 && other.box.left < one.box.right - 0.5) found.push(`${one.name} over ${other.name}`);
    return found;
  });

test.describe("\"Veröffentlichen\" in the bar of phones and tablets", () => {
  for (const locale of ["de", "en", "ar"] as const) {
    test(`has the glyph of its settings row, and its word from 768 px (${locale})`, async ({ page }) => {
      const m = MESSAGES[locale];
      await signUp(page, locale);
      await skip(page, locale);
      await withPrivateChange(page, locale);
      const button = bar(page).getByRole("button", { name: m.app.publishing.buttonLong, exact: true });
      const word = button.getByText(m.app.publishing.button, { exact: true });

      for (const [width, height, spoken] of [
        [320, 800, false],
        [390, 844, false],
        [767, 1024, false],
        [768, 1024, true],
        [1023, 768, true],
      ] as const) {
        await page.setViewportSize({ width, height });
        // A pushed screen: its way back needs the room on the other side.
        for (const address of ["/app", "/app/settings/visibility"]) {
          await page.goto(`/${locale}${address}`);
          await expect(button).toBeVisible();
          await expect(button.locator("svg.lucide-radio")).toBeVisible();
          await expect(word).toBeVisible({ visible: spoken });
          const box = await button.boundingBox();
          if (!spoken) expect(Math.round(box?.width ?? 0)).toBe(Math.round(box?.height ?? 1));
          expect(await barProblems(page), `${address} at ${String(width)}`).toEqual([]);
        }
      }
      await page.goto(`/${locale}/app/settings`);
      const row = page.locator("main a[href$='/app/settings/publishing']").locator("visible=true").first();
      await expect(row.locator("svg.lucide-radio")).toBeVisible();
      expect((await new AxeBuilder({ page }).withTags(WCAG).include("header[data-app-hide]").analyze()).violations).toEqual([]);
    });
  }
});

/** How the address stands: the lines of its two parts, whether the name is cut, and what is read and seen. */
const addressOf = (card: Locator) =>
  card.evaluate((root) => {
    const line = [...root.querySelectorAll("p[dir=ltr]")].find((element) => element.textContent.includes("/"));
    if (!(line instanceof HTMLElement)) throw new Error("no address");
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    const tops = (from: number, to: number) => {
      const found = new Set<number>();
      let at = 0;
      for (walker.currentNode = line; walker.nextNode(); ) {
        const node = walker.currentNode as Text;
        for (let index = 0; index < node.length; index += 1, at += 1) {
          if (at < from || at >= to) continue;
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          found.add(Math.round(range.getBoundingClientRect().top));
        }
      }
      return found.size;
    };
    const text = line.textContent;
    const slash = text.indexOf("/") + 1;
    const name = line.lastElementChild ?? line;
    const box = line.getBoundingClientRect();
    return {
      text,
      domainLines: tops(0, slash),
      nameLines: tops(slash, text.length),
      cut: name.scrollWidth > name.clientWidth,
      ellipsis: getComputedStyle(name).textOverflow === "ellipsis",
      inside: [...line.children].every((part) => part.getBoundingClientRect().left >= box.left - 0.5 && part.getBoundingClientRect().right <= box.right + 0.5),
    };
  });

/** What is painted of the address outside its line, or under the copy button (a part that clips paints inside itself). */
const strayLetters = (card: Locator, copy: string) =>
  card.evaluate((root, name) => {
    const line = [...root.querySelectorAll("p[dir=ltr]")].find((element) => element.textContent.includes("/"));
    const button = [...root.querySelectorAll("button")].find((element) => (element.getAttribute("aria-label") ?? element.textContent) === name);
    if (!line || !button) return ["no address or no copy button"];
    const room = line.getBoundingClientRect();
    const taken = button.getBoundingClientRect();
    const found: string[] = [];
    for (const part of line.children) {
      const range = document.createRange();
      range.selectNodeContents(part);
      const clip = getComputedStyle(part).overflowX === "visible" ? null : part.getBoundingClientRect();
      for (const box of range.getClientRects()) {
        const left = clip ? Math.max(box.left, clip.left) : box.left;
        const right = clip ? Math.min(box.right, clip.right) : box.right;
        if (left < room.left - 0.5 || right > room.right + 0.5) found.push(`${part.textContent} leaves its line by ${String(Math.round(Math.max(room.left - left, right - room.right)))} px`);
        if (left < taken.right - 0.5 && taken.left < right - 0.5 && box.top < taken.bottom - 0.5 && taken.top < box.bottom - 0.5) found.push(`${part.textContent} lies under the copy button`);
      }
    }
    return found;
  }, copy);

test.describe("the page's address on Home", () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, "each test sets its own window");
  });

  for (const locale of ["de", "ar"] as const) {
    for (const [kind, make, sizes] of [
      ["a name that fits a line of its own", () => `dash${unique()}`.slice(0, 13), [[320, 800, false], [390, 844, false], [768, 1024, false], [1440, 900, false]]],
      ["the longest name, which ends in an ellipsis", () => `die-laengste-adresse-${unique()}`.padEnd(LONGEST, "x").slice(0, LONGEST), [[320, 800, true], [390, 844, true], [768, 1024, true]]],
    ] as const) {
      test(`breaks after the slash only: ${kind} (${locale})`, async ({ page, context }) => {
        const m = MESSAGES[locale];
        const name = await signUp(page, locale, make());
        await skip(page, locale);
        const card = page.locator("main section[aria-labelledby=home-link]");
        for (const [width, height, cut] of sizes) {
          await page.setViewportSize({ width, height });
          await expect(card).toBeVisible();
          const label = `${name} at ${String(width)}`;
          const { text, ...lines } = await addressOf(card);
          expect(text, label).toMatch(new RegExp(`^[a-z.]+/${name}$`));
          expect(lines, label).toEqual({ domainLines: 1, nameLines: 1, cut, ellipsis: true, inside: true });
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), label).toBeLessThanOrEqual(0);
        }
        expect((await new AxeBuilder({ page }).withTags(WCAG).include("main").analyze()).violations).toEqual([]);
        // Cut for the eyes only: all of it is copied.
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await card.getByRole("button", { name: m.app.share.copy, exact: true }).click();
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/${name}$`));
      });
    }

    for (const [size, enlarge] of [
      ["text at 200 %", largeText],
      ["the browser's own letters at 200 %", (page: Page) => page.evaluate(() => document.documentElement.style.setProperty("font-size", "200%"))],
    ] as const) {
      test(`stays in its line beside the copy button with ${size} (${locale})`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 800 });
        await signUp(page, locale);
        await skip(page, locale);
        const card = page.locator("main section[aria-labelledby=home-link]");
        await expect(card).toBeVisible();
        await enlarge(page);
        for (const width of [320, 360, 390]) {
          await page.setViewportSize({ width, height: 800 });
          expect(await strayLetters(card, MESSAGES[locale].app.share.copy), `${String(width)} px`).toEqual([]);
        }
      });
    }
  }
});

/** Which words of the tab bar run into the next one or out of the window, and its height. */
const tabBar = (page: Page) =>
  page.locator("[data-tabbar]").evaluate((bar) => {
    const words = [...bar.querySelectorAll("li")]
      .map((tab) => {
        const range = document.createRange();
        range.selectNodeContents(tab.querySelector("a, button")?.lastChild ?? tab);
        const { left, right, bottom } = range.getBoundingClientRect();
        return { word: tab.textContent, left, right, bottom };
      })
      .sort((a, b) => a.left - b.left);
    const wrong = words.filter(({ left, right, bottom }, index) => left < (words[index - 1]?.right ?? 0) - 0.5 || right > window.innerWidth + 0.5 || bottom > window.innerHeight + 0.5);
    return { wrong: wrong.map(({ word }) => word), height: bar.getBoundingClientRect().height };
  });

/**
 * How far something reaches under the tab bar, in pixels (0 or less: clear of it): the last words of the page, a toast, and of the
 * focused control its upper edge, because one taller than the room above the bar may be cut, never hidden (WCAG 2.4.11).
 */
const underBar = (page: Page, what: "last words" | "focus" | "toast") =>
  page.evaluate((kind) => {
    const bar = document.querySelector("[data-tabbar]")?.getBoundingClientRect().top ?? 0;
    if (kind === "toast") return Math.round((document.querySelector("ol[data-side] > li")?.getBoundingClientRect().bottom ?? Infinity) - bar);
    if (kind === "focus") {
      const { activeElement } = document;
      return activeElement?.closest("main") ? Math.round(activeElement.getBoundingClientRect().top + 1 - bar) : 0;
    }
    const range = document.createRange();
    const walker = document.createTreeWalker(document.querySelector("#main") ?? document.body, NodeFilter.SHOW_TEXT);
    let last = -Infinity;
    while (walker.nextNode()) {
      range.selectNodeContents(walker.currentNode);
      for (const line of range.getClientRects()) if (line.width > 1 && line.height > 1) last = Math.max(last, line.bottom);
    }
    return Math.round(last - bar);
  }, what);

test.describe("the tab bar", () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, "each test sets its own window");
  });

  for (const locale of ["de", "en", "ar"] as const) {
    test(`keeps its words apart and inside the window, at the usual size on one line and at twice the size too (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await signUp(page, locale);
      await skip(page, locale);
      for (const [size, enlarge] of [
        ["the usual size", null],
        ["text at 200 %", largeText],
        ["everything in rem at 200 %", (one: Page) => one.evaluate(() => document.documentElement.style.setProperty("font-size", "200%"))],
      ] as const) {
        await page.goto(`/${locale}/app`);
        await expect(page.locator("[data-tabbar] li")).toHaveCount(5);
        await enlarge?.(page);
        for (const width of [320, 390]) {
          await page.setViewportSize({ width, height: 800 });
          const bar = await tabBar(page);
          expect(bar.wrong, `${size} at ${String(width)} px`).toEqual([]);
          // As it always was: one line, 64 px and its hairline.
          if (!enlarge) expect(bar.height).toBe(65);
        }
      }
    });

    test(`covers neither the end of the page nor a focused control nor a toast, at twice the text size either (${locale})`, async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.setViewportSize({ width: 320, height: 568 });
      await signUp(page, locale);
      await skip(page, locale);
      for (const enlarged of [false, true])
        for (const width of [320, 390]) {
          const label = `${enlarged ? "twice" : "the usual"} size at ${String(width)} px`;
          await page.setViewportSize({ width, height: 568 });
          const open = async (path: string) => {
            await page.goto(`/${locale}${path}`);
            await expect(page.locator("#main h1").first()).toBeVisible();
            await page.waitForLoadState("networkidle");
            if (enlarged) await largeText(page);
          };

          await open("/app/settings");
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await expect.poll(() => underBar(page, "last words"), { message: `the end of Settings, ${label}` }).toBeLessThanOrEqual(0);

          await open("/app/design");
          const behind: string[] = [];
          for (let press = 0; press < 60; press += 1) {
            await page.keyboard.press("Tab");
            if ((await underBar(page, "focus")) > 0) behind.push(await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120) ?? ""));
          }
          expect(behind, `hidden with the focus on Design, ${label}`).toEqual([]);

          await open("/app");
          const copy = page.locator("main section[aria-labelledby=home-link]").getByRole("button", { name: MESSAGES[locale].app.share.copy, exact: true });
          // Right under the header, where a toast at the top would cover the button: it takes the bottom.
          await copy.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 80));
          await copy.click();
          await expect(page.locator("ol[data-side] > li")).toBeVisible();
          expect(await underBar(page, "toast"), `a toast on Home, ${label}`).toBeLessThanOrEqual(0);
        }
    });
  }
});
