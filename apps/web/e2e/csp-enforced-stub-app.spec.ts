import { expect, test, type Page } from "@playwright/test";

import { fittingStart } from "../src/lib/csp-areas";

import { collectViolations, expectNone, mark, sameDocument, scrollThrough, stubAccount, stubSignIn, sweep, type Violation } from "./csp";

/**
 * From the website, the sign-in and the dashboard to the till (H2.2), in whatever state the words of lib/csp-areas.ts
 * are: all off, the first release (sign-in and team on, website off) or all on. The enforced policy names no payment
 * provider, so a checkout reached inside a document that carries it loads itself anew (components/own-document.tsx), and
 * one order is begun once. A click, the back button and a reload; nothing is ever blocked and Stripe's field draws.
 * Stripe.js and the checkout's routes are answered in the browser; nothing reaches Stripe. By hand, like every stub spec:
 * a build with payments in test mode (the head of e2e/stub-app.spec.ts) and the stand-in, then
 * `E2E_STUB=1 … npx playwright test csp-enforced-stub-app.spec.ts --project desktop --project mobile`.
 *
 * Where the area somebody came from only reports, the checkout stays in that document, whose report-only policy names no
 * Stripe: the browser reports Stripe.js there (mode=report) and blocks nothing. That happens without this file's package
 * too, so Vercel's log has such lines already.
 */

const STUB = process.env.E2E_STUB === "1";

/** Whether a checkout reached from a document that began at `from` loads itself anew, by the words as they stand. */
const loadsAnew = (from: string, till: string): boolean => {
  const [path = ""] = from.split("?");
  return path !== till && !new RegExp(fittingStart("checkout", undefined, true) ?? "", "i").test(path);
};

async function payments(page: Page): Promise<string[]> {
  const begun: string[] = [];
  await page.route("https://js.stripe.com/v3/", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "window.Stripe = () => ({ initCheckout: async () => ({ createPaymentElement: () => ({ mount(el) { el.innerHTML = '<div data-fake-payment-field>4242</div>'; }, destroy() {}, on(_e, ready) { setTimeout(ready, 0); } }), confirm: async () => ({ type: 'error', error: {} }) }) });",
    }),
  );
  await page.route("**/api/checkout/plan", (route) => route.fulfill({ json: { startAt: "2026-12-08T08:00:00Z", dueAt: "2026-12-10T17:00:00Z", briefingBy: "2026-12-09T11:00:00Z" } }));
  await page.route("**/api/checkout/consent", (route) => route.fulfill({ json: { ok: true } }));
  for (const kind of ["pro", "service"]) {
    await page.route(`**/api/checkout/${kind}`, (route) => {
      begun.push(kind);
      return route.fulfill({ json: { sessionId: `cs_stub_${kind}`, clientSecret: `cs_stub_${kind}_secret` } });
    });
  }
  return begun;
}

const field = (page: Page) => expect(page.locator("[data-fake-payment-field]")).toBeVisible();

/** Nothing was blocked; a report-only report of Stripe.js is expected only where the checkout kept an earlier document. */
function nothingBlocked(label: string, found: Violation[], keptEarlierDocument: boolean): void {
  expectNone(label, found.filter((violation) => !(keptEarlierDocument && violation.disposition === "report" && violation.blocked.startsWith("https://js.stripe.com/"))));
}

/** The click that starts the way: a link to the checkout on the page somebody comes from. */
const WAYS = [
  { from: "/de/preise", link: "/de/checkout/pro", till: "/de/checkout/pro", kind: "pro" },
  { from: "/de/service", link: "/de/checkout/service?package=", till: "/de/checkout/service", kind: "service" },
  { from: "/de/app/settings/plan", link: "/de/checkout/pro", till: "/de/checkout/pro", kind: "pro" },
] as const;

