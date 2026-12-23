import { expect, test, type Page } from "@playwright/test";

import { largeText } from "./admin-bookings";

/**
 * The hour of a show (programme D4 item 2): a line of its own under the venue, with the weekday ("Sa · 20:00"). It hung
 * on the end of the venue before, on a line that is cut, so a long venue swallowed it. It may wrap, and is never cut:
 * not on the smallest phone, not in Arabic, not at twice the letter size.
 */

const PAGES = { music: "chrome=0&template=nocturne", "long lists": "page=long-lists&chrome=0&template=nocturne" } as const;

/** Every hour on the page that is drawn: its words and where they stand. */
const hours = (page: Page) =>
  page.locator("[data-event-time]:visible").evaluateAll((spans) =>
    spans.map((span) => {
      const box = span.getBoundingClientRect();
      const venue = span.previousElementSibling?.getBoundingClientRect();
      return {
        text: span.textContent,
        below: venue !== undefined && box.top >= venue.bottom - 0.5,
        cut: span.scrollWidth > span.clientWidth,
        inside: box.left >= 0 && box.right <= window.innerWidth,
        lines: Math.round(box.height / Number.parseFloat(getComputedStyle(span).lineHeight)),
      };
    }),
  );

for (const locale of ["de", "ar"] as const) {
  for (const [name, query] of Object.entries(PAGES)) {
    test(`${locale}, ${name}: every hour stands whole below its venue at 320 and 390 px, and at twice the letter size`, async ({ page }) => {
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto(`/${locale}/directions/poster?${query}`);
        await page.evaluate(() => document.fonts.ready);
        const shown = await hours(page);
        expect(shown.length).toBeGreaterThan(0);
        for (const hour of shown) {
          expect(hour, `${String(width)} px`).toMatchObject({ below: true, cut: false, inside: true, lines: 1 });
          expect(hour.text).toMatch(/^\S+ · \d{2}:\d{2}$/);
        }
      }
      await largeText(page);
      const large = await hours(page);
      expect(large.length).toBeGreaterThan(0);
      for (const hour of large) expect(hour, "320 px, twice the size").toMatchObject({ below: true, cut: false, inside: true });
    });
  }
}
