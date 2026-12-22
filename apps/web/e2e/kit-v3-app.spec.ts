import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { applyCell, axe, AXE_TAGS, capture, cellName, matrix, settle, type Cell, type MatrixLocale } from "./matrix";

/**
 * Kit v3 (ADR 0127, D2.2) on /design, section 11: the field shell, the textarea, tabs on the segmented track, the
 * sheet, cards, radio cards, banners, empty states, hover fills and floating frames, and the creator tone.
 *
 * - SA-3: axe (WCAG 2.2 AA) on the section in de, en and ar, light and dark, with motion both ways; again with the
 *   console palette (`data-console="frame"` set on `main` by the test, as the dashboard shell sets it), and on the
 *   open sheet.
 * - SA-4: forced colours. axe runs without its contrast rule there: the system's palette sets every colour, and axe
 *   reads the author's text colour beside the forced background (white on white in Laufbahn dark, which is drawn as
 *   CanvasText on Canvas). The chosen tab, the chosen radio card (the radio's dot, or the creator tone's check glyph
 *   and its 2 px frame) and keyboard focus stay visible without colour.
 * - Keyboard: tabs follow the arrow keys (mirrored in Arabic), radio cards skip the unavailable size, the sheet opens
 *   with Enter, takes the focus, closes with Escape and gives the focus back.
 * - Reduced motion: nothing in the section moves or fades (a colour may still ease); with motion, a tab's panel fades
 *   in once.
 * - On a touch phone every control in the section has a 44 × 44 px hit area.
 */

const WORDS = { de: de.design.kitV3, en: en.design.kitV3, ar: ar.design.kitV3 } as const;
const PHASE = "d2-kit-v3";

/**
 * Waits until React has hydrated the whole kit: every element in the section carries React's fiber, then two frames,
 * so the hydration has been committed. Before that a click is the browser's alone. The network going quiet is not
 * enough on a busy machine: the sheet's button took the focus and the sheet stayed shut in 2 of 32 runs.
 */
async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const elements = [...document.querySelectorAll("#kitV3 *")];
    return elements.length > 0 && elements.every((element) => Object.keys(element).some((key) => key.startsWith("__reactFiber")));
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function openKit(page: Page, cell: Cell, options: { console?: boolean } = {}): Promise<Locator> {
  await applyCell(page, cell);
  await page.goto(`/${cell.locale}/design#kitV3`);
  const section = page.locator("#kitV3");
  await expect(section.getByRole("tablist")).toBeVisible();
  // The specimens are an island of their own: wait for its code, so keys and clicks reach React.
  await page.waitForLoadState("networkidle");
  await hydrated(page);
  if (options.console) await page.locator("main").evaluate((main) => main.setAttribute("data-console", "frame"));
  await settle(page);
  return section;
}

/** The [r, g, b] of a computed colour; `rgb()`, `rgba()` and `color(srgb …)` alike. */
function channels(color: string): number[] {
  const numbers = color.match(/[\d.]+/g)?.map(Number) ?? [];
  return color.startsWith("color(") ? numbers.slice(0, 3).map((value) => value * 255) : numbers.slice(0, 3);
}

test.describe("kit v3: axe", () => {
  for (const cell of matrix()) {
    test(`section ${cellName(cell)}`, async ({ page }) => {
      await openKit(page, cell);
      expect(await axe(page, "#kitV3")).toEqual([]);
      if (cell.motion === "reduce" && cell.locale !== "en") await capture(page, PHASE, "kit", cell);
    });
  }

  for (const cell of matrix({ locales: ["de", "ar"], motions: ["reduce"] })) {
    test(`console palette ${cellName(cell)}`, async ({ page }) => {
      const section = await openKit(page, cell, { console: true });
      expect(await axe(page, "#kitV3")).toEqual([]);
      // The pieces resolve to the console's black and grey: the primary action has no hue there.
      const [r = 0, g = 0, b = 0] = channels(
        await section
          .getByRole("button", { name: WORDS[cell.locale].empty.action })
          .evaluate((button) => getComputedStyle(button).backgroundColor),
      );
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(4);
      // The chosen radio card's dot too: the console's grey, not the browser's blue.
      const accent = await section.locator("fieldset").first().getByRole("radio", { checked: true }).evaluate((radio) => getComputedStyle(radio).accentColor);
      expect(accent).not.toBe("auto");
      const [ar = 0, ag = 0, ab = 0] = channels(accent);
      expect(Math.max(ar, ag, ab) - Math.min(ar, ag, ab)).toBeLessThanOrEqual(4);
      await capture(page, PHASE, "kit-console", cell);
    });
  }

  for (const cell of matrix({ locales: ["de", "ar"], motions: ["reduce"] })) {
    test(`open sheet ${cellName(cell)}`, async ({ page }) => {
      const section = await openKit(page, cell);
      await section.getByRole("button", { name: WORDS[cell.locale].sheet.open }).click();
      const sheet = page.getByRole("dialog", { name: WORDS[cell.locale].sheet.sheetTitle });
      await expect(sheet).toBeVisible();
      await settle(page);
      expect(await axe(page, '[role="dialog"]')).toEqual([]);
    });
  }
});

