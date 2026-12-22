import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { applyCell, axe, AXE_TAGS, capture, cellName, hydrated, matrix, settle, type Cell, type MatrixLocale } from "./matrix";

/**
 * Kit v3, second half (ADR 0127, D2.2) on /design: the combobox in every build; the booking pickers (steps with the
 * summary line, the calendar, the times, "add to calendar") only in a build with bookings on (`NEXT_PUBLIC_BOOKINGS=1`;
 * ADR 0110, off until live: without the flag they must be absent); and section 12, every creator-capable piece in the
 * 17 templates, light, dark and vivid.
 *
 * - SA-2 and SA-3: axe (WCAG 2.2 AA) on the kit section at 320, 360, 390, 768, 1024 and 1440 px in de, en and ar,
 *   light and dark, with a capture of each picker; with motion as well (project viewport); with the console palette
 *   (`data-console="frame"` set on `main` by the test) in de and ar, light and dark; and on the creator-tone gallery,
 *   all 51 looks, in de, en and ar with motion both ways.
 * - SA-4: forced colours. The chosen day and time keep their 2 px frame and check glyph, the current step its 2 px ring,
 *   the done step its check, the chosen segment its outline, and keyboard focus its outline (axe there without its
 *   contrast rule, as in kit-v3-app.spec.ts).
 * - Keyboard: the calendar's APG walk in de and ar (arrows mirrored, Home and End within the week, PageUp and
 *   PageDown months, unavailable days reachable but not chosen), the times by arrows, the combobox (Arabic folding,
 *   Down, Enter, Escape), the add-to-calendar menu by Enter with links in words.
 * - Without JavaScript the calendar is a table of links with no grid role and no roving tabindex.
 * - Reduced motion: no animation in any piece; 44 × 44 px on a touch phone.
 */

const WORDS = { de: de.design.kitV3, en: en.design.kitV3, ar: ar.design.kitV3 } as const;
const TONE = { de: de.design.creatorTone, en: en.design.creatorTone, ar: ar.design.creatorTone } as const;
const PHASE = "d2-kit-v3-pickers";
const BOOKINGS = process.env.NEXT_PUBLIC_BOOKINGS === "1";
const WIDTHS = [320, 360, 390, 768, 1024, 1440] as const;
const PIECES = ["combobox", "stepper", "calendar", "times", "add-to-calendar"] as const;
const LOOKS = 17 * 3;

async function openKit(page: Page, cell: Cell, options: { console?: boolean } = {}): Promise<Locator> {
  await applyCell(page, cell);
  await page.goto(`/${cell.locale}/design#kitV3`);
  const section = page.locator("#kitV3");
  await expect(section.locator('[data-kit-piece="combobox"]')).toBeVisible();
  // The specimens are an island of their own: wait for its code, so keys and clicks reach React (and a copy a test
  // adds is not thrown away by a hydration that comes after it).
  await page.waitForLoadState("networkidle");
  await hydrated(page, "#kitV3");
  if (options.console) await page.locator("main").evaluate((main) => main.setAttribute("data-console", "frame"));
  await settle(page);
  return section;
}

async function openGallery(page: Page, cell: Cell): Promise<Locator> {
  await applyCell(page, cell);
  await page.goto(`/${cell.locale}/design#creatorTone`);
  const section = page.locator("#creatorTone");
  // The gallery is drawn once its place comes near the window.
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator("[data-creator-look]")).toHaveCount(LOOKS, { timeout: 20_000 });
  await page.waitForLoadState("networkidle");
  await settle(page);
  return section;
}

/** The day cell of a date, in the first calendar of a scope. */
const day = (scope: Locator, date: string) => scope.locator(`[data-day="${date}"]`).first();

test.describe("kit v3 pickers: off until live", () => {
  test("the booking pickers render only in a build with bookings on", async ({ page }) => {
    const section = await openKit(page, { locale: "de", scheme: "light", motion: "reduce" });
    for (const piece of ["stepper", "calendar", "times", "add-to-calendar"]) await expect(section.locator(`[data-kit-piece="${piece}"]`)).toHaveCount(BOOKINGS ? 1 : 0);
    // Without the flag no booking word reaches the section either (the legend names "ausgebucht").
    if (!BOOKINGS) await expect(section.getByText(WORDS.de.calendar.legend)).toHaveCount(0);
  });
});

