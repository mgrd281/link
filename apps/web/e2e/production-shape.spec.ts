import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

/**
 * Production shape (programme phase G.7, SA-7): on a build made the way production is made today (no `NEXT_PUBLIC_*`
 * feature flag, no Supabase variable, `VERCEL_ENV=production`; scripts/build-production-shape.mjs), nothing that needs
 * a backend production lacks is visible or reachable.
 *
 *   node scripts/build-production-shape.mjs
 *   E2E_PRODUCTION_SHAPE=1 npx playwright test --project production-shape
 *
 * Four tables: addresses that must answer 404, API calls that must be refused (with the route's own answer for a
 * missing backend), the booking addresses and routes (404), and pages that must carry none of the listed words and no
 * link to the listed addresses. They start with today's off features (payments, manual publishing with real
 * accounts); every later phase adds the rows of what it ships behind a flag (bookings: `NEXT_PUBLIC_BOOKINGS`). A
 * build with a test flag forced on fails every row but the first one (scripts/check-production-shape-forced.mjs proves
 * it: payments, manual publishing and bookings with Supabase variables).
 *
 * Bookings: the forced run sets `NEXT_PUBLIC_BOOKINGS=1` as well, with what the bookings build guard asks for once
 * accounts are real (`EMAIL_TRANSPORT=tem` and dummy secrets, scripts/check-production-shape-forced.mjs). Phase B3's
 * addresses and routes are rows of `BOOKINGS_ABSENT`: the flow's address on a creator's name ends on the 404 page
 * (after the language prefix every unknown address gets) and its root behind the proxy answers 404, and every booking
 * route answers 404 with no body (`absent()` in features/bookings/server/respond.ts), as a route that does not exist. The phases that add booking screens (B4, B6, B8) add their 404s,
 * refusals and words here, and the forced run then proves each of them fails. D2.2's booking pickers (calendar,
 * times, stepper, add to calendar) render on /design only with the flag: the last test below checks that /design
 * shows none of them.
 *
 * Each row must be able to fail on its own: the server has a (dummy) service key, so the publish route answers
 * `unavailable` only because the build has no accounts or no flag (with both, it asks for a sign-in: 401); the words
 * are the messages the pages render only with payments on, in each page's own language.
 */

const DIST = ".next-production";

/** Pages and routes that exist in the code but must not exist in production today. */
const MUST_404: readonly { path: string; why: string }[] = [
  ...["de", "en", "ar"].flatMap((locale) => [
    { path: `/${locale}/service`, why: "the page service is sold only with payments (ADR 0066)" },
    { path: `/${locale}/checkout/pro`, why: "checkout needs payments" },
    { path: `/${locale}/checkout/service`, why: "checkout needs payments" },
    { path: `/${locale}/checkout/done`, why: "checkout needs payments" },
    { path: `/${locale}/kuendigen`, why: "the cancellation form needs payments" },
    { path: `/${locale}/widerruf`, why: "the withdrawal form needs payments" },
    { path: `/${locale}/widerrufsbelehrung`, why: "the withdrawal notice needs payments" },
  ]),
  { path: "/de/app/orders/00000000-0000-4000-8000-000000000000", why: "orders need payments (features/errors/gated-routes.ts)" },
  { path: "/de/app/proposals/00000000-0000-4000-8000-000000000000", why: "proposals need payments" },
  { path: "/de/admin/orders", why: "the team's order queue needs payments" },
];

/** API calls that must be refused with the answer the route gives when the backend it needs is missing. */
const MUST_REFUSE: readonly { path: string; body: unknown; status: number; error: string; why: string }[] = [
  { path: "/api/checkout/pro", body: { locale: "de" }, status: 404, error: "notFound", why: "no payments (paymentsOff)" },
  { path: "/api/checkout/service", body: { product: "service-start", locale: "de" }, status: 404, error: "notFound", why: "no payments" },
  { path: "/api/checkout/plan", body: { product: "service-start", earlyStart: false }, status: 404, error: "notFound", why: "no payments" },
  { path: "/api/billing/portal", body: { locale: "de" }, status: 404, error: "notFound", why: "no payments" },
  { path: "/api/account/publish", body: { action: "publish" }, status: 409, error: "unavailable", why: "manual publishing with real accounts (ADR 0098)" },
];