test.describe("kit v3: forced colours", () => {
  for (const cell of matrix({ locales: ["de", "ar"], motions: [], forcedColors: true })) {
    test(cellName(cell), async ({ page }) => {
      const section = await openKit(page, cell);
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).disableRules(["color-contrast"]).include("#kitV3").analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);

      // The chosen tab keeps an outline; the others have none.
      const tabs = section.getByRole("tab");
      const outlines = await tabs.evaluateAll((all) => all.map((tab) => [tab.getAttribute("aria-selected"), getComputedStyle(tab).outlineStyle]));
      for (const [selected, outline] of outlines) expect(outline === "none", `tab selected=${String(selected)}`).toBe(selected !== "true");

      // The plain radio card keeps the system's radio (its dot); the creator tone keeps its check and its 2 px frame.
      const plain = section.locator("fieldset").first().getByRole("radio", { checked: true });
      await expect(plain).toBeVisible();
      const creatorCards = section.locator("figure fieldset").first().locator("label");
      const rows = await creatorCards.evaluateAll((labels) =>
        labels.map((label) => ({
          checked: label.querySelector("input")?.checked ?? false,
          check: getComputedStyle(label.querySelector("svg:last-of-type") ?? label).visibility,
          frame: parseFloat(getComputedStyle(label).borderTopWidth),
        })),
      );
      expect(rows.filter((row) => row.checked)).toHaveLength(1);
      for (const row of rows) {
        expect(row.check).toBe(row.checked ? "visible" : "hidden");
        expect(row.frame).toBeGreaterThanOrEqual(2);
      }

      // Keyboard focus shows as an outline (the focus ring is an outline in forced colours too).
      await tabs.first().focus();
      await page.keyboard.press(cell.locale === "ar" ? "ArrowLeft" : "ArrowRight");
      const focused = section.getByRole("tab").nth(1);
      await expect(focused).toBeFocused();
      expect(await focused.evaluate((tab) => getComputedStyle(tab).outlineStyle)).not.toBe("none");
      await capture(page, PHASE, "kit-forced", cell);
    });
  }
});

