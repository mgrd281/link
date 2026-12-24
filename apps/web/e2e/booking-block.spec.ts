import AxeBuilder from "@axe-core/playwright";
import { colorSchemeOf, resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { expect, test, type Page } from "@playwright/test";

import { addDays, dayIn, wallToInstant, weekdayOf } from "../src/lib/time/zoned";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { largeText } from "./admin-bookings";
import { bookingsOn } from "./bookings";

/**
 * The booking block on a creator page (ADR 0110 §7, plan B4 item 4), in all 17 templates, at 390 and 1440 px, in German
 * and Arabic, each template in its own colour scheme, on the directions' sample with a fictional offer
 * (`?page=booking`, features/bookings/sample-offer.ts): the block draws three service rows and the week, the derived
 * "Termin buchen" opens the page, one booking entry per kind (the hero's action, so no "Alle freien Termine"), every
 * duration line whole (never cut), the ranges left to right in Arabic, nothing wider than the screen, and axe 0
 * (WCAG 2.2 AA). With reduced motion, as the other template sweeps run: a reveal still fading in is not what a
 * visitor reads.
 *
 * Below: the line that says whether the studio is open right now (programme D4 item 3).
 *
 * Needs a build with `NEXT_PUBLIC_BOOKINGS=1`; without it the sample answers 404 (e2e/production-shape.spec.ts).
 */
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WORDS = {
  de: { action: "Termin buchen", all: "Alle freien Termine", choose: "Termin wählen", hours: "Buchungszeiten", days: /^Mo\.?–Fr\.?$/ },
  ar: { action: "احجز موعدًا", all: "كل الأوقات المتاحة", choose: "اختر موعدًا", hours: "أوقات الحجز", days: /^الاثنين–الجمعة$/ },
} as const;

async function axe(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

test.skip(!bookingsOn, "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.");

for (const width of [390, 1440] as const) {
  for (const locale of ["de", "ar"] as const) {
    for (const template of TEMPLATE_IDS) {
      test(`booking block: ${template}, ${locale}, ${String(width)} px`, async ({ page }) => {
        const scheme = colorSchemeOf(resolveCreatorTheme({ template }).palette.mode);
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ reducedMotion: "reduce", colorScheme: scheme });
        const response = await page.goto(`/${locale}/directions/poster?page=booking&template=${template}&chrome=0`);
        expect(response?.status()).toBe(200);
        await page.evaluate(() => document.fonts.ready);
        const words = WORDS[locale];

        const block = page.locator("[data-booking]");
        await expect(block).toHaveCount(1);
        await block.scrollIntoViewIfNeeded();
        const rows = block.locator('a[href*="/termin?service="]');
        await expect(rows).toHaveCount(3);
        // The single-option service leads straight to step 2 with its place and length.
        await expect(rows.first()).toHaveAttribute("href", /service=[0-9a-f-]+&place=[0-9a-f-]+&minutes=30$/);
        for (const row of await rows.all()) {
          await expect(row.getByRole("img", { name: words.choose })).toHaveCount(1);
          // The time line (second line of the row's words) is never cut.
          const cut = await row.evaluate((link) => {
            const lines = [...link.querySelectorAll(":scope > span:nth-child(2) > span")];
            return lines.slice(1).some((line) => line.scrollWidth > line.clientWidth + 1 || getComputedStyle(line).textOverflow === "ellipsis");
          });
          expect(cut).toBe(false);
        }
        // The week, with Monday to Friday as one group, its ranges left to right.
        await expect(block.getByRole("heading", { name: words.hours })).toBeVisible();
        await expect(block.locator("dt").first()).toHaveText(words.days);
        await expect(block.locator('dd bdi[dir="ltr"]').first()).toHaveText("9–13");

        // One booking entry per kind: the derived action is in the page, so the block has no foot action.
        await expect(page.locator('[data-block="booking-action"]').first()).toBeAttached();
        await expect(page.getByRole("link", { name: words.all })).toHaveCount(0);
        await expect(page.getByText(words.action).first()).toBeAttached();

        await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        expect(await axe(page)).toEqual([]);
      });
    }
  }
}

/** Gallery, Stage and Mosaic draw the block through their generic row fallback (ADR 0110 §7), on their own cards. */
for (const direction of ["gallery", "stage", "mosaic"] as const) {
  for (const locale of ["de", "ar"] as const) {
    test(`booking block: ${direction}, ${locale}, 390 px`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const response = await page.goto(`/${locale}/directions/${direction}?page=booking&chrome=0`);
      expect(response?.status()).toBe(200);
      await page.evaluate(() => document.fonts.ready);
      const block = page.locator("[data-booking]");
      await expect(block).toHaveCount(1);
      await expect(block.locator('a[href*="/termin?service="]')).toHaveCount(3);
      await expect(block.getByRole("heading", { name: WORDS[locale].hours })).toBeVisible();
      await expect(page.getByRole("link", { name: WORDS[locale].all })).toHaveCount(0);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(await axe(page)).toEqual([]);
    });
  }
}

