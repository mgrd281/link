import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

/**
 * The team console when the database does not answer (programme D6): that is said as such, with a button that tries
 * again, and is never read as "no access", "no customers" or "not found".
 *
 * - `admin_me` fails, or never answers: the gate in front of every section, and later the figures behind it.
 * - `admin_customers` fails: the customers and one customer; `admin_page_stats` fails: their views.
 * - `admin_referral_queue` and `admin_moderation_counts` fail: the referrals, the year's figures of the reports.
 * - `admin_activity_page`, `admin_referral_queue`, `admin_reports` and `admin_contract_requests` never answer: their screens
 *   say so after half a minute.
 * - the account's own row, or its page, cannot be read: nobody is signed out for that and no page is written.
 *
 * Each with a status 500 and with a request that gets no answer, from the start and after the list was shown once; then
 * the answer comes back and "Neu laden" shows it. The stand-in answers the session (e2e/stub/supabase-stub.mjs), this
 * file the team's functions. Opt-in, with the stub build of stub-app.spec.ts (E2E_STUB=1); the same states are drawn
 * without a browser in src/features/admin/lists.test.tsx and customer-detail-screen.test.tsx.
 */

const stubEnabled = process.env.E2E_STUB === "1";
const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const FILES = { de, ar } as const;
type Locale = keyof typeof FILES;
const LOCALES = ["de", "ar"] as const;

/** How a function answers: as it should, with status 500, or not at all. */
type Way = "ok" | "500" | "none";
const WAYS = ["500", "none"] as const;