test.describe("kit v3: keyboard", () => {
  for (const locale of ["de", "ar"] as const satisfies readonly MatrixLocale[]) {
    test(`${locale}: tabs, radio cards and the sheet`, async ({ page }) => {
      const words = WORDS[locale];
      const section = await openKit(page, { locale, scheme: "light", motion: "reduce" });

      // Tabs: the arrow that points forward in the writing direction moves to the next tab and shows its panel.
      await section.getByRole("tab", { name: words.tabs.tab.about }).focus();
      await page.keyboard.press(locale === "ar" ? "ArrowLeft" : "ArrowRight");
      await expect(section.getByRole("tab", { name: words.tabs.tab.links })).toBeFocused();
      await expect(section.getByRole("tab", { name: words.tabs.tab.links })).toHaveAttribute("aria-selected", "true");
      await expect(section.getByRole("tabpanel")).toHaveText(words.tabs.panel.links);
      await page.keyboard.press("End");
      await expect(section.getByRole("tab", { name: words.tabs.tab.contact })).toHaveAttribute("aria-selected", "true");

      // Radio cards: one tab stop, arrows move the choice and skip the sold-out size (said in words).
      const group = section.locator("fieldset").first();
      await expect(group.getByText(words.radio.soldOut)).toBeVisible();
      await expect(group.locator('input[value="l"]')).toBeDisabled();
      await group.getByRole("radio", { checked: true }).focus();
      await page.keyboard.press("ArrowDown");
      await expect(group.locator('input[value="s"]')).toBeChecked();
      await page.keyboard.press("ArrowUp");
      await expect(group.locator('input[value="m"]')).toBeChecked();
      // The chosen card: a 2 px frame in primary, and the radio's dot in the same token (never the browser's blue).
      const chosenCard = group.locator("label:has(input:checked)");
      const [accent, frame, width] = await chosenCard.evaluate((label) => {
        const style = getComputedStyle(label);
        return [getComputedStyle(label.querySelector("input") ?? label).accentColor, style.borderTopColor, style.borderTopWidth];
      });
      expect([accent, width]).toEqual([frame, "2px"]);
      expect(await group.locator("label:not(:has(input:checked))").first().evaluate((label) => getComputedStyle(label).borderTopWidth)).toBe("1px");

      // The sheet: Enter opens it, the focus goes in, Escape closes it and the focus comes back.
      const opener = section.getByRole("button", { name: words.sheet.open });
      await opener.focus();
      await page.keyboard.press("Enter");
      const sheet = page.getByRole("dialog", { name: words.sheet.sheetTitle });
      await expect(sheet).toBeVisible();
      expect(await sheet.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(opener).toBeFocused();
    });
  }
});

test.describe("kit v3: motion", () => {
  /** The animations running inside an element right after `act`. */
  async function animationsAfter(page: Page, scope: string, act: () => Promise<void>): Promise<string[]> {
    await act();
    return page.evaluate(
      (selector) =>
        document
          .getAnimations()
          .filter((animation) => {
            const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
            return target instanceof Element && target.closest(selector) !== null;
          })
          .map((animation) => (animation instanceof CSSAnimation ? animation.animationName : animation instanceof CSSTransition ? `transition ${animation.transitionProperty}` : "script")),
      scope,
    );
  }

  for (const motion of ["reduce", "no-preference"] as const) {
    test(`de, motion ${motion}: the tab panel fades once at most, the sheet moves only with motion`, async ({ page }) => {
      const words = WORDS.de;
      const section = await openKit(page, { locale: "de", scheme: "light", motion });
      const panel = await animationsAfter(page, "#kitV3 [role=tabpanel]", () => section.getByRole("tab", { name: words.tabs.tab.contact }).click());
      if (motion === "reduce") expect(panel).toEqual([]);
      else expect(panel.filter((name) => !name.startsWith("transition "))).toHaveLength(1);

      const sheet = await animationsAfter(page, '[role="dialog"]', async () => {
        await section.getByRole("button", { name: words.sheet.open }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
      });
      // Under reduced motion only colours ease (a field's frame as the focus lands in it): nothing moves or fades.
      const moving = sheet.filter((name) => !/^transition (?:color|background-color|border-color|border-\w+-color|outline-color|fill|stroke)$/.test(name));
      if (motion === "reduce") expect(moving).toEqual([]);
      else expect(moving.length).toBeGreaterThan(0);
    });
  }
});

test("kit v3: every control has a 44 × 44 px hit area on a touch phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Measures what a finger reaches: the mobile project is a touch phone");
  await openKit(page, { locale: "de", scheme: "light", motion: "reduce" });
  const small = await page.evaluate(() => {
    const SEL = 'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=radio], [role=combobox]';
    const out: string[] = [];
    for (const element of document.querySelectorAll(`#kitV3 :is(${SEL})`)) {
      if (element.matches(":disabled") || element.closest('[aria-hidden="true"], [inert]')) continue;
      // A radio's target is its whole card (the label); the input itself may be visually hidden.
      const target = element.matches("input[type=radio]") ? (element.closest("label") ?? element) : element;
      const box = target.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      let { width, height } = box;
      for (const pseudo of ["::before", "::after"] as const) {
        const extra = getComputedStyle(target, pseudo);
        if (extra.content === "none" || extra.content === "normal" || extra.position !== "absolute" || extra.pointerEvents === "none") continue;
        width = Math.max(width, parseFloat(extra.width) || 0);
        height = Math.max(height, parseFloat(extra.height) || 0);
      }
      if (width < 43.5 || height < 43.5) out.push(`${target.tagName.toLowerCase()} "${(target.getAttribute("aria-label") ?? target.textContent).trim().slice(0, 30)}" ${width.toFixed(1)}×${height.toFixed(1)}`);
    }
    return out;
  });
  expect(small).toEqual([]);
});

test("kit v3: a link to a section below the kit lands there, though the kit is shown after the first paint", async ({ page }) => {
  // React streams the kit as a segment of its own and shows it a moment after the page (a finished boundary this far
  // into a long page is sent apart): 4,000 px arrive above #ai-run and #creatorTone after the browser went there.
  for (const locale of ["de", "en", "ar"] as const) {
    for (const id of ["ai-run", "creatorTone"]) {
      await page.goto("about:blank");
      await page.goto(`/${locale}/design#${id}`);
      await expect(page.locator('#kitV3 [data-kit-piece="combobox"]')).toBeAttached();
      await page.waitForLoadState("networkidle");
      // The section's top is on the upper half of the screen (its scroll margin keeps it under the header).
      const onScreen = () => page.locator(`#${id}`).evaluate((section) => {
        const { top } = section.getBoundingClientRect();
        return top >= 0 && top < window.innerHeight / 2 ? "on screen" : `top at ${String(Math.round(top))} px`;
      });
      await expect.poll(onScreen, { message: `${locale} #${id}`, timeout: 10_000 }).toBe("on screen");
      // … and stays there.
      await page.waitForTimeout(1_000);
      expect(await onScreen(), `${locale} #${id}`).toBe("on screen");
    }
  }
});
