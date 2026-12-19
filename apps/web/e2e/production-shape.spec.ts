import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

/**
 * Production shape (programme phase G.7, SA-7): on a build made the way production is made today (no `NEXT_PUBLIC_*`
 * feature flag, no Supabase variable, `VERCEL_ENV=production`; scripts/build-production-shape.mjs), nothing that needs
 * a backend production lacks is visible or reachable.
 *
 *   node scripts/build-production-shape.mjs
 *   E2E_PRODUCTION_SHAPE=1 npx playwright test --project production-shape
 *
 * Three tables: addresses that must answer 404, API calls that must be refused (with the route's own answer for a
 * missing backend), and pages that must carry none of the listed words and no link to the listed addresses. They start with today's off features
 * (payments, manual publishing with real accounts); every later phase adds the rows of what it ships behind a flag
 * (bookings: `NEXT_PUBLIC_BOOKINGS`). A build with a test flag forced on (for example `FORCE=NEXT_PUBLIC_PAYMENTS=test`
 * with Supabase variables) fails here.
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

/** Pages that must show none of these words and link to none of these addresses. */
const MUST_NOT_SHOW: readonly { path: string; words: readonly RegExp[]; links: readonly RegExp[] }[] = [
  ...["de", "en", "ar"].flatMap((locale) =>
    ["", "/funktionen", "/hilfe", "/sicherheit", "/agb", "/datenschutz", "/impressum"].map((page) => ({
      path: `/${locale}${page}`,
      // The payments test-mode banner and checkout words (messages: `testMode`).
      words: [/Testmodus/i, /Test mode/i, /TEST MODE/],
      links: [/\/checkout\//, /\/service$/, /\/kuendigen$/, /\/widerruf$/],
    })),
  ),
];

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

for (const row of MUST_NOT_SHOW) {
  test(`nothing of it on ${row.path || "/"}`, async ({ page }) => {
    const response = await page.goto(row.path);
    expect(response?.status()).toBe(200);
    const text = await page.locator("body").innerText();
    for (const word of row.words) expect(text, String(word)).not.toMatch(word);
    const hrefs = await page.locator("a[href]").evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).pathname));
    for (const link of row.links) expect(hrefs.filter((href) => link.test(href)), String(link)).toEqual([]);
  });
}