/**
 * Whether the studio is open right now (ADR 0110 §7, features/bookings/opening.ts). The sample's week is Monday to Friday
 * 9–13 and 14–18, Saturday 10–14, in Berlin; the clock stands on the next Monday and the next Saturday, which the
 * sample's fourteen days always hold.
 */
const ZONE = "Europe/Berlin";
const OPENING = { de: de.creator.opening, ar: ar.creator.opening } as const;
const MONDAY = { de: "Mo", ar: "الاثنين" } as const;
/** The next date after today with this weekday (0 Sunday … 6 Saturday), at a clock time in the studio's zone. */
function next(weekday: number, hour: number, minute = 0): Date {
  let day = addDays(dayIn(ZONE, new Date()), 1);
  while (weekdayOf(day) !== weekday) day = addDays(day, 1);
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  return wallToInstant(ZONE, year, month, date, hour, minute).instant;
}
const height = (page: Page) => page.locator("[data-booking]").evaluate((block) => block.getBoundingClientRect().height);

for (const locale of ["de", "ar"] as const) {
  const address = `/${locale}/directions/poster?page=booking&template=daylight&chrome=0`;
  const words = OPENING[locale];

  test(`opening line, ${locale}: the HTML says only what is always true, whatever the hour`, async ({ request }) => {
    const html = await (await request.get(address)).text();
    expect(html.match(/<script data-opening-script="">/g)).toHaveLength(1);
    const drawn = html.replace(/<script\b[\s\S]*?<\/script>/g, "");
    expect(drawn).toContain("data-opening=");
    expect(drawn).toContain(words.label);
    expect(drawn).not.toContain("data-open=");
    expect(drawn).not.toContain(words.always);
    expect(drawn).not.toContain(words.closed);
  });

  for (const [when, at, said, open] of [
    ["Monday at 10:00", next(1, 10), words.open.replace("{time}", "13:00"), true],
    ["Monday at 13:30", next(1, 13, 30), words.today.replace("{time}", "14:00"), false],
    ["Saturday at 15:00", next(6, 15), words.day.replace("{day}", MONDAY[locale]).replace("{time}", "09:00"), false],
  ] as const) {
    test(`opening line, ${locale}: ${when} in Berlin`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.clock.setFixedTime(at);
      await page.goto(address);
      await page.evaluate(() => document.fonts.ready);
      const line = page.locator("[data-opening]");
      await expect(line).toHaveText(said);
      await expect(line).toHaveCount(1);
      if (open) await expect(line).toHaveAttribute("data-open", "");
      else await expect(line).not.toHaveAttribute("data-open");
      // The dot is green while it is open and only then: the page's own quiet colour otherwise.
      const dot = await line.evaluate((element) => {
        const colour = (inner: Element | null | undefined) => (inner ? getComputedStyle(inner).backgroundColor : "");
        const probe = element.appendChild(document.createElement("i"));
        probe.className = "bg-success";
        const success = colour(probe);
        probe.remove();
        return { painted: colour(element.firstElementChild?.firstElementChild), success };
      });
      expect(dot.painted === dot.success, JSON.stringify(dot)).toBe(open);

      // The words came after the first paint: nothing moved for them.
      const after = await height(page);
      const resting = await line.evaluate((element, label) => {
        const text = element.lastElementChild;
        const now = text?.textContent ?? "";
        if (text) text.textContent = label;
        const tall = element.closest("[data-booking]")?.getBoundingClientRect().height;
        if (text) text.textContent = now;
        return tall;
      }, words.label);
      expect(resting).toBe(after);
      expect(await axe(page)).toEqual([]);

      // Every letter at twice its size on the smallest phone: the words wrap, nothing is cut.
      await page.setViewportSize({ width: 320, height: 568 });
      await largeText(page);
      const box = await line.evaluate((element) => {
        const { left, right } = element.getBoundingClientRect();
        return { left, right, wide: element.scrollWidth - element.clientWidth, screen: document.documentElement.clientWidth };
      });
      expect(box.wide).toBeLessThanOrEqual(0);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(box.screen);
    });
  }
}

for (const direction of ["gallery", "stage", "mosaic"] as const) {
  test(`opening line: ${direction} says it as well`, async ({ page }) => {
    await page.clock.setFixedTime(next(1, 10));
    await page.goto(`/de/directions/${direction}?page=booking&chrome=0`);
    await expect(page.locator("[data-opening]")).toHaveText(OPENING.de.open.replace("{time}", "13:00"));
  });
}
