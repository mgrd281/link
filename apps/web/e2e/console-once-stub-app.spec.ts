import { randomUUID } from "node:crypto";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/**
 * The team area asks once who somebody is (H1, item I): a first opening sends one `admin_me()` and one `admin_team()`,
 * where the gate used to ask for both a second time beside the first read. The same on a database without the console's
 * own reads (20261230100000_console_reads.sql), whose list of every customer is read once as well.
 *
 * The stand-in answers the session (e2e/stub/supabase-stub.mjs), this file the team's functions. Opt-in, with the stub
 * build of stub-app.spec.ts (E2E_STUB=1). What the store does while a read is on its way, for another account and after
 * a failure: src/features/admin/live.test.ts.
 */
const stubEnabled = process.env.E2E_STUB === "1";
const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
const PERMISSIONS = ["activity.view", "analytics.view", "billing.view", "customers.view", "orders.view", "pages.edit", "reports.manage", "security.view", "team.manage"];
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The numbers of a small Linkyo, as `admin_overview()` answers them for `days` and twelve months. */
function overview(days: number) {
  const day = (back: number) => new Date(Date.now() - back * 24 * 3_600_000).toISOString().slice(0, 10);
  return {
    now: new Date().toISOString(),
    customers: 12,
    active7: 9,
    suspended: 0,
    views: { measured: false, views: 0 },
    moments: Array.from({ length: 12 }, () => ({ customers: 12, paying: 3 })),
    signups: { now: 2, before: 1, slices: Array.from({ length: 12 }, () => 1) },
    churn: [{ ended: 0, base: 3 }, { ended: 0, base: 3 }],
    days: Array.from({ length: days }, (_, index) => ({ date: day(days - 1 - index), value: 1 })),
    months: Array.from({ length: 12 }, (_, index) => ({ date: day(30 * (11 - index)), paying: 3, cents: 2_400 })),
    centsBefore: 0,
    states: { pro: 3, active: 3, trialing: 0, past_due: 0, canceled: 0, trialsEnding: 0 },
    risky: 0,
    countries: [{ key: "DE", value: 12 }],
    devices: [{ key: "macOS", value: 12 }],
    newest: [],
  };
}

/** An owner of the team, signed in, known to the stand-in. */
async function signIn(context: BrowserContext, baseURL: string | undefined): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const username = `team-${id.slice(0, 8)}`;
  const email = `${username}@example.com`;
  const page = { profile: { username, displayName: "Mara Team", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [] };
  const response = await fetch(`${STUB}/__stub/seed`, {
    method: "POST",
    body: JSON.stringify({
      users: { [id]: { id, email } },
      roles: { [id]: "owner" },
      profiles: { [id]: { id, username, locale: "de", status: "active", created_at: "2026-11-01T00:00:00Z" } },
      sites: { [id]: { profile_id: id, kind: null, onboarded: true, prepared: null, page, theme: { template: "nocturne" }, legal: { name: "", address: "", email, phone: "" }, updated_at: "2026-11-20T10:00:00Z" } },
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

/**
 * Every database function the page asks, in order; the team's own are answered here, the rest by the stand-in. `broken`
 * fails the first time it is asked.
 */
async function watchReads(page: Page, who: { id: string; email: string }, broken?: string): Promise<string[]> {
  const asked: string[] = [];
  const answers: Record<string, unknown> = {
    admin_me: { role: "owner", email: who.email, permissions: PERMISSIONS },
    admin_team: [{ id: who.id, email: who.email, name: "Mara Team", role: "owner", addedAt: "2026-11-01T00:00:00Z" }],
    admin_customers: [],
    admin_blocked_ips: [],
    admin_reports: [],
    admin_activity_page: { rows: [], next: null },
    admin_referral_queue: { verifications: [], held: [], rewards: [] },
  };
  await page.route(`${STUB}/rest/v1/rpc/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.continue();
    const name = new URL(request.url()).pathname.split("/").pop() ?? "";
    asked.push(name);
    if (name === "admin_overview") answers.admin_overview = overview((request.postDataJSON() as { range_days?: number } | null)?.range_days ?? 30);
    if (!Object.hasOwn(answers, name)) return route.continue();
    // As slow as a database across the country: a second question would leave while the first is on its way.
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (name === broken && count(asked, name) === 1) return route.fulfill({ status: 503, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"message":"unavailable"}' });
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(answers[name]) });
  });
  return asked;
}
const count = (asked: readonly string[], name: string) => asked.filter((one) => one === name).length;
/** Both were asked, and a second question had two seconds to follow. Not `networkidle`: the overview never gets there against the stand-in. */
async function settled(page: Page, asked: readonly string[]): Promise<void> {
  await expect.poll(() => Math.min(count(asked, "admin_me"), count(asked, "admin_team"))).toBeGreaterThan(0);
  await page.waitForTimeout(2_000);
}

test.describe("the team area asks once", () => {
  test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  for (const screen of ["", "/team", "/activity"])
    test(`a first opening of /admin${screen} asks once who this is and who is on the team`, async ({ page, context, baseURL }, info) => {
      const asked = await watchReads(page, await signIn(context, baseURL));
      await page.goto(`/de/admin${screen}`);
      await expect(page.locator("#main h1").first()).toBeVisible();
      await settled(page, asked);
      info.annotations.push({ type: "reads", description: asked.join(", ") });
      expect({ me: count(asked, "admin_me"), team: count(asked, "admin_team") }).toEqual({ me: 1, team: 1 });
    });

  test("the list of every customer, where the database has nothing better, is read once too", async ({ page, context, baseURL }, info) => {
    // The stand-in answers the console's own reads as a database without them.
    const asked = await watchReads(page, await signIn(context, baseURL));
    await page.goto("/de/admin/customers");
    await expect(page.locator("#main h1").first()).toBeVisible();
    await expect.poll(() => count(asked, "admin_customers")).toBe(1);
    await settled(page, asked);
    info.annotations.push({ type: "reads", description: asked.join(", ") });
    // The list asks once more who this is, for what their role may see (live-customers.ts): on such a database only.
    expect({ customers: count(asked, "admin_customers"), team: count(asked, "admin_team"), me: count(asked, "admin_me") }).toEqual({ customers: 1, team: 1, me: 2 });
  });

  for (const broken of ["admin_me", "admin_team"])
    test(`${broken} fails once: it is asked again, and nothing says so in between`, async ({ page, context, baseURL }) => {
      const asked = await watchReads(page, await signIn(context, baseURL), broken);
      // Every heading and every notice that was on the screen, however short.
      await page.addInitScript(() => {
        const seen = new Set<string>();
        Object.assign(window, { linkyoSeen: seen });
        const look = () => {
          for (const element of document.querySelectorAll("h1, [data-load-failed]")) seen.add(element.hasAttribute("data-load-failed") ? "failed" : element.textContent);
          requestAnimationFrame(look);
        };
        look();
      });
      await page.goto("/de/admin/team");
      await expect(page.locator("#main h1").first()).toBeVisible();
      await expect(page.getByText("Mara Team").locator("visible=true").first()).toBeVisible();
      await settled(page, asked);
      expect(count(asked, broken)).toBe(2);
      const seen = await page.evaluate(() => [...(window as unknown as { linkyoSeen: Set<string> }).linkyoSeen]);
      expect(seen).toEqual([await page.locator("#main h1").first().textContent()]);
    });
});