test.describe("from the website and the dashboard to the till (stub)", () => {
  test.skip(!STUB, "Needs the stub build with payments and the Supabase stand-in (E2E_STUB=1).");

  for (const { from, link, till, kind } of WAYS) {
    test(`${from} → the ${kind} checkout by a click, then by reload and by the back button`, async ({ page, context, baseURL }) => {
      // A signed-in dashboard never goes network-quiet: each walk through it waits its full time.
      test.setTimeout(150_000);
      const found = await collectViolations(page);
      const begun = await payments(page);
      await stubSignIn(context, baseURL, await stubAccount());
      await sweep(page, from);
      const target = page.locator(`main a[href^="${link}"]:visible`).first();
      test.skip((await target.count()) === 0, "This page offers no way to the till to this account.");
      await mark(page);
      await target.click();
      await page.waitForURL(`**${till}**`);
      await field(page);
      await scrollThrough(page);
      // The dashboard's link is a document's own, whatever is switched on; the website's stays in the document that fits.
      const anew = from.startsWith("/de/app/") || loadsAnew(from, till);
      expect(await sameDocument(page), "a new document from the dashboard, else exactly when the earlier one carries the enforced policy").toBe(!anew);
      expect(begun).toEqual([kind]);
      nothingBlocked(`${from} to the till by a click`, found, !anew);

      found.length = 0;
      await page.reload();
      await field(page);
      expect(begun).toEqual([kind, kind]);
      nothingBlocked("the checkout after a reload", found, false);

      // Away from the till (a full load, once Stripe.js is there) and back.
      await page.locator('header a[href="/de"]').first().click();
      await page.waitForURL("**/de");
      found.length = 0;
      await page.goBack();
      await page.waitForURL(`**${till}**`);
      await field(page);
      nothingBlocked("the checkout by the back button", found, false);
    });
  }

  test("the same through the sign-in on the way", async ({ page, context, baseURL }) => {
    const found = await collectViolations(page);
    const begun = await payments(page);
    await stubSignIn(context, baseURL, await stubAccount());
    await page.goto("/de/login?next=%2Fcheckout%2Fpro");
    await page.waitForURL("**/de/checkout/pro");
    await field(page);
    await scrollThrough(page);
    expect(begun).toEqual(["pro"]);
    // The sign-in's redirect may itself be a full load; a report-only one is expected only when the document was kept.
    const began = await page.evaluate(() => new URL(performance.getEntriesByType("navigation")[0]?.name ?? "").pathname);
    if (loadsAnew("/de/login", "/de/checkout/pro")) expect(began, "the checkout is a document of its own after an enforced login").toBe("/de/checkout/pro");
    nothingBlocked("through the sign-in to the till", found, began !== "/de/checkout/pro");

    found.length = 0;
    await page.reload();
    await field(page);
    nothingBlocked("the checkout after a reload, the sign-in behind it", found, false);
    await page.locator('header a[href="/de"]').first().click();
    await page.waitForURL("**/de");
    found.length = 0;
    await page.goBack();
    await page.waitForURL("**/de/checkout/pro");
    await field(page);
    nothingBlocked("back to the checkout, the sign-in behind it", found, false);
  });

  test("in Arabic the checkout says it is German only, and its link leads to the field", async ({ page, context, baseURL }) => {
    const found = await collectViolations(page);
    const begun = await payments(page);
    await stubSignIn(context, baseURL, await stubAccount());
    await sweep(page, "/ar/pricing");
    await mark(page);
    await page.locator('main a[href^="/ar/checkout/pro"]:visible').first().click();
    await page.waitForURL("**/ar/checkout/pro");
    await expect(page.locator('main a[href^="/de/checkout/pro"]')).toBeVisible();
    expect(begun).toEqual([]);
    await page.locator('main a[href^="/de/checkout/pro"]').click();
    await page.waitForURL("**/de/checkout/pro");
    await field(page);
    await scrollThrough(page);
    expect(begun).toEqual(["pro"]);
    const anew = !(await sameDocument(page));
    if (loadsAnew("/ar/pricing", "/de/checkout/pro")) expect(anew, "a new document whenever the website is enforced").toBe(true);
    nothingBlocked("from the Arabic prices to the till", found, !anew);
  });
});