test.describe("kit v3 pickers: axe and pictures", () => {
  for (const cell of matrix({ widths: WIDTHS, motions: ["reduce"] })) {
    test(`section ${cellName(cell)}`, async ({ page }) => {
      const section = await openKit(page, cell);
      expect(await axe(page, "#kitV3")).toEqual([]);
      // Nothing in the section runs out of it sideways at any width (WCAG 1.4.10).
      const sideways = await section.evaluate((root) => {
        // The page's box; the calendar runs edge to edge on phones on purpose.
        const { left, right } = document.body.getBoundingClientRect();
        return [...root.querySelectorAll("*")].filter((el) => {
          const box = el.getBoundingClientRect();
          return box.width > 1 && (box.right > right + 0.5 || box.left < left - 0.5) && !el.closest("[data-scroll-x], .overflow-x-auto");
        }).length;
      });
      expect(sideways).toBe(0);
      if (cell.locale === "en" && cell.width !== 390 && cell.width !== 1440) return;
      for (const piece of PIECES) {
        const specimen = section.locator(`[data-kit-piece="${piece}"]`);
        if ((await specimen.count()) === 0) continue;
        await specimen.scrollIntoViewIfNeeded();
        await specimen.screenshot({ path: `test-results/matrix/${PHASE}/${piece}--${cellName(cell)}.png`, animations: "disabled" });
      }
    });
  }

  for (const cell of matrix({ motions: ["no-preference"] })) {
    test(`section with motion ${cellName(cell)}`, async ({ page }) => {
      await openKit(page, cell);
      expect(await axe(page, "#kitV3")).toEqual([]);
    });
  }

  for (const cell of matrix({ locales: ["de", "ar"], motions: ["reduce"] })) {
    test(`console palette ${cellName(cell)}`, async ({ page }) => {
      const section = await openKit(page, cell, { console: true });
      expect(await axe(page, "#kitV3")).toEqual([]);
      if (BOOKINGS) {
        await section.locator('[data-kit-piece="calendar"]').scrollIntoViewIfNeeded();
        await section.locator('[data-kit-piece="calendar"]').screenshot({ path: `test-results/matrix/${PHASE}/calendar-console--${cellName(cell)}.png` });
      }
    });
  }

  for (const cell of matrix({ locales: ["de", "ar"], motions: ["reduce"] })) {
    test(`open lists ${cellName(cell)}`, async ({ page }) => {
      const section = await openKit(page, cell);
      const field = section.getByRole("combobox", { name: WORDS[cell.locale].combobox.label });
      await field.focus();
      await page.keyboard.press("ArrowDown");
      await expect(section.getByRole("listbox")).toBeVisible();
      expect(await axe(page, '[data-kit-piece="combobox"]')).toEqual([]);
      await page.keyboard.press("Escape");
      if (!BOOKINGS) return;
      await section.getByRole("button", { name: WORDS[cell.locale].addToCalendar.label }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await settle(page);
      expect(await axe(page, '[role="menu"]')).toEqual([]);
      await page.screenshot({ path: `test-results/matrix/${PHASE}/menu--${cellName(cell)}.png` });
    });
  }
});

test.describe("creator tone: every look", () => {
  test.describe.configure({ timeout: 240_000 });
  for (const cell of matrix({ schemes: ["light"] })) {
    test(`gallery ${cellName(cell)}`, async ({ page }) => {
      const section = await openGallery(page, cell);
      await expect(section.locator("[data-creator-look] fieldset input[type=radio]")).toHaveCount(BOOKINGS ? LOOKS * 6 : LOOKS * 2);
      if (BOOKINGS) await expect(section.locator('[data-creator-look] table[role="grid"]')).toHaveCount(LOOKS);
      expect(await axe(page, "#creatorTone")).toEqual([]);
      if (cell.motion === "reduce" && cell.locale !== "en") {
        // The site's sticky header would cross a figure taller than the window in the picture.
        await page.addStyleTag({ content: "body > header, header.sticky { visibility: hidden !important; }" });
        for (const look of ["daylight-light", "laufbahn-dark", "nocturne-dark", "marquee-vivid"]) {
          const figure = section.locator(`[data-creator-look="${look}"]`);
          await figure.scrollIntoViewIfNeeded();
          await figure.screenshot({ path: `test-results/matrix/${PHASE}/look-${look}--${cellName(cell)}.png`, animations: "disabled" });
        }
      }
    });
  }

  for (const locale of ["de", "ar"] as const satisfies readonly MatrixLocale[]) {
    test(`${locale}: keyboard focus on every creator piece is a solid outline in the creator's text colour`, async ({ page }) => {
      const section = await openGallery(page, { locale, scheme: "light", motion: "reduce" });
      for (const look of ["nocturne-light", "laufbahn-dark", "marquee-vivid"]) {
        const scope = section.locator(`[data-creator-look="${look}"]`);
        const targets: [string, Locator][] = [
          ["radio card", scope.locator('input[type=radio][value="m"]')],
          ["text field", scope.getByRole("textbox")],
          ["primary button", scope.getByRole("button", { name: TONE[locale].subscribe })],
          ["secondary button", scope.getByRole("button", { name: TONE[locale].later })],
        ];
        if (BOOKINGS) {
          targets.push(["calendar day", day(scope, "2027-03-10")]);
          targets.push(["time", scope.locator('[role=group] input[type=radio]:checked')]);
        }
        for (const [what, target] of targets) {
          await target.focus();
          // Keyboard focus, as a visitor gets it: away and back by Tab.
          await page.keyboard.press("Shift+Tab");
          await page.keyboard.press("Tab");
          await expect(target, `${look} ${what}`).toBeFocused();
          const [ring, fg] = await target.evaluate((element) => {
            const root = element.closest("[data-creator-look]")?.querySelector<HTMLElement>(":scope > div[style]");
            // The first drawn box from the control outwards that carries an outline (a hidden radio is 1 px: its card).
            let node: Element | null = element;
            let found: string[] = [];
            for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
              const box = node.getBoundingClientRect();
              const style = getComputedStyle(node);
              if (box.width > 1 && box.height > 1 && style.outlineStyle !== "none") {
                found = [style.outlineStyle, style.outlineColor, style.outlineWidth];
                break;
              }
            }
            return [found, root ? getComputedStyle(root).color : ""] as const;
          });
          expect(ring, `${look} ${what}`).toEqual(["solid", fg, "2px"]);
        }
      }
    });
  }

  for (const [locale, expected] of [
    ["de", "Nocturne, hell"],
    ["en", "Nocturne, light"],
    ["ar", "Nocturne، فاتح"],
  ] as const) {
    test(`${locale}: each look is named in the page's language, with its own comma`, async ({ page }) => {
      const section = await openGallery(page, { locale, scheme: "light", motion: "reduce" });
      await expect(section.locator('[data-creator-look="nocturne-light"] figcaption')).toHaveText(expected);
    });
  }

  test("the page's dark scheme leaves every look as its template draws it (axe, de)", async ({ page }) => {
    await openGallery(page, { locale: "de", scheme: "dark", motion: "reduce" });
    expect(await axe(page, "#creatorTone")).toEqual([]);
  });

  test("a look whose accent is faint on its surface draws the chosen day with an edge in its text colour", async ({ page }) => {
    test.skip(!BOOKINGS, "The calendar is a booking picker: only in a build with bookings on");
    const section = await openGallery(page, { locale: "de", scheme: "light", motion: "reduce" });
    await expect(section.locator('[data-creator-look="laufbahn-dark"] figcaption')).toContainText(TONE.de.edge);
    const chosen = day(section.locator('[data-creator-look="laufbahn-dark"]'), "2027-03-10");
    const [edge, text, root] = await chosen.evaluate((cell) => {
      const look = cell.closest<HTMLElement>("[style]")!;
      return [getComputedStyle(cell).borderTopColor, getComputedStyle(look).color, getComputedStyle(look).getPropertyValue("--creator-accent-edge")];
    });
    expect(edge).toBe(text);
    expect(root.trim().length).toBeGreaterThan(0);
  });
});