/**
 * The booking flow's addresses and routes (ADR 0110, phase B3), which exist only with real accounts and the flag. With
 * both forced on, the pages read a database (none answers the dummy key: 500) and the routes answer their own refusals
 * (400 for these bodies, 403 for a foreign origin), so each row fails there.
 */
const BOOKINGS_ABSENT: readonly { method: "GET" | "POST"; path: string; body?: unknown; page?: boolean }[] = [
  { method: "GET", path: "/mira/termin", page: true },
  { method: "GET", path: "/mira/termin?lang=en", page: true },
  { method: "GET", path: "/b/mira", page: true },
  { method: "GET", path: "/b/mira~ar", page: true },
  { method: "POST", path: "/api/bookings/mira", body: {} },
  { method: "GET", path: "/api/bookings/mira/slots?option=00000000-0000-4000-8000-000000000000&from=2027-01-04" },
  { method: "POST", path: "/api/bookings/mira/status", body: {} },
  { method: "POST", path: "/api/bookings/mira/code", body: {} },
  { method: "POST", path: "/api/bookings/mira/link", body: {} },
  { method: "POST", path: "/api/bookings/mira/email", body: {} },
  { method: "POST", path: "/api/bookings/manage", body: {} },
  { method: "POST", path: "/api/bookings/ics", body: {} },
];

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;

/** A message's words as a page shows them: tags (`<bdi>`) out, and the longest run between its `{placeholders}`. */
function shown(locale: Locale, key: string): string {
  let value: unknown = MESSAGES[locale];
  for (const part of key.split(".")) value = (value as Record<string, unknown> | undefined)?.[part];
  if (typeof value !== "string") throw new Error(`no message ${key} in ${locale}`);
  const runs = value.replace(/<\/?[a-z]+>/g, "").split(/\{[^}]*\}/).map((run) => run.trim());
  return runs.reduce((longest, run) => (run.length > longest.length ? run : longest), "").replace(/\s+/g, " ");
}

/**
 * What the pages below show only while payments are on (sections.tsx `Pricing`, pricing.ts `billingQuestions`), and
 * the test-mode note of a payments test build (`legal.testMode`, TestBanner).
 */
const PAYMENTS_WORDS = [
  "legal.testMode",
  "marketing.pricing.leadPaid",
  "marketing.pricing.proLive.cta",
  "marketing.pricing.proLive.terms",
  "marketing.pricing.service.cta",
  "marketing.pricing.billing.items.pay.q",
  "marketing.pricing.billing.items.ends.q",
];

