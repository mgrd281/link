import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { sitePath } from "../src/i18n/pathnames";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

/**
 * Production shape (programme phase G.7, SA-7): on a build made the way production is made today (no `NEXT_PUBLIC_*`
 * feature flag, Supabase settings as production has them but pointing at nothing, `VERCEL_ENV=production`;
 * scripts/build-production-shape.mjs), nothing that needs a backend production lacks is visible or reachable.
 *
 *   node scripts/build-production-shape.mjs
 *   E2E_PRODUCTION_SHAPE=1 npx playwright test --project production-shape
 *
 * Real accounts are on, as on production (its client carries the hosted project's URL and publishable key, and /app
 * asks for a sign-in: live check of 2026-12-20; until then this shape had no Supabase variable and tested the demo).
 * The Supabase address is the discard port of this machine (`http://127.0.0.1:9`), where nothing listens: what asks
 * the database meets a refused connection, and nothing reaches a real project.
 *
 * Four tables: addresses that must answer 404, API calls that must be refused (with the route's own answer for a
 * missing backend), the booking routes (404), and pages that must carry none of the listed words and no link to the
 * listed addresses. They start with today's off features (payments, manual publishing with real accounts); every
 * later phase adds the rows of what it ships behind a flag (bookings: `NEXT_PUBLIC_BOOKINGS`). A build with a test
 * flag forced on fails every row but the first one (scripts/check-production-shape-forced.mjs proves it: payments,
 * manual publishing and bookings).
 *
 * Bookings: the forced run sets `NEXT_PUBLIC_BOOKINGS=1` as well, with what the bookings build guard asks for with real
 * accounts (`EMAIL_TRANSPORT=tem` and dummy secrets, scripts/check-production-shape-forced.mjs). Phase B3's routes are
 * rows of `BOOKINGS_ABSENT`: every booking route answers 404 with no body (`absent()` in
 * features/bookings/server/respond.ts), as a route that does not exist, before it asks the database. The flow's pages
 * (`/<name>/termin`, `/b/<name>`) are not rows: they read the creator's page before the flag decides (a project renamed
 * to the word keeps its address, ADR 0110 §1), so with the database out of reach they answer the creator pages' 500 in
 * both shapes and could not fail here; e2e/bookings-http-real.spec.ts ("bookings off") proves them against the local
 * stack. The phases that add booking screens (B4, B6, B8) add their 404s, refusals and words here, and the forced run
 * then proves each of them fails: B4's manage page (`/<locale>/termin`) and the examples' flows with their times,
 * the example pages' booking links, which lead into the flows only with the flag, B6's Buchungen in the dashboard
 * (its four panes, a 404 like every gated dashboard route) and the owner's route (`/api/bookings/owner`), and B7's
 * calendar feed (`/api/booking-feed/<token>`) and calendars job. D2.2's booking pickers (calendar, times, stepper, add
 * to calendar) render on /design only with the flag: the last test below checks that /design shows none of them.
 * `siteState().bookings` is false
 * here without a call to the database (features/bookings/server/migration.ts asks only with the flag on).
 *
 * Each row must be able to fail on its own: the server has a (dummy) service key, so the publish route answers
 * `unavailable` only because the build has no manual-publishing flag (with it, it asks for a sign-in: 401); the words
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
    { path: `/${locale}/directions/poster?page=booking`, why: "the booking block's sample needs bookings (ADR 0110 §7)" },
    { path: `/${locale}/app/settings/publishing`, why: "the switch for manual publishing needs its flag (ADR 0098)" },
    { path: `/${locale}/termin`, why: "the visitor's manage page and its code form need bookings (plan B4 item 2)" },
    { path: `/${locale}/p/sarah-neumann/termin`, why: "the examples' flows need bookings (plan B4 item 3)" },
    ...["", "/LY-4K7QX2"].map((booking) => ({ path: `/${locale}/admin/bookings${booking}`, why: "the team's bookings need bookings (plan B8 item 2)" })),
    ...["", "/services", "/hours", "/options"].map((pane) => ({ path: `/${locale}/app/bookings${pane}`, why: "Buchungen in the dashboard needs bookings (plan B6 item 1)" })),
  ]),
  ...["coach-yara", "mira-sol"].map((slug) => ({ path: `/de/p/${slug}/termin`, why: "the examples' flows need bookings (plan B4 item 3)" })),
  { path: "/de/p/sarah-neumann/termin/slots?option=00000000-0000-4000-8000-000000000000&from=2027-01-04&days=7", why: "an example flow's times need bookings" },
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
  { path: "/api/account/publish", body: { action: "publish" }, status: 409, error: "unavailable", why: "manual publishing with real accounts needs its flag (ADR 0098)" },
];

/**
 * The booking flow's routes (ADR 0110, phase B3), which exist only with the flag. With it forced on, the routes answer
 * their own refusals (400 for these bodies, 403 for a foreign origin) or meet the absent database (500), so each row
 * fails there.
 */