test.describe("kit v3 pickers: forced colours", () => {
  for (const cell of matrix({ locales: ["de", "ar"], motions: [], forcedColors: true })) {
    test(cellName(cell), async ({ page }) => {
      const section = await openKit(page, cell);
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).disableRules(["color-contrast"]).include("#kitV3").analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ") ?? ""}`)).toEqual([]);

      // The chosen segment of a segmented control keeps an outline; the others have none (lib/track.ts).
      const segments = page.locator("#controls [role=group] [role=radio], #controls [role=radiogroup] [role=radio]");
      const segmentRows = await segments.evaluateAll((all) => all.map((item) => [item.getAttribute("data-state"), getComputedStyle(item).outlineStyle]));
      expect(segmentRows.length).toBeGreaterThan(1);
      for (const [state, outline] of segmentRows) expect(outline === "none", `segment ${String(state)}`).toBe(state !== "on");

      // The combobox's active row: an outline inside its edge, the others none.
      const field = section.getByRole("combobox", { name: WORDS[cell.locale].combobox.label });
      await field.focus();
      await page.keyboard.press("ArrowDown");
      const options = section.locator('[data-kit-piece="combobox"]').getByRole("option");
      const optionRows = await options.evaluateAll((all) => all.map((option) => [option.getAttribute("aria-selected"), getComputedStyle(option).outlineStyle]));
      for (const [selected, outline] of optionRows) expect(outline === "none", `option selected=${String(selected)}`).toBe(selected !== "true");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      if (!BOOKINGS) return;
      // The chosen day: a 2 px frame and the check glyph; a plain day has no frame; an unavailable one keeps its strike and dash.
      const calendar = section.locator('[data-kit-piece="calendar"]');
      const chosen = day(calendar, "2027-03-10");
      expect(await chosen.evaluate((cell) => [parseFloat(getComputedStyle(cell).borderTopWidth), cell.querySelector("svg") !== null])).toEqual([2, true]);
      expect(await day(calendar, "2027-03-11").evaluate((cell) => parseFloat(getComputedStyle(cell).borderTopWidth))).toBe(0);
      expect(await day(calendar, "2027-03-18").evaluate((cell) => [getComputedStyle(cell.firstElementChild ?? cell).textDecorationLine, cell.textContent.includes("–")])).toEqual(["line-through", true]);
      // Today: no frame (frames are the choice's alone), a bold number and its dot, a glyph forced colours keep.
      expect(await day(calendar, "2027-03-08").evaluate((cell) => [parseFloat(getComputedStyle(cell).borderTopWidth), cell.querySelector("[data-today]")?.textContent, getComputedStyle(cell.querySelector("[data-today]") ?? cell).display])).toEqual([0, "•", "block"]);

      // The chosen time: a 2 px frame and the check; the others 1 px and no glyph.
      const times = section.locator('[data-kit-piece="times"] label');
      const timeRows = await times.evaluateAll((labels) =>
        labels
          .filter((label) => !(label.querySelector("input")?.disabled ?? false))
          .map((label) => ({ checked: label.querySelector("input")?.checked ?? false, frame: parseFloat(getComputedStyle(label).borderTopWidth), check: [...label.querySelectorAll("svg")].some((svg) => getComputedStyle(svg).display !== "none") })),
      );
      expect(timeRows.filter((row) => row.checked)).toHaveLength(1);
      for (const row of timeRows) expect([row.frame, row.check]).toEqual(row.checked ? [2, true] : [1, false]);

      // The steps: the done one's check, the current one's 2 px ring, the next one's 1 px ring.
      const rings = section.locator('[data-kit-piece="stepper"] li > span:first-child');
      const ringRows = await rings.evaluateAll((all) => all.map((ring) => [parseFloat(getComputedStyle(ring).borderTopWidth), ring.querySelector("svg") !== null]));
      expect(ringRows).toEqual([
        [1, true],
        [2, false],
        [1, false],
      ]);

      // Keyboard focus in the grid is an outline.
      await chosen.focus();
      await page.keyboard.press(cell.locale === "ar" ? "ArrowLeft" : "ArrowRight");
      await expect(day(calendar, "2027-03-11")).toBeFocused();
      expect(await day(calendar, "2027-03-11").evaluate((cell) => getComputedStyle(cell).outlineStyle)).not.toBe("none");
      await calendar.screenshot({ path: `test-results/matrix/${PHASE}/calendar-forced--${cellName(cell)}.png` });
      await section.locator('[data-kit-piece="times"]').screenshot({ path: `test-results/matrix/${PHASE}/times-forced--${cellName(cell)}.png` });
    });
  }
});

