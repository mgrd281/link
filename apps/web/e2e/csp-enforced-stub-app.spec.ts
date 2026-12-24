import { expect, test, type Page } from "@playwright/test";

import { CSP_ENFORCED } from "../src/lib/csp-areas";

import { collectViolations, expectNone, mark, sameDocument, scrollThrough, stubAccount, stubSignIn, sweep, type Violation } from "./csp";

/**
 * From the website to the till under the enforced policy (H2.2). The enforced policy names no payment provider, so a
 * checkout reached inside a document that carries it loads itself anew (components/own-document.tsx), and one order is
 * begun once. Stripe.js and the checkout's routes are answered in the browser; nothing reaches Stripe. By hand, like every
 * stub spec: a build with payments in test mode (the head of e2e/stub-app.spec.ts) and the stand-in, then
 * `E2E_STUB=1 … npx playwright test csp-enforced-stub-app.spec.ts --project desktop --project mobile`.
 */

const STUB = process.env.E2E_STUB === "1";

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

/**
 * While the area somebody came from only reports, the checkout stays in that document, whose report-only policy names no
 * Stripe either: the browser reports Stripe.js there and blocks nothing. That report, and only that one, is expected then.
 */
const unexpected = (found: Violation[], from: "website" | "signIn") =>
  found.filter((violation) => CSP_ENFORCED[from] || !(violation.disposition === "report" && violation.blocked.startsWith("https://js.stripe.com/")));

test.describe("from the website to the till (stub)", () => {
  test.skip(!STUB, "Needs the stub build with payments and the Supabase stand-in (E2E_STUB=1).");

  for (const [from, link, till, kind] of [
    ["/de/preise", "/de/checkout/pro", "/de/checkout/pro", "pro"],
    ["/de/service", "/de/checkout/service?package=", "/de/checkout/service", "service"],
  ] as const) {
    test(`${from} → the ${kind} checkout: the payment field, one order begun`, async ({ page, context, baseURL }) => {
      const found = await collectViolations(page);
      const begun = await payments(page);
      await stubSignIn(context, baseURL, await stubAccount());
      await sweep(page, from);
      await mark(page);
      await page.locator(`main a[href^="${link}"]:visible`).first().click();
      await page.waitForURL(`**${till}**`);
      await expect(page.locator("[data-fake-payment-field]")).toBeVisible();
      await scrollThrough(page);
      expect(await sameDocument(page), "a new document exactly when the website is enforced").toBe(!CSP_ENFORCED.website);
      expect(begun).toEqual([kind]);
      expectNone(`${from} to the till`, unexpected(found, "website"));
    });
  }

  test("the same through the sign-in on the way", async ({ page, context, baseURL }) => {
    const found = await collectViolations(page);
    const begun = await payments(page);
    await stubSignIn(context, baseURL, await stubAccount());
    await page.goto("/de/login?next=%2Fcheckout%2Fpro");
    await page.waitForURL("**/de/checkout/pro");
    await expect(page.locator("[data-fake-payment-field]")).toBeVisible();
    await scrollThrough(page);
    expect(begun).toEqual(["pro"]);
    expectNone("through the sign-in to the till", unexpected(found, "signIn"));
  });
});
