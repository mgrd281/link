import { expect, test } from "@playwright/test";

import { sitePath } from "../src/i18n/pathnames";

import { enterDemoCode } from "./auth";
import { CSP_ENFORCED, enforcedSources } from "../src/lib/csp-areas";
import { collectViolations, expectNone, STUB_URL, stubAccount, stubSignIn, sweep } from "./csp";
import { LOCALES, ROUTES } from "./routes";

/**
 * The Content-Security-Policy (E-05, ADR 0090-csp-and-limits): report-only on every kind of page, enforced as well on
 * the areas that are switched on (lib/csp-areas.ts; the evidence for those is e2e/csp-enforced-app.spec.ts), Stripe's hosts only on checkout pages, framing only for the example pages the gallery
 * frames, and not one violation on the site's routes, the example pages and the dashboard's and the
 * team area's journeys. The booking addresses enforce a stricter policy of their own from day one
 * (ADR 0110 §17): `connect-src 'self'` only, no frames, `base-uri 'none'`; the flow's page itself is
 * checked for violations under it by e2e/bookings-http-real.spec.ts (it renders only with real accounts).
 * Every violation the browser reports (`securitypolicyviolation`, which fires in report-only mode too)
 * is printed in the run's output before the test fails on it. The server's own log of the reports
 * (/api/csp-report, one `csp-report …` line each) shows in the output as well.
 *
 * Also: the old password pages answer 308 to sign-in, and the iPhone app's routes answer a method they
 * do not take with 405 and no-store.
 */

const REPORT_ONLY = "content-security-policy-report-only";
const STUB = process.env.E2E_STUB === "1";
/** The demo build's team code (as the other team specs use it; real accounts refuse it). */
const TEAM_CODE = "linkyo-team-4827";

/** Whether an address's document also carries the enforcing header, as the words in lib/csp-areas.ts stand. */
const enforcedOn = (path: string): boolean => {
  const [pathname = ""] = path.split("?");
  return enforcedSources(CSP_ENFORCED).some((source) => new RegExp(`^${source.replace("/:locale(", "/(").replace("/:path*", "(?:/.*)?")}/?$`).test(pathname));
};