test.describe("kit v3 pickers: keyboard", () => {
  for (const locale of ["de", "ar"] as const satisfies readonly MatrixLocale[]) {
    test(`${locale}: the calendar's APG walk`, async ({ page }) => {
      test.skip(!BOOKINGS, "The calendar is a booking picker: only in a build with bookings on");
      const words = WORDS[locale].calendar;
      const section = await openKit(page, { locale, scheme: "light", motion: "reduce" });
      const calendar = section.locator('[data-kit-piece="calendar"]');
      const grid = calendar.getByRole("grid");
      await expect(grid).toBeVisible();
      // One day in the tab order: the chosen one.
      await expect(calendar.locator('[data-day][tabindex="0"]')).toHaveCount(1);
      await expect(day(calendar, "2027-03-10")).toHaveAttribute("tabindex", "0");
      await expect(day(calendar, "2027-03-10")).toHaveAttribute("aria-current", "date");

      const forward = locale === "ar" ? "ArrowLeft" : "ArrowRight";
      const back = locale === "ar" ? "ArrowRight" : "ArrowLeft";
      await day(calendar, "2027-03-10").focus();
      await page.keyboard.press(forward);
      await expect(day(calendar, "2027-03-11")).toBeFocused();
      await page.keyboard.press(back);
      await page.keyboard.press(back);
      await expect(day(calendar, "2027-03-09")).toBeFocused();
      // The previous day (8th, today) is the first that can be reached: the key stops there.
      await page.keyboard.press(back);
      await page.keyboard.press(back);
      await expect(day(calendar, "2027-03-08")).toBeFocused();
      await expect(day(calendar, "2027-03-08")).toHaveAttribute("tabindex", "0");
      // Down a week and along the line, onto a fully booked day: reachable, disabled, named with its word; Enter does
      // not choose it.
      await page.keyboard.press("ArrowDown");
      await expect(day(calendar, "2027-03-15")).toBeFocused();
      for (let step = 0; step < 3; step += 1) await page.keyboard.press(forward);
      const sold = day(calendar, "2027-03-18");
      await expect(sold).toBeFocused();
      await expect(sold).toHaveAttribute("aria-disabled", "true");
      await expect(sold).toHaveAttribute("aria-label", new RegExp(words.soldOut));
      await page.keyboard.press("Enter");
      await expect(day(calendar, "2027-03-10")).toHaveAttribute("aria-current", "date");

      // Home and End: the ends of the week, which starts on Monday in de and on Saturday in ar.
      await page.keyboard.press("Home");
      await expect(day(calendar, locale === "ar" ? "2027-03-13" : "2027-03-15")).toBeFocused();
      await page.keyboard.press("End");
      await expect(day(calendar, locale === "ar" ? "2027-03-19" : "2027-03-21")).toBeFocused();

      // PageDown: the same date next month, announced by the month's heading; PageUp back.
      const heading = calendar.locator('p[aria-live="polite"]');
      const march = await heading.textContent();
      await page.keyboard.press("PageDown");
      await expect(day(calendar, locale === "ar" ? "2027-04-19" : "2027-04-21")).toBeFocused();
      await expect(heading).not.toHaveText(march ?? "");
      await page.keyboard.press("PageUp");
      await expect(heading).toHaveText(march ?? "");
      await expect(day(calendar, locale === "ar" ? "2027-03-19" : "2027-03-21")).toBeFocused();

      // Enter on a free day chooses it; Space too (in ar the week's second day is a closed Sunday: one more step).
      await page.keyboard.press("Home");
      await page.keyboard.press(forward);
      if (locale === "ar") await page.keyboard.press(forward);
      const pick = locale === "ar" ? "2027-03-15" : "2027-03-16";
      await expect(day(calendar, pick)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(day(calendar, pick)).toHaveAttribute("aria-current", "date");
      await page.keyboard.press(forward);
      await page.keyboard.press(" ");
      await expect(day(calendar, locale === "ar" ? "2027-03-16" : "2027-03-17")).toHaveAttribute("aria-current", "date");
      expect(page.url()).toContain("/design");
      expect(page.url()).not.toContain("?day=");

      // The month arrows are links that change the month in place, mirrored glyphs in Arabic.
      await calendar.getByRole("link", { name: words.next }).click();
      await expect(day(calendar, "2027-04-01")).toBeVisible();
      await expect(calendar.getByRole("link", { name: words.previous })).toBeVisible();
    });

    test(`${locale}: times, combobox and add to calendar by keyboard`, async ({ page }) => {
      const words = WORDS[locale];
      const section = await openKit(page, { locale, scheme: "light", motion: "reduce" });

      // Combobox: Arabic spellings fold (أ/ا, ة/ه), Down opens and moves, Enter chooses, the field shows the name.
      const field = section.getByRole("combobox", { name: words.combobox.label });
      await field.fill("الاسكندريه");
      const combobox = section.locator('[data-kit-piece="combobox"]');
      await expect(combobox.getByRole("option")).toHaveCount(1);
      await page.keyboard.press("ArrowDown");
      await expect(field).toHaveAttribute("aria-activedescendant", /option-0$/);
      await page.keyboard.press("Enter");
      await expect(field).toHaveValue(words.combobox.cities.alexandria.label);
      await expect(field).toHaveAttribute("aria-expanded", "false");
      await field.fill("zzz");
      await expect(section.getByText(words.combobox.empty)).toBeVisible();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(field).toHaveValue(words.combobox.cities.alexandria.label);

      if (!BOOKINGS) return;
      // Times: one tab stop, the arrows move the choice and skip the fully booked one.
      const times = section.locator('[data-kit-piece="times"]');
      const checked = times.getByRole("radio", { checked: true });
      await checked.focus();
      await expect(checked).toHaveAttribute("value", "10:30");
      await page.keyboard.press("ArrowDown");
      await expect(times.locator('input[value="11:00"]')).toBeChecked();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await expect(times.locator('input[value="14:30"]')).toBeDisabled();
      await expect(times.locator('input[value="15:00"]')).toBeChecked();
      await expect(times.locator("label:has(input:checked) svg")).toBeVisible();
      await expect(times.locator("label:not(:has(input:checked)) svg:visible")).toHaveCount(0);

      // Add to calendar: Enter opens the menu, the rows are links in words with neutral glyphs, Escape closes.
      const trigger = section.getByRole("button", { name: words.addToCalendar.label });
      await trigger.focus();
      await page.keyboard.press("Enter");
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      const items = menu.getByRole("menuitem");
      await expect(items).toHaveText([words.addToCalendar.google, words.addToCalendar.outlook, words.addToCalendar.office, words.addToCalendar.ics]);
      await expect(menu.locator("img")).toHaveCount(0);
      const google = await items.first().getAttribute("href");
      expect(google).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&/);
      // The time chosen above, 15:00 to 16:00 in Berlin on 10 March 2027 (winter time), in UTC.
      expect(google).toContain("dates=20270310T140000Z%2F20270310T150000Z");
      await expect(items.first()).toHaveAttribute("target", "_blank");
      await expect(items.first()).toHaveAttribute("rel", "noopener noreferrer");
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      await expect(trigger).toBeFocused();

      // Steps: "Ändern" goes back to the first step and the summary line leaves; the list never holds the choice.
      const stepper = section.locator('[data-kit-piece="stepper"]');
      await expect(stepper.locator("ol")).not.toContainText(words.steps.service);
      await expect(stepper.locator('[aria-current="step"]')).toHaveText(words.steps.step.time);
      await stepper.getByRole("button", { name: words.steps.changeLabel }).click();
      await expect(stepper.locator('[aria-current="step"]')).toHaveText(words.steps.step.service);
      await expect(stepper.getByText(words.steps.service)).toHaveCount(0);
    });
  }

  test("without JavaScript a tapped time looks chosen: the frame, the fill and the check follow the radio, not the first value", async ({ page }) => {
    test.skip(!BOOKINGS, "The times are a booking picker: only in a build with bookings on");
    const section = await openKit(page, { locale: "de", scheme: "light", motion: "reduce" });
    // A copy of the server's markup with no React behind it is what a form without JavaScript gets: the browser alone
    // moves the choice. (Without JavaScript /design keeps the kit's island in its hidden streaming slot.) The copy goes
    // to the end of <body>, outside every element React renders: placed beside the specimen, inside React's tree, it
    // was gone again a moment later in two busy full runs, before the test could tap it.
    await section.locator('[data-kit-piece="times"]').evaluate((specimen) => {
      const copy = specimen.cloneNode(true) as HTMLElement;
      copy.setAttribute("data-kit-piece", "times-copy");
      for (const radio of copy.querySelectorAll("input[type=radio]")) radio.setAttribute("name", "time-copy");
      document.body.append(copy);
    });
    const copy = page.locator('[data-kit-piece="times-copy"]');
    const look = (value: string) =>
      copy.locator(`label:has(input[value="${value}"])`).evaluate((label) => [parseFloat(getComputedStyle(label).borderTopWidth), [...label.querySelectorAll("svg")].some((svg) => getComputedStyle(svg).display !== "none")]);
    await expect(copy.locator('input[value="10:30"]')).toBeChecked();
    expect(await look("10:30")).toEqual([2, true]);
    expect(await look("11:00")).toEqual([1, false]);
    await copy.locator('label:has(input[value="11:00"])').click();
    await expect(copy.locator('input[value="11:00"]')).toBeChecked();
    expect(await look("11:00")).toEqual([2, true]);
    expect(await look("10:30")).toEqual([1, false]);
  });

  test("on the server and without JavaScript the calendar is a table of links: no grid, no roving tabindex", async ({ browser, request }) => {
    test.skip(!BOOKINGS, "The calendar is a booking picker: only in a build with bookings on");
    // The server's HTML: the month as an ordinary table whose days are links.
    const html = await (await request.get("/de/design")).text();
    const table = /<div data-kit-piece="calendar"[^>]*>.*?<\/table>/s.exec(html)?.[0] ?? "";
    expect(table).toContain("<table");
    expect(table).not.toContain('role="grid"');
    expect(table).not.toContain("tabindex");
    expect(table).toContain('href="?day=2027-03-12#kitV3"');

    // A browser without JavaScript gets the same: links, no grid. (/design streams the kit's island, so without
    // JavaScript the section stays in its hidden streaming slot: the check is on the elements, not on what is drawn.)
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/de/design#kitV3");
    const calendar = page.locator('[data-kit-piece="calendar"]');
    await expect(calendar.locator("table")).toHaveCount(1);
    await expect(calendar.locator('[role="grid"]')).toHaveCount(0);
    await expect(calendar.locator("[tabindex]")).toHaveCount(0);
    await expect(calendar.locator('a[href="?day=2027-03-12#kitV3"]')).toHaveCount(1);
    await expect(calendar.locator('a[aria-current="date"]')).toHaveAttribute("href", "?day=2027-03-10#kitV3");
    await expect(calendar.locator(`a[aria-label="${WORDS.de.calendar.next}"]`)).toHaveAttribute("href", "?month=2027-04#kitV3");
    // The times are radios a form can send.
    await expect(page.locator('[data-kit-piece="times"] input[type=radio][name="time"]')).toHaveCount(10);
    await context.close();
  });
});