const BOOKINGS_ABSENT: readonly { method: "GET" | "POST"; path: string; body?: unknown }[] = [
  { method: "POST", path: "/api/bookings/mira", body: {} },
  { method: "GET", path: "/api/bookings/mira/slots?option=00000000-0000-4000-8000-000000000000&from=2027-01-04" },
  { method: "POST", path: "/api/bookings/mira/status", body: {} },
  { method: "POST", path: "/api/bookings/mira/code", body: {} },
  { method: "POST", path: "/api/bookings/mira/link", body: {} },
  { method: "POST", path: "/api/bookings/mira/email", body: {} },
  { method: "POST", path: "/api/bookings/manage", body: {} },
  { method: "POST", path: "/api/bookings/ics", body: {} },
  // The owner's actions that send mail (plan B6 item 2a): with the flag, a call without a sign-in is refused (401).
  { method: "POST", path: "/api/bookings/owner", body: { action: "cancel", booking: "00000000-0000-4000-8000-000000000000" } },
  // The team's actions that send mail (plan B8 item 1a): with the flag, a call without a sign-in is refused (401).
  { method: "POST", path: "/api/admin/bookings", body: { action: "resend", reference: "LY-4K7QX2", notification: "00000000-0000-4000-8000-000000000000" } },
  // The bookings as a calendar to subscribe to (plan B7 item 1): with the flag, the token is looked up in the absent
  // database (503).
  { method: "GET", path: `/api/booking-feed/${"a".repeat(64)}` },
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
 * What the pages below show only while payments are on (pricing-summary.tsx, pages/pricing-page.tsx, pricing.ts), and
 * the test-mode note of a payments test build (`legal.testMode`, TestBanner).
 */
const PAYMENTS_WORDS = [
  "legal.testMode",
  "marketing.pricing.leadPaid",
  "sitePages.pricing.leadPaid",
  "marketing.pricing.proLive.cta",
  "marketing.pricing.proLive.terms",
  "marketing.pricing.service.cta",
  "marketing.pricing.billing.items.pay.q",
  "marketing.pricing.billing.items.ends.q",
];

/**
 * The website's booking lines (plan B8 item 4). They need the bookings migration on the database as well as the flag, so
 * the forced run, whose database is out of reach, does not show them: they can never fail a row of their own and stand
 * with the payments' words, which do. That a build with bookings live shows each one, and a build without the flag
 * none, is e2e/bookings-site-real-app.spec.ts.
 */
const BOOKING_WORDS = [
  "marketing.pricing.free.lines.bookings",
  "marketing.bookings.title",
  "sitePages.features.groups.bookings.lead",
  "help.articles.buchungen-einrichten.summary",
  "help.articles.termin-buchen.summary",
];

const LINKS = [/\/checkout\//, /\/termin$/, /\/service$/, /\/kuendigen$/, /\/widerruf$/, /\/widerrufsbelehrung$/];

/**
 * Pages that must show none of these words and link to none of these addresses. Each must answer: the contract for data
 * processing (/avv, ADR 0142) stands on the website without the flag, for whoever reads it before accepting it.
 */
const MUST_NOT_SHOW: readonly { path: string; words: readonly string[]; links: readonly RegExp[] }[] = (["de", "en", "ar"] as const).flatMap((locale) => [
  ...["", "/preise", "/funktionen", "/hilfe", "/sicherheit", "/agb", "/datenschutz", "/avv", "/impressum"].map((page) => ({
    path: `/${locale}${sitePath(locale, page)}`,
    words: [...PAYMENTS_WORDS, ...BOOKING_WORDS].map((key) => shown(locale, key)),
    links: LINKS,
  })),
  // The gallery's category (plan B8 item 4), a word other pages may use: in the forced run the footer's links fail the row.
  { path: `/${locale}/templates`, words: [shown(locale, "booking.block.name")], links: LINKS },
]);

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
  test(`no booking route: ${row.method} ${row.path}`, async ({ request, baseURL }) => {
    const response =
      row.method === "GET"
        ? await request.get(row.path, { maxRedirects: 0 })
        : await request.post(row.path, { data: row.body, headers: { origin: baseURL ?? "" }, maxRedirects: 0 });
    expect(response.status(), "bookings need NEXT_PUBLIC_BOOKINGS").toBe(404);
    // A route that does not exist says nothing.
    expect(await response.text(), "no body").toBe("");
  });
}

// ADR 0128 (H3.1): failure reports exist only with NEXT_PUBLIC_ERROR_REPORTS. With the switch the route answers 204.
// The System card and the second step need no row (401 and the gate are the same in both shapes).
test("no page carries the loading-time script", async ({ request }) => {
  for (const page of ["/de", "/de/preise", "/de/p/ronja-feldkamp", "/de/login"]) {
    const html = await (await request.get(page)).text();
    expect(html.length, page).toBeGreaterThan(1000);
    expect(html, page).not.toContain("/api/collect");
  }
});

test("no failure reports: POST /api/client-error", async ({ request, baseURL }) => {
  const report = { k: "screen", n: "TypeError", m: "x is not a function", s: "", p: "/app", l: "de" };
  const response = await request.post("/api/client-error", { headers: { origin: baseURL ?? "" }, data: report, maxRedirects: 0 });
  expect(response.status(), "failure reports need NEXT_PUBLIC_ERROR_REPORTS").toBe(404);
  expect(await response.text(), "no body").toBe("");
});

// Plans B5 and B7: the jobs pg_cron's worker_call posts to, the bookings' and the calendars', are absent without the flag,
// even for a caller with the server's own maintenance secret (the shape sets one, as production has after O.7, so the 404
// is the flag's; with the flag each route answers 202, so these rows fail in check-production-shape-forced.mjs as they
// must).
for (const [job, path] of [
  ["bookings", "/api/maintenance/bookings"],
  ["calendars", "/api/maintenance/booking-calendars"],
] as const) {
  test(`no ${job} job: POST ${path} with a maintenance secret`, async ({ request }) => {
    const response = await request.post(path, { headers: { authorization: "Bearer production-shape-forced" }, maxRedirects: 0 });
    expect(response.status(), `the ${job} job needs NEXT_PUBLIC_BOOKINGS`).toBe(404);
    expect(await response.text()).toBe("");
  });
}

test("the website has one plan, no contact form, and what is planned stands on /funktionen alone (SA-7, D3.4, D3.9)", async ({ page, request }) => {
  // No e-mail goes out there. This stands before the plans, which make the row fail in the forced run (that one has a
  // transport and still no form, because the privacy policy has no section on messages).
  await page.goto("/de/kontakt");
  await expect(page.locator("[data-contact-email]")).toBeVisible();
  await expect(page.locator("main form")).toHaveCount(0);
  expect((await request.post("/api/contact", { data: {} })).status()).toBe(409);
  await page.goto("/de");
  await expect(page.locator("#pricing [data-plan]")).toHaveCount(1);
  // Pages are counted there, manual publishing and Ticketmaster are not there yet: five lines, none of them planned.
  await expect(page.locator('#pricing [data-plan="free"] li')).toHaveCount(5);
  await expect(page.locator("#bookings")).toHaveCount(0);
  await page.goto("/de/funktionen#geplant");
  await expect(page.locator("[data-planned]")).toHaveCount(5);
});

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

/** The examples with a booking link (plan B4 item 3): it leads to example.com, never into an example flow, without the flag. */
const EXAMPLE_FLOW_PAGES = [
  ["coach-yara", "en"],
  ["mira-sol", "en"],
  ["sarah-neumann", "de"],
] as const;

for (const [slug, locale] of EXAMPLE_FLOW_PAGES) {
  test(`no way into an example flow from /${locale}/p/${slug}`, async ({ page }) => {
    const response = await page.goto(`/${locale}/p/${slug}`);
    expect(response?.status()).toBe(200);
    // Our own addresses only: the page's outside booking link (example.com/<slug>/…) stays, as it should.
    const own = await page.locator("a[href]").evaluateAll((links) =>
      links.map((link) => new URL((link as HTMLAnchorElement).href)).filter((url) => url.origin === location.origin).map((url) => url.pathname),
    );
    expect(own.filter((href) => href.endsWith("/termin")), "a link into a booking flow").toEqual([]);
    await expect(page.locator('[data-block="booking-action"], [data-block="booking"], [data-booking]')).toHaveCount(0);
    // A lawyer's page has no example flow in any build (ADR 0142). Checked here, not in a row of its own: one that holds
    // with the flag as well could not fail in the forced run.
    expect((await page.request.get(`/${locale}/p/moritz-albrecht/termin`, { maxRedirects: 0 })).status()).toBe(404);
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