test.describe("the policy header", () => {
  test("is sent report-only on the site, an example page, a creator address, the dashboard and the team area; Stripe only on checkout", async ({ request }) => {
    const policies = new Map<string, string>();
    for (const path of ["/de", "/de/p/ronja-feldkamp", "/u/mira", "/de/app", "/de/admin", "/de/login", "/de/checkout/pro", "/de/checkout/service", "/api/collect"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      const policy = response.headers()[REPORT_ONLY] ?? "";
      expect(policy, path).toContain("default-src 'self'");
      expect(policy, path).toContain("object-src 'none'");
      expect(policy, path).toContain("report-uri /api/csp-report");
      // Enforced where an area is switched on, with the very same value; nowhere else.
      expect(response.headers()["content-security-policy"], path).toBe(enforcedOn(path) ? policy : undefined);
      policies.set(path, policy);
    }
    for (const [path, policy] of policies) {
      const checkout = path.startsWith("/de/checkout/");
      expect(policy.includes("https://js.stripe.com"), path).toBe(checkout);
      expect(policy.includes("api.stripe.com"), path).toBe(checkout);
      // Only the example pages may be framed (by the templates gallery, on our own origin).
      expect(policy, path).toContain(path.startsWith("/de/p/") ? "frame-ancestors 'self'" : "frame-ancestors 'none'");
      expect(policy, path).toContain("frame-src 'self' https://www.youtube-nocookie.com");
      expect(policy, path).toContain("script-src-attr 'none'");
      expect(policy, path).toContain("base-uri 'none'");
      // A creator's own clip (ADR 0024): on every area's addresses, whose documents lead on to the previews, nowhere else.
      expect(policy.includes("media-src 'self' https:;"), path).toBe(["/de", "/de/login", "/de/admin"].includes(path));
    }
  });

  test("one page has one spelling: any other leads to it once, its query kept (ADR 0138)", async ({ request, baseURL }) => {
    const own = new URL(baseURL ?? "");
    for (const [address, plain] of [
      ["/de/%6Cogin?next=%2Fapp%2Fsettings", "/de/login?next=%2Fapp%2Fsettings"],
      ["/de/login%09", "/de/login"],
      ["/%64%65/%61dmin/customers", "/de/admin/customers"],
      ["/de/%61dmin/customers/x.y", "/de/admin/customers/x.y"],
      ["/de/termi%6E", "/de/termin"],
      ["/mira/termi%6e?lang=en", "/mira/termin?lang=en"],
      ["/ar/%6E%D8%B5", "/ar/n%D8%B5"],
      ["/%09/host", "/host"],
    ] as const) {
      const response = await request.get(address, { maxRedirects: 0 });
      expect(response.status(), address).toBe(308);
      const to = new URL(response.headers().location ?? "", own);
      expect(`${to.pathname}${to.search}`, address).toBe(plain);
      expect(to.host, address).toBe(own.host);
      expect((await request.get(plain, { maxRedirects: 0 })).status(), `${plain} is where it ends`).not.toBe(308);
    }
    for (const address of ["/de/%D8%B5%D9%81%D8%AD%D8%A9", "/de/a%2Fb", "/de/100%25", "/de/app?source=app", "/api/auth/confirm?code=%61%62", "/media/motion/f%C3%BCr.jpg", "/media/my%20clip.mp4"]) expect((await request.get(address, { maxRedirects: 0 })).status(), address).not.toBe(308);
  });

  test("the booking addresses enforce their own policy: our own routes only, no frames, no base (ADR 0110 §17); the report-only policy stays beside it", async ({ request }) => {
    // The flow on a creator's address, the manage page, an example's flow and the flow's root behind the proxy, whatever
    // they answer in this build (the flow exists only with real accounts and the flag; the headers come with the address).
    for (const path of ["/mira/termin", "/mira/termin?lang=en", "/de/termin", "/en/termin", "/ar/termin", "/de/p/ronja-feldkamp/termin", "/b/mira", "/b/mira~en"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      const enforced = response.headers()["content-security-policy"] ?? "";
      const directives = new Map(enforced.split("; ").map((directive) => [directive.split(" ")[0] ?? "", directive]));
      expect(directives.get("default-src"), path).toBe("default-src 'self'");
      expect(directives.get("connect-src"), path).toBe("connect-src 'self'");
      expect(directives.get("frame-src"), path).toBe("frame-src 'none'");
      expect(directives.get("frame-ancestors"), path).toBe("frame-ancestors 'none'");
      expect(directives.get("base-uri"), path).toBe("base-uri 'none'");
      expect(directives.get("object-src"), path).toBe("object-src 'none'");
      expect(directives.get("form-action"), path).toBe("form-action 'self'");
      expect(directives.get("report-uri"), path).toBe("report-uri /api/csp-report");
      expect(enforced.includes("stripe"), path).toBe(false);
      expect(response.headers()[REPORT_ONLY] ?? "", path).toContain("default-src 'self'");
    }
    // A creator's page, its projects and the word's plural keep the site's report-only policy alone.
    for (const path of ["/mira", "/mira/termine", "/mira/terminal", "/de/p/ronja-feldkamp"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.headers()["content-security-policy"], path).toBeUndefined();
    }
  });

  test("/de/forgot and /de/reset-password answer 308 to /de/login, with one Location", async ({ request }) => {
    for (const locale of LOCALES) {
      for (const old of ["forgot", "reset-password"]) {
        const response = await request.get(`/${locale}/${old}`, { maxRedirects: 0 });
        expect(response.status(), old).toBe(308);
        const locations = response.headersArray().filter((header) => header.name.toLowerCase() === "location");
        expect(locations, old).toHaveLength(1);
        expect(new URL(locations[0]?.value ?? "", "http://x").pathname, old).toBe(`/${locale}/login`);
      }
    }
  });

  test("the iPhone app's routes answer GET and OPTIONS with 405 and no-store, never a cacheable answer", async ({ request }) => {
    for (const path of ["/api/app/page", "/api/auth/handoff"]) {
      for (const method of ["GET", "OPTIONS"]) {
        const response = await request.fetch(path, { method });
        expect(response.status(), `${method} ${path}`).toBe(405);
        expect(response.headers()["cache-control"], `${method} ${path}`).toBe("no-store");
        expect(response.headers().allow, `${method} ${path}`).toBe("POST");
      }
    }
  });

  test("/api/csp-report takes a report in either format, answers 204 and sets no cookie", async ({ request }) => {
    const legacy = await request.post("/api/csp-report", {
      headers: { "content-type": "application/csp-report" },
      data: JSON.stringify({ "csp-report": { "document-uri": "http://localhost/de?x=1", "blocked-uri": "https://evil.example/a.js", "effective-directive": "script-src-elem" } }),
    });
    expect(legacy.status()).toBe(204);
    expect(legacy.headers()["set-cookie"]).toBeUndefined();
    const modern = await request.post("/api/csp-report", {
      headers: { "content-type": "application/reports+json" },
      data: JSON.stringify([{ type: "csp-violation", body: { documentURL: "http://localhost/de", blockedURL: "inline", effectiveDirective: "style-src-attr" } }]),
    });
    expect(modern.status()).toBe(204);
    // A batch above 16 KB is still read (its first ten reports are logged, never more).
    const batch = Array.from({ length: 12 }, (_, n) => ({ type: "csp-violation", body: { documentURL: `http://localhost/de/${"x".repeat(2000)}`, blockedURL: "inline", effectiveDirective: `img-src-${String(n)}` } }));
    expect(JSON.stringify(batch).length).toBeGreaterThan(16 * 1024);
    const big = await request.post("/api/csp-report", { headers: { "content-type": "application/reports+json" }, data: JSON.stringify(batch) });
    expect(big.status()).toBe(204);
  });
});

test.describe("no violation", () => {
  // The sweep is long; the phone project checks the header above and the journeys below.
  test.skip(({ isMobile }) => isMobile, "One sweep of every route is enough (laptop).");

  for (const locale of LOCALES) {
    test(`on every route of e2e/routes.ts in ${locale}`, async ({ page }) => {
      test.setTimeout(600_000);
      const found = await collectViolations(page);
      for (const route of ROUTES) await sweep(page, `/${locale}${sitePath(locale, route)}`);
      expectNone(`routes (${locale}, ${String(ROUTES.length)} pages)`, found);
    });
  }

  test("on example pages, a prepared page with real videos and its player after a tap, and a gallery card in its frame", async ({ page }) => {
    test.setTimeout(240_000);
    const found = await collectViolations(page);
    // The player is answered here: no request reaches YouTube in a test.
    await page.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>player</title>" }));
    for (const path of ["/de/p/ronja-feldkamp", "/ar/p/elena-novak", "/de/p/lou-ferreira", "/de/p/journalist", "/de/templates", "/de/p/nizar"]) await sweep(page, path);
    // A YouTube player in its frame (frame-src).
    await page.getByRole("button", { name: /^Video von YouTube abspielen: / }).first().click();
    await expect(page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]')).toHaveCount(1);
    // The templates gallery shows an example page in its phone frame (frame-src 'self', frame-ancestors 'self').
    await page.goto("/en/templates");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^Preview / }).first().click();
    const frame = page.getByRole("dialog").locator('iframe[title^="Page preview"]');
    await expect(frame).toHaveAttribute("src", /^\/(de|en|ar)\/p\//);
    await expect.poll(() => frame.evaluate((element) => (element as HTMLIFrameElement).contentDocument?.readyState ?? "")).toBe("complete");
    expectNone("example pages, a player and a gallery card", found);
  });
});

test.describe("no violation in the dashboard and the team area (demo)", () => {
  test.skip(STUB, "The demo journeys need a demo build.");

  test("signing up, the welcome flow, every dashboard screen, and the team area", async ({ page }) => {
    test.setTimeout(240_000);
    const found = await collectViolations(page);
    const name = `csp-${Date.now().toString(36)}`;
    await page.goto(`/de/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/de/app/welcome");
    for (const path of ["/de/app", "/de/app/editor", "/de/app/work", "/de/app/design", "/de/app/analytics", "/de/app/invite", "/de/app/settings", "/de/app/settings/account", "/de/app/settings/address", "/de/app/settings/legal", "/de/app/settings/plan", "/de/app/settings/visibility", "/de/app/settings/publishing"]) {
      await sweep(page, path);
    }
    // The team area: the gate, then the overview with the demo's team code.
    await page.goto("/de/admin");
    await page.waitForLoadState("networkidle");
    await page.locator("#team-name").fill("Mara");
    await page.locator("#team-code").fill(TEAM_CODE);
    await page.locator("form button[type=submit]").click();
    // The answer takes a moment on purpose: without the heading every screen below would be the code gate.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/^(Hi|Hallo)/);
    for (const path of ["/de/admin/creators", "/de/admin/customers", "/de/admin/subscriptions", "/de/admin/analytics", "/de/admin/activity", "/de/admin/security", "/de/admin/team", "/de/admin/templates", "/de/admin/referrals"]) {
      await sweep(page, path);
      await expect(page.locator("main h1").first(), path).toBeVisible();
    }
    expectNone("dashboard and team area", found);
  });
});

// ─── Real accounts with the Supabase stand-in (E2E_STUB=1, its own build: e2e/stub-app.spec.ts) ───────


test.describe("real accounts (stub)", () => {
  test.skip(!STUB, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  test("/api/prepared answers 404 to a visitor and to a signed-in account without a team role", async ({ request }) => {
    const who = await stubAccount();
    const body = { email: "someone@example.com", username: "someone", locale: "de" };
    for (const headers of [{}, { authorization: `Bearer ${who.token}` }, { authorization: `Bearer ${"0".repeat(64)}` }]) {
      const response = await request.post("/api/prepared", { headers, data: body });
      expect(response.status()).toBe(404);
      expect(await response.json()).toEqual({ kind: "none" });
      expect(response.headers()["cache-control"]).toBe("no-store");
    }
  });

  test("the policy names this deployment's Supabase project for the browser, and Stripe only on checkout", async ({ request }) => {
    for (const path of ["/de", "/de/app", "/de/checkout/pro"]) {
      const policy = (await request.get(path, { maxRedirects: 0 })).headers()[REPORT_ONLY] ?? "";
      expect(policy, path).toContain(`connect-src 'self' ${new URL(STUB_URL).origin}`);
      expect(policy.includes("js.stripe.com"), path).toBe(path.startsWith("/de/checkout/"));
    }
  });

  test.skip(({ isMobile }) => isMobile, "One sweep is enough (laptop).");

  test("no violation on a real creator page, its project, the dashboard and both checkouts with Stripe's form", async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const found = await collectViolations(page);
    const who = await stubAccount();
    await sweep(page, `/${who.username}`);
    await sweep(page, `/${who.username}/tidewatch`);
    await stubSignIn(context, baseURL, who);
    for (const path of ["/de/app", "/de/app/editor", "/de/app/design", "/de/app/settings/plan"]) await sweep(page, path);
    // Stripe.js and the checkout's own routes, answered in the browser: nothing reaches Stripe.
    await page.route("https://js.stripe.com/v3/", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: "window.Stripe = () => ({ initCheckout: async () => ({ createPaymentElement: () => ({ mount(el) { el.innerHTML = '<div data-fake-payment-field>4242</div>'; }, destroy() {}, on(_e, ready) { setTimeout(ready, 0); } }), confirm: async () => ({ type: 'error', error: {} }) }) });",
      }),
    );
    await page.route("**/api/checkout/plan", (route) => route.fulfill({ json: { startAt: "2026-12-08T08:00:00Z", dueAt: "2026-12-10T17:00:00Z", briefingBy: "2026-12-09T11:00:00Z" } }));
    await page.route("**/api/checkout/service", (route) => route.fulfill({ json: { sessionId: "cs_stub_1", clientSecret: "cs_stub_1_secret" } }));
    await page.route("**/api/checkout/pro", (route) => route.fulfill({ json: { sessionId: "cs_stub_2", clientSecret: "cs_stub_2_secret" } }));
    await page.route("**/api/checkout/consent", (route) => route.fulfill({ json: { ok: true } }));
    await sweep(page, "/de/checkout/service?package=start");
    await expect(page.locator("[data-fake-payment-field]")).toBeVisible();
    await sweep(page, "/de/checkout/pro");
    expectNone("real pages, dashboard and checkouts (stub)", found);
  });

  // Next.js 16.4.6 sends a Location set by redirect() in a cached (ISR) render twice on the cache miss
  // that renders it (once from the render, once from the cache entry it then serves), and once on every
  // hit. The project route must stay ISR and src/proxy.ts is not ours to change, so this is expected to
  // fail until Next.js sends it once (ADR 0090-csp-and-limits, "One Location"). Both copies name the same
  // address, which browsers follow.
  test("a renamed project answers 307 with one Location, on the cache miss and on a hit", async ({ request }) => {
    test.fail(true, "Next.js repeats the Location of an ISR redirect on the cache miss (see above).");
    const who = await stubAccount();
    for (const round of ["miss", "hit"]) {
      const response = await request.get(`/${who.username}/tide-old`, { maxRedirects: 0 });
      expect(response.status(), round).toBe(307);
      const locations = response.headersArray().filter((header) => header.name.toLowerCase() === "location");
      for (const header of locations) expect(header.value, round).toBe(`/${who.username}/tidewatch`);
      expect(locations, round).toHaveLength(1);
    }
  });

  test("a renamed project's hit sends one Location (the cache miss is the case above)", async ({ request }) => {
    const who = await stubAccount();
    await request.get(`/${who.username}/tide-old`, { maxRedirects: 0 });
    const hit = await request.get(`/${who.username}/tide-old`, { maxRedirects: 0 });
    expect(hit.status()).toBe(307);
    expect(hit.headers()["x-nextjs-cache"]).toBe("HIT");
    expect(hit.headersArray().filter((header) => header.name.toLowerCase() === "location")).toEqual([expect.objectContaining({ value: `/${who.username}/tidewatch` })]);
  });
});