test.describe("kit v3 pickers: motion", () => {
  /** The running animations (not colour transitions) inside a selector. */
  const moving = (page: Page, selector: string) =>
    page.evaluate((scope) => {
      const COLOUR = /^(?:color|background-color|border-color|border-\w+-color|outline-color|fill|stroke)$/;
      return document
        .getAnimations()
        .filter((animation) => {
          const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
          if (!(target instanceof Element) || target.closest(scope) === null) return false;
          return !(animation instanceof CSSTransition && COLOUR.test(animation.transitionProperty));
        })
        .map((animation) => (animation instanceof CSSAnimation ? animation.animationName : animation instanceof CSSTransition ? animation.transitionProperty : "script"));
    }, selector);

  test("reduced motion: nothing in any piece moves, in the kit section or the gallery", async ({ page }) => {
    const section = await openKit(page, { locale: "de", scheme: "light", motion: "reduce" });
    await section.locator('[data-kit-piece="combobox"]').getByRole("combobox").click();
    await page.keyboard.press("ArrowDown");
    expect(await moving(page, "#kitV3")).toEqual([]);
    await page.keyboard.press("Escape");
    if (BOOKINGS) {
      await day(section, "2027-03-12").click();
      await section.getByRole("button", { name: WORDS.de.addToCalendar.label }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      expect(await moving(page, "#kitV3")).toEqual([]);
      expect(await moving(page, '[role="menu"]')).toEqual([]);
      await page.keyboard.press("Escape");
    }
    await openGallery(page, { locale: "de", scheme: "light", motion: "reduce" });
    expect(await moving(page, "#creatorTone")).toEqual([]);
  });

  test("with motion, the menu pops in and nothing else in the pickers moves", async ({ page }) => {
    test.skip(!BOOKINGS, "The menu is the add-to-calendar menu: only in a build with bookings on");
    const section = await openKit(page, { locale: "de", scheme: "light", motion: "no-preference" });
    await day(section, "2027-03-12").click();
    expect(await moving(page, '[data-kit-piece="calendar"]')).toEqual([]);
    await section.getByRole("button", { name: WORDS.de.addToCalendar.label }).click();
    expect((await moving(page, '[role="menu"]')).length).toBeGreaterThan(0);
  });
});

test("kit v3 pickers: every control has a 44 × 44 px hit area on a touch phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Measures what a finger reaches: the mobile project is a touch phone");
  for (const width of [undefined, 320] as const) {
    if (width) await page.setViewportSize({ width, height: 568 });
    await openKit(page, { locale: "de", scheme: "light", motion: "reduce" });
    const small = await page.evaluate(() => {
      const SEL = 'a[href], button, input:not([type=hidden]), [role=link], [role=button], [role=radio], [role=combobox]';
      const out: string[] = [];
      for (const element of document.querySelectorAll(`#kitV3 [data-kit-piece] :is(${SEL})`)) {
        if (element.matches(":disabled") || element.closest('[aria-hidden="true"], [inert]')) continue;
        const target = element.matches("input[type=radio]") ? (element.closest("label") ?? element) : element.matches("[role=combobox]") ? (element.parentElement ?? element) : element;
        const box = target.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) continue;
        let { width: w, height: h } = box;
        for (const pseudo of ["::before", "::after"] as const) {
          const extra = getComputedStyle(target, pseudo);
          if (extra.content === "none" || extra.content === "normal" || extra.position !== "absolute" || extra.pointerEvents === "none") continue;
          w = Math.max(w, parseFloat(extra.width) || 0);
          h = Math.max(h, parseFloat(extra.height) || 0);
        }
        if (w < 43.5 || h < 43.5) out.push(`${target.tagName.toLowerCase()} "${(target.getAttribute("aria-label") ?? target.textContent).trim().slice(0, 30)}" ${w.toFixed(1)}×${h.toFixed(1)}`);
      }
      return out;
    });
    expect(small, `width ${String(width ?? "Pixel 7")}`).toEqual([]);
  }
});

test("kit v3 pickers: a picture per section for review (390 and 1440)", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "Pictures once, from the desktop project");
  for (const cell of [
    { width: 390, locale: "de", scheme: "light", motion: "reduce" },
    { width: 1440, locale: "de", scheme: "light", motion: "reduce" },
    { width: 390, locale: "ar", scheme: "dark", motion: "reduce" },
    { width: 1440, locale: "ar", scheme: "light", motion: "reduce" },
    { width: 1440, locale: "de", scheme: "dark", motion: "reduce" },
  ] satisfies Cell[]) {
    await openKit(page, cell);
    await capture(page, PHASE, "kit-section", cell, { fullPage: false });
  }
});