const OWNER = ["activity.view", "analytics.view", "billing.manage", "billing.view", "creators.verify", "customers.export", "customers.manage", "customers.view", "orders.view", "pages.edit", "reports.manage", "security.manage", "security.view", "team.manage"];
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** An owner of the team, signed in, known to the stand-in. */
async function signIn(context: BrowserContext, baseURL: string | undefined, locale: Locale): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const username = `team-${id.slice(0, 8)}`;
  const email = `${username}@example.com`;
  const response = await fetch(`${STUB}/__stub/seed`, {
    method: "POST",
    body: JSON.stringify({
      users: { [id]: { id, email } },
      roles: { [id]: "owner" },
      profiles: { [id]: { id, username, locale, status: "active", created_at: "2026-11-01T00:00:00Z" } },
      sites: {
        [id]: {
          profile_id: id,
          kind: null,
          onboarded: true,
          prepared: null,
          page: { profile: { username, displayName: "Mara Team", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale }, blocks: [] },
          theme: { template: "nocturne" },
          legal: { name: "", address: "", email, phone: "" },
          updated_at: "2026-11-20T10:00:00Z",
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`stub seed failed: ${String(response.status)}`);
  const session = {
    access_token: `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: id, role: "authenticated", exp: 4_070_908_800 })}.stub`,
    refresh_token: "stub-refresh",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: 4_070_908_800,
    user: { id, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" },
  };
  await context.addCookies([{ name: `sb-${new URL(STUB).hostname.split(".")[0] ?? "127"}-auth-token`, value: `base64-${b64(session)}`, url: baseURL ?? "http://localhost:3100" }]);
  return { id, email };
}

const customer = (name: string) => ({
  id: randomUUID(),
  name,
  email: `${name.toLowerCase()}@example.com`,
  username: name.toLowerCase(),
  locale: "de",
  country: "DE",
  city: "Leipzig",
  createdAt: "2026-11-02T09:00:00Z",
  lastSeenAt: "2026-11-23T09:00:00Z",
  status: "active",
  verified: false,
  subscription: { plan: "free", status: null, invoices: [] },
  usage: { kind: "musician", template: "nocturne", blocks: 4, onboarded: true, views30: 0, clicks30: 0 },
  logins: [],
  notes: [],
});

interface Console {
  lina: ReturnType<typeof customer>;
  /** From now on this function answers so; a question held back is answered so too. */
  set(name: string, way: Way): void;
  /** Its next question waits for `set`. */
  hold(name: string): void;
}

/** Two customers, and the team's functions, each of which can be broken while the page is open. */
async function openTeam(page: Page, context: BrowserContext, baseURL: string | undefined, locale: Locale): Promise<Console> {
  const who = await signIn(context, baseURL, locale);
  const lina = customer("Lina");
  const answers: Record<string, unknown> = {
    admin_me: { role: "owner", email: who.email, permissions: OWNER },
    admin_team: [{ id: who.id, email: who.email, name: "Mara Team", role: "owner", addedAt: "2026-11-01T00:00:00Z" }],
    admin_activity_page: { rows: [], next: null },
    admin_customers: [lina, customer("Ole")],
    admin_blocked_ips: [],
    admin_page_stats: null,
    admin_referral_queue: { verifications: [], held: [], rewards: [] },
    admin_reports: [],
    admin_orders: [],
    admin_contract_requests: [],
    admin_moderation_counts: { year: 2025, received: 7, byCategory: {}, byAction: { dismiss: 3 }, byGround: {}, fromReports: 3, lifted: 0, medianHours: null, openNow: 0 },
    admin_add_note: null,
  };
  const ways = new Map<string, Way>();
  /** The questions held back: the wait itself, and what ends it. */
  const held = new Map<string, { answer: Promise<unknown>; release: () => void }>();
  await page.route(`${STUB}/rest/v1/rpc/**`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.continue();
    const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    await held.get(name)?.answer;
    const way = ways.get(name) ?? "ok";
    if (way === "none") return route.abort();
    const headers = { "access-control-allow-origin": "*" };
    if (way === "500") return route.fulfill({ status: 500, contentType: "application/json", headers, body: JSON.stringify({ code: "XX000", message: "internal error" }) });
    if (!(name in answers)) return route.continue();
    return route.fulfill({ status: 200, contentType: "application/json", headers, body: JSON.stringify(answers[name]) });
  });
  return {
    lina,
    set: (name, way) => {
      ways.set(name, way);
      held.get(name)?.release();
      held.delete(name);
    },
    hold: (name) => {
      let release: () => void = () => undefined;
      const answer = new Promise((resolve) => {
        release = () => resolve(null);
      });
      held.set(name, { answer, release });
    },
  };
}

async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
}
const shot = async (page: Page, name: string, project: string) => {
  if (process.env.ADMIN_SHOTS) await page.screenshot({ path: `${process.env.ADMIN_SHOTS}/failures-${name}-${project}.png`, fullPage: true });
};

const failure = (page: Page): Locator => page.locator("#main [data-load-failed]");
/** The rows of the list, not the numbers of one. */
const people = (page: Page, locale: Locale): Locator => page.getByRole("list", { name: FILES[locale].admin.customers.title });

test.describe("the console when the database does not answer", () => {
  test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  for (const way of WAYS)
    for (const locale of LOCALES) {
      const t = FILES[locale];
      const again = t.app.crash.retry;

      test(`admin_me, ${way}, ${locale}: the gate says so, and lets in once there is an answer`, async ({ page, context, baseURL }, info) => {
        const team = await openTeam(page, context, baseURL, locale);
        team.set("admin_me", way);
        await page.goto(`/${locale}/admin`);
        await expect(page.getByRole("heading", { level: 1, name: t.app.crash.title })).toBeVisible();
        await expect(page.getByText(t.admin.gate.noAccessTitle)).toHaveCount(0);
        await expectAccessible(page);
        await shot(page, `gate-${way}-${locale}`, info.project.name);
        team.set("admin_me", "ok");
        await page.getByRole("button", { name: again }).click();
        await expect(page.getByRole("heading", { level: 1, name: t.app.crash.title })).toHaveCount(0);
        await expect(page.locator("#main")).toBeVisible();
      });

      test(`admin_customers, ${way}, ${locale}: the list and one customer say so, and are there after "Neu laden"`, async ({ page, context, baseURL }, info) => {
        const team = await openTeam(page, context, baseURL, locale);
        team.set("admin_customers", way);
        await page.goto(`/${locale}/admin/customers?plan=free`);
        await expect(failure(page)).toContainText(t.app.crash.title);
        // Never "no customers", and no number of them; the search stays, the export has nothing to give.
        await expect(page.getByText(t.admin.customers.empty)).toHaveCount(0);
        await expect(page.getByRole("status").filter({ hasText: /\d|[٠-٩]/ })).toHaveCount(0);
        await expect(page.getByLabel(t.admin.customers.search)).toBeVisible();
        await expect(page.getByRole("button", { name: /CSV/ })).toBeDisabled();
        await expectAccessible(page);
        await shot(page, `list-${way}-${locale}`, info.project.name);

        await page.goto(`/${locale}/admin/customers/${team.lina.id}`);
        await expect(page.getByRole("heading", { level: 1, name: t.admin.customer.loadFailedTitle })).toBeVisible();
        await expect(failure(page)).toContainText(t.app.crash.title);
        await expect(page.getByText(t.admin.customer.notFound)).toHaveCount(0);
        await expectAccessible(page);
        await shot(page, `customer-${way}-${locale}`, info.project.name);
        // A second failure is a second notice, not silence.
        await failure(page).getByRole("button", { name: again }).click();
        await expect(failure(page)).toBeVisible();
        team.set("admin_customers", "ok");
        await failure(page).getByRole("button", { name: again }).click();
        await expect(page.getByRole("heading", { level: 1, name: "Lina" })).toBeVisible();
        await expect(failure(page)).toHaveCount(0);

        // The list without a filter, read by now: nothing more to load.
        await page.getByRole("link", { name: t.admin.customer.back }).click();
        await expect(people(page, locale).getByRole("listitem")).toHaveCount(2);
      });
    }

  for (const locale of LOCALES)
    test(`admin_me that never answers, ${locale}: the splash gives way after half a minute, and "Neu laden" lets in`, async ({ page, context, baseURL }, info) => {
      const t = FILES[locale];
      const sorry = page.getByRole("heading", { level: 1, name: t.app.crash.title });
      const team = await openTeam(page, context, baseURL, locale);
      team.hold("admin_me");
      await page.clock.install();
      const asked = page.waitForRequest((request) => request.url().endsWith("/rpc/admin_me") && request.method() === "POST");
      await page.goto(`/${locale}/admin`);
      await asked;
      await page.clock.fastForward(25_000);
      await expect(page.getByRole("status")).toBeVisible();
      await expect(sorry).toHaveCount(0);
      await page.clock.fastForward(6_000);
      await expect(sorry).toBeFocused();
      await expectAccessible(page);
      await shot(page, `gate-silent-${locale}`, info.project.name);

      // A second silence ends as well, and the button is there again.
      const again = page.getByRole("button", { name: t.app.crash.retry });
      const once = page.waitForRequest((request) => request.url().endsWith("/rpc/admin_me") && request.method() === "POST");
      await again.click();
      await once;
      await page.clock.fastForward(31_000);
      await expect(sorry).toBeVisible();
      await expect(again).toBeEnabled();
      team.set("admin_me", "ok");
      await again.click();
      await expect(page.locator("#main")).toBeVisible();
      await expect(sorry).toHaveCount(0);
    });

  for (const broken of ["admin_me", "admin_customers"] as const)
    for (const way of WAYS)
      test(`${broken}, ${way}, after the list was shown: the figures from before stay, under a note`, async ({ page, context, baseURL }, info) => {
        const team = await openTeam(page, context, baseURL, "de");
        const t = de.admin;
        await page.goto("/de/admin/customers?plan=free");
        await expect(people(page, "de").getByRole("listitem")).toHaveCount(2);
        await expect(failure(page)).toHaveCount(0);
        await people(page, "de").getByRole("link", { name: "Lina" }).click();
        await page.getByRole("tab", { name: t.customer.tabs.notes }).click();
        await expect(page.getByText(t.customer.noHistory)).toBeVisible();

        // A note is saved; what is read after it fails.
        team.set(broken, way);
        await page.getByLabel(t.customer.addNote).fill("Will ihre Domain mitnehmen.");
        await page.getByRole("button", { name: t.customer.saveNote }).click();
        await expect(failure(page)).toContainText(t.customers.stale);
        await expect(page.getByRole("heading", { level: 1, name: "Lina" })).toBeVisible();
        await shot(page, `customer-stale-${broken}-${way}`, info.project.name);

        await page.getByRole("link", { name: t.customer.back }).click();
        await expect(page).toHaveURL(/\/admin\/customers\?plan=free$/);
        await expect(failure(page)).toContainText(t.customers.stale);
        await expect(people(page, "de").getByRole("listitem")).toHaveCount(2);
        await expect(page.getByRole("status").filter({ hasText: "2 Kunden" })).toBeVisible();
        await expect(page.getByRole("button", { name: /CSV/ })).toBeDisabled();
        await expectAccessible(page);
        await shot(page, `list-stale-${broken}-${way}`, info.project.name);

        team.set(broken, "ok");
        await failure(page).getByRole("button", { name: de.app.crash.retry }).click();
        await expect(failure(page)).toHaveCount(0);
        await expect(people(page, "de").getByRole("listitem")).toHaveCount(2);
        await expect(page.getByRole("button", { name: /CSV/ })).toBeEnabled();
      });

  for (const table of ["profiles", "sites"] as const)
    for (const way of WAYS)
      test(`${table}, ${way}: nobody is signed out for it, and "Neu laden" leads to the place asked for`, async ({ page, context, baseURL }, info) => {
        await openTeam(page, context, baseURL, "de");
        let away = true;
        const written: string[] = [];
        await page.route(`${STUB}/rest/v1/${table}?**`, (route) => {
          if (!["GET", "HEAD", "OPTIONS"].includes(route.request().method())) written.push(route.request().method());
          if (!away || route.request().method() === "OPTIONS") return route.continue();
          return way === "none" ? route.abort() : route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ code: "XX000", message: "internal error" }) });
        });
        for (const [path, heading] of [["/de/admin/reports?tab=decided", de.admin.reports.title], ["/de/app", null]] as const) {
          away = true;
          await page.goto(path);
          // The browser asks four times, within seven seconds, before it gives up.
          await expect(page.getByRole("heading", { level: 1, name: de.app.crash.title })).toBeVisible({ timeout: 20_000 });
          await expect(page.getByRole("heading", { level: 1, name: de.app.crash.title })).toBeFocused();
          expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
          await expectAccessible(page);
          await shot(page, `account-${table}-${way}-${heading ? "team" : "app"}`, info.project.name);
          away = false;
          await page.getByRole("button", { name: de.app.crash.retry }).click();
          await expect(page.getByRole("heading", { level: 1, name: de.app.crash.title })).toHaveCount(0);
          expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
          if (heading) {
            await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
            await expect(page.getByRole("tab", { name: de.admin.reports.tabs.decided })).toHaveAttribute("aria-selected", "true");
          } else await expect(page.locator("#main, main").first()).toBeVisible();
        }
        // No page was written over the one that could not be seen.
        expect(written).toEqual([]);
      });

  test("signed out for real: the sign-in keeps the place, its filters too", async ({ page }) => {
    await page.goto("/de/admin/customers?plan=pro&page=2");
    await page.waitForURL("**/de/login?**");
    expect(new URL(page.url()).searchParams.get("next")).toBe("/admin/customers?plan=pro&page=2");
  });

  for (const [path, name] of [["/activity", "admin_activity_page"], ["/referrals", "admin_referral_queue"], ["/reports", "admin_reports"], ["/orders?tab=contracts", "admin_contract_requests"]] as const)
    test(`${name} that never answers: ${path} says so after half a minute, and "Neu laden" reads it`, async ({ page, context, baseURL }, info) => {
      const team = await openTeam(page, context, baseURL, "de");
      team.hold(name);
      await page.clock.install();
      const asked = page.waitForRequest((request) => request.url().endsWith(`/rpc/${name}`) && request.method() === "POST");
      await page.goto(`/de/admin${path}`);
      await asked;
      await page.clock.fastForward(25_000);
      await expect(page.locator("#main").getByRole("heading", { level: 1 })).toBeVisible();
      await expect(failure(page)).toHaveCount(0);
      await page.clock.fastForward(6_000);
      await expect(failure(page)).toHaveCount(1);
      await expectAccessible(page);
      await shot(page, `silent-${name}`, info.project.name);
      team.set(name, "ok");
      await failure(page).getByRole("button", { name: de.app.crash.retry }).click();
      await expect(failure(page)).toHaveCount(0);
      await expect(page.locator("#main [role=status], #main [aria-busy=true]").filter({ hasText: de.admin.customer.loading })).toHaveCount(0);
    });

  test("a queue that failed: the overview says so, and its own button reads it again", async ({ page, context, baseURL }) => {
    const team = await openTeam(page, context, baseURL, "de");
    team.set("admin_reports", "500");
    team.set("admin_referral_queue", "500");
    await page.goto("/de/admin");
    const attention = page.getByRole("region", { name: de.admin.overview.attention });
    await expect(attention.getByText(de.admin.overview.queueFailed)).toHaveCount(2);
    team.set("admin_reports", "ok");
    team.set("admin_referral_queue", "ok");
    await attention.getByRole("button", { name: de.app.crash.retry }).click();
    await expect(attention.getByText(de.admin.overview.nothingWaiting)).toBeVisible();
    await expect(attention.getByRole("button")).toHaveCount(0);
  });

  test("the rewards that could not be read are said, and the history is read again after a change", async ({ page, context, baseURL }) => {
    const team = await openTeam(page, context, baseURL, "de");
    team.set("admin_referral_queue", "500");
    await page.goto("/de/admin/customers");
    await expect(failure(page)).toContainText(de.admin.customers.rewardsFailed);
    await expect(people(page, "de").getByRole("listitem")).toHaveCount(2);
    team.set("admin_referral_queue", "ok");
    await failure(page).getByRole("button", { name: de.app.crash.retry }).click();
    await expect(failure(page)).toHaveCount(0);

    let asked = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/rpc/admin_activity_page")) asked += 1;
    });
    await people(page, "de").getByRole("link", { name: "Lina" }).click();
    await page.getByRole("tab", { name: de.admin.customer.tabs.notes }).click();
    await expect.poll(() => asked).toBe(1);
    await page.getByLabel(de.admin.customer.addNote).fill("Will ihre Domain mitnehmen.");
    await page.getByRole("button", { name: de.admin.customer.saveNote }).click();
    await expect.poll(() => asked).toBe(2);
  });

  test("views that could not be read are said once, and never as 0", async ({ page, context, baseURL }) => {
    const team = await openTeam(page, context, baseURL, "de");
    team.set("admin_page_stats", "500");
    await page.goto("/de/admin/customers");
    await expect(people(page, "de").getByRole("listitem")).toHaveCount(2);
    await expect(page.getByText(de.admin.customers.viewsFailed)).toHaveCount(1);
    await expect(failure(page)).toHaveCount(0);
    await page.goto("/de/admin/analytics");
    await expect(page.locator("[data-kpis]").getByText(de.admin.customers.viewsFailed)).toHaveCount(4);
    await expect(page.locator("[data-kpis] dd").filter({ hasText: /^0/ })).toHaveCount(0);
  });

  test("referrals and the reports' year: no number without an answer, and every press is seen", async ({ page, context, baseURL }, info) => {
    const team = await openTeam(page, context, baseURL, "de");
    const t = de.admin;
    team.set("admin_referral_queue", "500");
    await page.goto("/de/admin/referrals");
    await expect(failure(page)).toBeVisible();
    await expect(page.getByRole("tab", { name: t.referrals.tabs.verifications, exact: true })).toBeVisible();
    await expect(page.getByRole("tab").filter({ hasText: /\d/ })).toHaveCount(0);
    await expect(page.getByText(t.referrals.verifications.empty)).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "referrals", info.project.name);
    // Held back, the question shows that it is on its way; the same failure is then said again.
    const again = failure(page).getByRole("button", { name: de.app.crash.retry });
    team.hold("admin_referral_queue");
    await again.click();
    await expect(failure(page)).toHaveCount(0);
    await expect(page.locator("#main").getByRole("status").filter({ hasText: t.customer.loading })).toBeVisible();
    team.set("admin_referral_queue", "500");
    await expect(failure(page)).toBeVisible();
    team.set("admin_referral_queue", "ok");
    await again.click();
    await expect(page.getByRole("tab", { name: `${t.referrals.tabs.verifications} 0` })).toBeVisible();
    await expect(page.getByText(t.referrals.verifications.empty)).toBeVisible();

    team.set("admin_moderation_counts", "none");
    await page.goto("/de/admin/reports");
    const year = page.getByRole("region", { name: t.reports.year.title.replace("{year}", String(new Date().getFullYear())) });
    await expect(year.locator("[data-load-failed]")).toBeVisible();
    await expect(page.getByText(t.reports.empty.open)).toBeVisible();
    await expectAccessible(page);
    await shot(page, "reports-year", info.project.name);
    team.set("admin_moderation_counts", "ok");
    await year.getByRole("button", { name: de.app.crash.retry }).click();
    await expect(page.getByRole("region", { name: t.reports.year.title.replace("{year}", "2025") }).getByText("7", { exact: true })).toBeVisible();
    await expect(failure(page)).toHaveCount(0);
  });
});