/** Pages that must show none of these words and link to none of these addresses. */
const MUST_NOT_SHOW: readonly { path: string; words: readonly string[]; links: readonly RegExp[] }[] = (["de", "en", "ar"] as const).flatMap((locale) =>
  ["", "/funktionen", "/hilfe", "/sicherheit", "/agb", "/datenschutz", "/impressum"].map((page) => ({
    path: `/${locale}${page}`,
    words: PAYMENTS_WORDS.map((key) => shown(locale, key)),
    links: [/\/checkout\//, /\/service$/, /\/kuendigen$/, /\/widerruf$/, /\/widerrufsbelehrung$/],
  })),
);

test.describe.configure({ mode: "parallel" });

test("the server runs the production-shape build", async ({ request }) => {
  const id = path.join(import.meta.dirname, "..", DIST, "BUILD_ID");
  expect(existsSync(id), `${DIST}/BUILD_ID: run node scripts/build-production-shape.mjs first`).toBe(true);
  const html = await (await request.get("/en")).text();
  // Next names the build's id in every page's flight data.
  expect(html).toContain(readFileSync(id, "utf8").trim());
});

for (const row of MUST_404) {
  test(`404: ${row.path}`, async ({ request }) => {
    const response = await request.get(row.path, { maxRedirects: 0 });
    expect(response.status(), row.why).toBe(404);
  });
}

for (const row of MUST_REFUSE) {
  test(`refused: POST ${row.path}`, async ({ request, baseURL }) => {
    const response = await request.post(row.path, { data: row.body, headers: { origin: baseURL ?? "" } });
    const answer = (await response.json().catch(() => ({}))) as { error?: string };
    expect({ status: response.status(), error: answer.error }, row.why).toEqual({ status: row.status, error: row.error });
  });
}

for (const row of BOOKINGS_ABSENT) {
  test(`no booking address: ${row.method} ${row.path}`, async ({ request, baseURL }) => {
    // A page follows redirects: without real accounts no creator address exists, so `/mira/termin` first gets the
    // language prefix every unknown address gets (307 to /de/mira/termin, as /mira does) and then the 404 page. A
    // route answers at once.
    const response =
      row.method === "GET"
        ? await request.get(row.path, { maxRedirects: row.page === true ? 3 : 0 })
        : await request.post(row.path, { data: row.body, headers: { origin: baseURL ?? "" }, maxRedirects: 0 });
    expect(response.status(), "bookings need real accounts and NEXT_PUBLIC_BOOKINGS").toBe(404);
    // A route that does not exist says nothing; a page is the site's 404 page.
    if (row.page !== true) expect(await response.text(), "no body").toBe("");
  });
}

for (const row of MUST_NOT_SHOW) {
  test(`nothing of it on ${row.path || "/"}`, async ({ page }) => {
    const response = await page.goto(row.path);
    expect(response?.status()).toBe(200);
    // Everything the page holds as text, folded parts included (an FAQ answer), but not its scripts' data.
    const text = await page.evaluate(() => {
      const body = document.body.cloneNode(true) as HTMLElement;
      for (const element of body.querySelectorAll("script, style, template")) element.remove();
      return body.textContent.replace(/\s+/g, " ");
    });
    for (const word of row.words) {
      expect(word.length, "a word to look for").toBeGreaterThan(3);
      expect(text, word).not.toContain(word);
    }
    const hrefs = await page.locator("a[href]").evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).pathname));
    for (const link of row.links) expect(hrefs.filter((href) => link.test(href)), String(link)).toEqual([]);
  });
}

/** The booking pickers' words on /design (ADR 0127, D2.2): the calendar's legend, the times' zone, the menu's button. */
const BOOKING_PICKER_WORDS = ["design.kitV3.calendar.legend", "design.kitV3.times.zone", "design.kitV3.addToCalendar.label"];

for (const locale of ["de", "en", "ar"] as const) {
  test(`no booking picker on /${locale}/design`, async ({ page }) => {
    // At the gallery's anchor, which it draws only near the window.
    const response = await page.goto(`/${locale}/design#creatorTone`);
    expect(response?.status()).toBe(200);
    // Both islands have rendered (the kit and the creator tone gallery), so an absence means something.
    await expect(page.locator('#kitV3 [data-kit-piece="combobox"]')).toBeVisible({ timeout: 20_000 });
    await page.locator("#creatorTone").scrollIntoViewIfNeeded();
    await expect(page.locator("#creatorTone [data-creator-look]").first()).toBeAttached({ timeout: 20_000 });
    await expect(page.locator('[data-kit-piece="calendar"], [data-kit-piece="times"], [data-kit-piece="stepper"], [data-kit-piece="add-to-calendar"]')).toHaveCount(0);
    await expect(page.locator("main table[role=grid], main ol[aria-label] [aria-current=step]")).toHaveCount(0);
    const text = await page.evaluate(() => {
      const body = document.body.cloneNode(true) as HTMLElement;
      for (const element of body.querySelectorAll("script, style, template")) element.remove();
      return body.textContent.replace(/\s+/g, " ");
    });
    for (const word of BOOKING_PICKER_WORDS.map((key) => shown(locale, key))) expect(text, word).not.toContain(word);
  });
}
