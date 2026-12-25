import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

/**
 * The team console against a database shaped like the hosted one today (before
 * 20261124100100_admin_money.sql), in a real-mode build without the local stack (Stage 2, WP2.6):
 *
 * - S1-R-01: an editor's browser never calls admin_customers() (the old database would send it every
 *   customer's name and e-mail address); Overview and Analytics say figures are not available.
 * - PRE-3: the prepared-pages list is asked for with the member's own session, not without a token.
 * - PRE-2: a real customer's source reads "Echtes Konto", not "Beispieldaten".
 * - OTH-1: the "Free → Pro" hint says what the tile counts.
 * - S1-R-04: Arabic Latin names and numbers sit in <bdi>.
 * - H2.1 and H3.3 (ADR 0128): admin_me() without `mfa` shows no card of the second step, and without admin_system_state()
 *   an owner's System card says that the database is older, while a viewer has no card.
 * - H2.4: without 20261230100000_console_reads.sql every screen counts from admin_customers() as before; the console asks
 *   one of the new functions once per page load, and never shows that as a failure.
 * - H3.4: without 20261231110000_prepared_pages.sql the prepared pages stay in this browser, with every screen as it was.
 * - B8 (ADR 0110 §15), in a stub build with NEXT_PUBLIC_BOOKINGS=1 (and what its build guard asks for): a database without
 *   the team's functions shows no "Buchungen", and is asked nothing about them.
 *
 * The Supabase stand-in (e2e/stub/supabase-stub.mjs) answers the session; the team functions the
 * browser calls are answered here with what the hosted database returns. Opt-in, with the stub build of
 * stub-app.spec.ts (E2E_STUB=1). `ADMIN_SHOTS=<dir>` also saves phone and laptop screenshots.
 */

const stubEnabled = process.env.E2E_STUB === "1";
const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
const SHOTS = process.env.ADMIN_SHOTS ?? "";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

type Role = "owner" | "admin" | "editor" | "viewer";
type Locale = "de" | "ar";

/** `role_permissions` on the hosted database (20261119100200_team.sql): nobody has orders.view, editors have customers.view. */
const HOSTED: Record<Role, string[]> = {
  owner: ["activity.view", "analytics.view", "billing.manage", "billing.view", "creators.verify", "customers.delete", "customers.manage", "customers.view", "invites.manage", "pages.create", "pages.delete", "pages.edit", "pages.publish", "security.manage", "security.view", "team.manage"],
  admin: ["activity.view", "analytics.view", "billing.manage", "billing.view", "creators.verify", "customers.manage", "customers.view", "invites.manage", "pages.create", "pages.delete", "pages.edit", "pages.publish", "security.manage", "security.view"],
  editor: ["activity.view", "analytics.view", "customers.view", "pages.create", "pages.edit"],
  viewer: ["activity.view", "analytics.view", "billing.view", "customers.view", "security.view"],
};

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const tokenFor = (id: string) => `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: id, role: "authenticated", exp: 4_070_908_800 })}.stub`;

interface Member {
  id: string;
  email: string;
  username: string;
  token: string;
}

async function seed(data: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${STUB}/__stub/seed`, { method: "POST", body: JSON.stringify(data) });
  if (!response.ok) throw new Error(`stub seed failed: ${String(response.status)}`);
}

/** A team member's own account (signed in, onboarded), known to the stand-in. */
async function member(locale: Locale, role?: Role): Promise<Member> {
  const id = randomUUID();
  const username = `team-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
  const email = `${username}@example.com`;
  await seed({
    users: { [id]: { id, email } },
    // What has_permission() answers for them, when our own server asks (GET /api/admin/system).
    ...(role ? { roles: { [id]: role } } : {}),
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
  });
  return { id, email, username, token: tokenFor(id) };
}

async function signIn(context: BrowserContext, baseURL: string | undefined, who: Member): Promise<void> {
  const session = {
    access_token: who.token,
    refresh_token: "stub-refresh",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: 4_070_908_800,
    user: { id: who.id, aud: "authenticated", role: "authenticated", email: who.email, app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" },
  };
  const host = new URL(STUB).hostname.split(".")[0] ?? "127";
  await context.addCookies([{ name: `sb-${host}-auth-token`, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: baseURL ?? "http://localhost:3100" }]);
}

/** A customer as the hosted admin_customers() returns it (no `source`: Stripe is read from the invoices). */
function customer(name: string, email: string, paid: boolean) {
  return {
    id: randomUUID(),
    name,
    email,
    username: name.toLowerCase().replace(/\s+/g, "-"),
    locale: "de",
    country: "DE",
    city: "Leipzig",
    createdAt: "2026-11-02T09:00:00Z",
    lastSeenAt: "2026-11-23T09:00:00Z",
    status: "active",
    verified: false,
    subscription: paid
      ? { plan: "pro", status: "active", startedAt: "2026-11-03T09:00:00Z", renewsAt: "2026-12-03T09:00:00Z", invoices: [{ id: "in_hosted_1", at: "2026-11-03T09:00:00Z", amount: 800, status: "paid" }] }
      : { plan: "free", status: null, invoices: [] },
    usage: { kind: "musician", template: "nocturne", blocks: 4, onboarded: true, views30: 0, clicks30: 0 },
    logins: [],
    notes: [],
  };
}

/** What the hosted project says of a function it does not have. */
const MISSING_PAGE = { code: "PGRST202", message: "Could not find the function public.admin_activity_page(max_rows) in the schema cache", details: null, hint: null };

/**
 * The team functions the browser calls, answered as the hosted database does for `role`. Every call is
 * recorded; admin_customers() answers the trap rows, so a leak would show on screen too.
 */
async function hostedDatabase(page: Page, who: Member, role: Role, rows: unknown[], name: string | null = "Mara Team"): Promise<string[]> {
  const calls: string[] = [];
  const answers: Record<string, unknown> = {
    admin_me: { role, email: who.email, permissions: HOSTED[role] },
    admin_team: [{ id: who.id, email: who.email, name, role, addedAt: "2026-11-01T00:00:00Z" }],
    admin_activity: [],
    admin_customers: rows,
    admin_blocked_ips: [],
  };
  await page.route(`${STUB}/rest/v1/rpc/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.continue();
    const name = new URL(request.url()).pathname.split("/").pop() ?? "";
    calls.push(name);
    // A function of a later migration (20261228100000_activity_pages.sql): the log falls back to admin_activity().
    if (name === "admin_activity_page") return route.fulfill({ status: 404, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(MISSING_PAGE) });
    if (!(name in answers)) return route.continue();
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(answers[name]) });
  });
  return calls;
}

async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
}

/** Arabic texts carry <bdi> tags; on screen they read without them. */
const shown = (text: string) => text.replace(/<\/?bdi>/g, "");

test.describe("team console on the hosted database", () => {
  test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  test("an editor's browser never loads customers there; Overview and Analytics say why", async ({ page, context, baseURL }) => {
    const who = await member("de");
    await signIn(context, baseURL, who);
    const trap = customer("Trap Person", `trap-${randomUUID().slice(0, 6)}@example.com`, true);
    const calls = await hostedDatabase(page, who, "editor", [trap]);
    const prepared = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/admin/prepared");

    await page.goto("/de/admin");
    await expect(page.getByRole("heading", { level: 2, name: de.admin.customers.figuresWithheldTitle })).toBeVisible();
    await expect(page.getByText(de.admin.customers.figuresWithheldBody)).toBeVisible();
    // No 0 that reads like a count: no customer tiles at all.
    await expect(page.getByText(de.admin.overview.kpi.customers, { exact: true })).toHaveCount(0);
    // The prepared pages are asked for with the member's own session (PRE-3).
    expect((await prepared).headers().authorization).toBe(`Bearer ${who.token}`);
    await expectAccessible(page);

    await page.goto("/de/admin/analytics");
    await expect(page.getByRole("heading", { level: 2, name: de.admin.customers.figuresWithheldTitle })).toBeVisible();
    await expect(page.locator("main")).not.toContainText(trap.email);
    await expect(page.locator("main")).not.toContainText(trap.name);
    expect(calls).toContain("admin_me");
    expect(calls).not.toContain("admin_customers");
  });

  test("an owner sees real customers with their true source, and what Free → Pro counts", async ({ page, context, baseURL, isMobile }) => {
    const who = await member("de");
    await signIn(context, baseURL, who);
    const paying = customer("Lina Brandt", `lina-${randomUUID().slice(0, 6)}@example.com`, true);
    const calls = await hostedDatabase(page, who, "owner", [paying, customer("Ole Sander", `ole-${randomUUID().slice(0, 6)}@example.com`, false)]);

    await page.goto("/de/admin");
    await expect(page.getByText(de.admin.overview.kpi.conversionHint)).toBeVisible();
    expect(calls).toContain("admin_customers");

    await page.goto(`/de/admin/customers/${paying.id}`);
    await expect(page.getByRole("heading", { level: 1, name: paying.name })).toBeVisible();
    await expect(page.locator("[data-customer-source='live']")).toHaveText(de.admin.customer.liveSource);
    await expect(page.getByText(de.admin.customer.sample)).toHaveCount(0);

    // Viewing as an editor on this database shows what an editor sees: no figures.
    await page.goto("/de/admin");
    // "View as" is in the account menu since Stage 3 (WP3.4, A-11).
    await page.getByRole("button", { name: new RegExp(`^${de.admin.shell.account}`) }).locator("visible=true").first().click();
    await page.getByRole("menuitemradio", { name: de.admin.roles.editor.name }).click();
    await expect(page.getByRole("heading", { level: 2, name: de.admin.customers.figuresWithheldTitle })).toBeVisible();
    if (!isMobile) await expectAccessible(page);
  });

  test("without the console's own reads every screen still works from the list of customers, and nothing reads as a failure", async ({ page, context, baseURL }) => {
    const who = await member("de");
    await signIn(context, baseURL, who);
    const paying = customer("Lina Brandt", `lina-${randomUUID().slice(0, 6)}@example.com`, true);
    const login = { id: "1", at: "2026-11-23T09:00:00Z", result: "failed", ip: "203.0.113.7", country: "DE", device: { type: "desktop", os: "macOS", browser: "Safari" }, deviceId: "dev_a" };
    const calls = await hostedDatabase(page, who, "owner", [{ ...paying, logins: [login] }, customer("Ole Sander", `ole-${randomUUID().slice(0, 6)}@example.com`, false)]);
    // A row without something a card counts on throws while it is drawn; React may draw it again, and only the console says so.
    const thrown: string[] = [];
    page.on("pageerror", (error) => thrown.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error" && message.text().includes("TypeError")) thrown.push(message.text());
    });
    // A failure that stands there for a moment only is one too. The System card asks our server, not these functions.
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector("[data-load-failed]:not([data-system] *)")) document.documentElement.dataset.sawFailure = "true";
      }).observe(document, { childList: true, subtree: true });
    });
    const asked = () => calls.filter((name) => ["admin_customers_page", "admin_customer", "admin_customer_lookup", "admin_overview", "admin_analytics", "admin_sign_ins_page"].includes(name));
    const main = page.locator("#main");
    const numbers = main.locator("[data-kpis]");
    for (const [address, shows, question] of [
      ["/de/admin", numbers, "admin_overview"],
      ["/de/admin/customers", main.getByRole("link", { name: "Ole Sander" }), "admin_customers_page"],
      [`/de/admin/customers/${paying.id}`, main.getByRole("heading", { level: 1, name: "Lina Brandt" }), "admin_customer"],
      ["/de/admin/subscriptions", numbers, "admin_overview"],
      ["/de/admin/analytics", numbers.first(), "admin_analytics"],
      ["/de/admin/security", main.locator("[data-login]"), "admin_sign_ins_page"],
    ] as const) {
      calls.length = 0;
      await page.goto(address);
      await expect(shows, address).toBeVisible();
      expect(calls.filter((name) => name === "admin_customers"), address).toHaveLength(1);
      expect(asked(), address).toContain(question);
      await expect(page.locator("html"), address).not.toHaveAttribute("data-saw-failure");
      expect(thrown, address).toEqual([]);
    }
    // Known once, it is asked no more while this page is open.
    calls.length = 0;
    await page.getByRole("navigation", { name: de.admin.nav.label }).getByRole("link", { name: de.admin.nav.customers }).locator("visible=true").click();
    await expect(main.getByRole("link", { name: "Ole Sander" })).toBeVisible();
    expect(asked()).toEqual([]);
  });

  test("an answer without a name, or a sign-in without its device: the console calls the person by the page or the address, and no screen throws", async ({ page, context, baseURL }) => {
    const who = await member("de");
    await signIn(context, baseURL, who);
    const { name: _name, ...nameless } = customer("Lina Brandt", `lina-${randomUUID().slice(0, 6)}@example.com`, true);
    // What record_sign_in() keeps of a request that said nothing about its device.
    const keptSignIn = { id: "s1", at: new Date(Date.now() - 60_000).toISOString(), result: "success", ip: "203.0.113.7", deviceId: "d1", device: {}, country: "DE" };
    await hostedDatabase(page, who, "owner", [{ ...nameless, logins: [keptSignIn] }], null);
    // What a screen throws stays silent where the frame around it catches it: only the browser's console says so.
    const thrown: string[] = [];
    page.on("pageerror", (error) => thrown.push(error.message));
    page.on("console", (message) => {
      if (/TypeError|Cannot read/.test(message.text())) thrown.push(message.text());
    });
    const main = page.locator("#main");
    for (const [address, shows] of [
      ["/de/admin", main.getByRole("region", { name: de.admin.overview.newest }).getByRole("link", { name: "lina-brandt" })],
      ["/de/admin/customers", main.getByRole("link", { name: "lina-brandt" })],
      [`/de/admin/customers/${nameless.id}`, main.getByRole("heading", { level: 1, name: "lina-brandt" })],
      [`/de/admin/customers/${nameless.id}?tab=security`, main.getByRole("listitem").filter({ hasText: de.admin.security.devices.unknown }).first()],
      ["/de/admin/security", main.locator("[data-login]")],
      ["/de/admin/subscriptions", main.getByRole("link", { name: "lina-brandt" })],
      ["/de/admin/team", main.getByText(who.email).first()],
    ] as const) {
      await page.goto(address);
      await expect(shows, address).toBeVisible();
      expect(thrown, address).toEqual([]);
    }
  });

  test("a database without the second step and the System card's function: no set-up card, the owner reads that the database is older, a viewer has no card", async ({ page, context, baseURL }) => {
    // The function is missing on the hosted database until the owner applies the migration; our server asks the stand-in.
    await seed({ missing: ["admin_system_state"] });
    const words = de.admin.overview.system;
    const owner = await member("de", "owner");
    await signIn(context, baseURL, owner);
    await hostedDatabase(page, owner, "owner", []);
    await page.goto("/de/admin");
    const card = page.locator("[data-system]");
    await expect(card.locator("[data-problem='databaseOld']")).toContainText(shown(words.problems.databaseOld.what));
    // What only the database knows is unknown, never green; the rest of the Overview stands.
    for (const check of ["bookings-job", "booking-mails", "cron"]) await expect(card.locator(`[data-system-check='${check}']`)).toHaveAttribute("data-level", "unknown");
    await expect(page.locator("main [data-kpis]")).toBeVisible();
    await expect(page.getByText(de.admin.mfa.setup.title)).toHaveCount(0);
    await expect(page.locator("input[autocomplete='one-time-code']")).toHaveCount(0);
    await expectAccessible(page);

    const viewer = await member("de", "viewer");
    await context.clearCookies();
    await signIn(context, baseURL, viewer);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await hostedDatabase(page, viewer, "viewer", []);
    const asked: string[] = [];
    page.on("request", (request) => asked.push(new URL(request.url()).pathname));
    await page.goto("/de/admin");
    await expect(page.locator("main [data-kpis]")).toBeVisible();
    await expect(page.locator("[data-system]")).toHaveCount(0);
    expect(asked).not.toContain("/api/admin/system");
    // Asked by hand, the route refuses them too, and says nothing about the server.
    const byHand = await page.request.get("/api/admin/system", { headers: { authorization: `Bearer ${viewer.token}` } });
    expect(byHand.status()).toBe(403);
    expect(await byHand.json()).toEqual({ ok: false, error: "forbidden" });
  });

  test("bookings on, and a database without the team's side of them: no nav item, no tab, no switch, and nothing asked", async ({ page, context, baseURL, isMobile }) => {
    test.skip(process.env.NEXT_PUBLIC_BOOKINGS !== "1", "Needs the stub build with NEXT_PUBLIC_BOOKINGS=1.");
    const words = de.admin;
    const who = await member("de");
    await signIn(context, baseURL, who);
    const paying = customer("Lina Brandt", `lina-${randomUUID().slice(0, 6)}@example.com`, true);
    const calls = await hostedDatabase(page, who, "owner", [paying]);

    await page.goto("/de/admin");
    await expect(page.locator("main [data-kpis]")).toBeVisible();
    if (isMobile) await page.getByRole("button", { name: new RegExp(`^${words.nav.more}`) }).last().click();
    await expect(page.locator("nav, [role=menu]").getByText(words.nav.reports, { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(page.locator("nav, [role=menu]").getByText(words.nav.bookings, { exact: true })).toHaveCount(0);

    await page.goto(`/de/admin/customers/${paying.id}`);
    const tabs = page.getByRole("tablist", { name: words.customer.tabs.label });
    await expect(tabs.getByRole("tab", { name: words.customer.tabs.notes, exact: true })).toBeVisible();
    await expect(tabs.getByRole("tab", { name: words.customer.tabs.bookings, exact: true })).toHaveCount(0);
    await page.locator("#main").getByRole("button", { name: words.customer.actions.more, exact: true }).click();
    await page.getByRole("menuitem", { name: words.customer.actions.suspend, exact: true }).click();
    await expect(page.getByRole("alertdialog").getByRole("textbox")).toBeVisible();
    await expect(page.locator("[data-future-field]")).toHaveCount(0);

    // An address typed by hand: one quiet panel and the way back, on both pages.
    for (const address of ["/de/admin/bookings", "/de/admin/bookings/LY-4K7QX2"]) {
      await page.goto(address);
      await expect(page.getByRole("heading", { level: 1, name: words.bookings.missing.title, exact: true })).toBeVisible();
      await expect(page.locator("#main")).toContainText(words.bookings.missing.body);
      await expect(page.locator("#main").getByRole("link", { name: words.customers.toOverview, exact: true })).toBeVisible();
      await expectAccessible(page);
    }
    expect(calls).toContain("admin_me");
    expect(calls.filter((name) => name.startsWith("admin_booking"))).toEqual([]);
  });

  test("the newest customers keep their names on one line beside a plan and a failed payment", async ({ page, context, baseURL }) => {
    const who = await member("de");
    await signIn(context, baseURL, who);
    const paying = customer("Real Konto-Prüfung", `real-${randomUUID().slice(0, 6)}@example.com`, true);
    await hostedDatabase(page, who, "owner", [{ ...paying, subscription: { ...paying.subscription, status: "past_due" } }]);
    for (const width of [320, 390, 440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/de/admin");
      const row = page.getByRole("region", { name: de.admin.overview.newest }).getByRole("link", { name: paying.name });
      await expect(row).toContainText(de.admin.customers.subscription.past_due);
      const lines = await row.locator("bdi").first().evaluate((name) => {
        const range = document.createRange();
        range.selectNodeContents(name);
        const words = range.getBoundingClientRect();
        let cut = false;
        for (let box: Element | null = name; box && box.tagName !== "A"; box = box.parentElement)
          if (getComputedStyle(box).overflowX !== "visible" && box.getBoundingClientRect().right < words.right - 1) cut = true;
        return { lines: range.getClientRects().length, cut };
      });
      expect(lines, `${String(width)} px`).toEqual({ lines: 1, cut: false });
    }
  });

  test("without the migration the prepared pages are today's: they stay in this browser, and the database is asked for them once", async ({ page, context, baseURL }) => {
    const words = { list: de.admin.creators, page: de.admin.creator };
    const who = await member("de", "owner");
    await signIn(context, baseURL, who);
    const calls = await hostedDatabase(page, who, "owner", []);
    // The pages of the code, as our server lists them; one is enough here.
    const profile = { username: "ada-blum", displayName: "Ada Blum", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" };
    const published = { slug: "ada", username: "ada-blum", name: { de: "Ada Blum" }, theme: { template: "nocturne" }, pages: { de: { profile, blocks: [] } }, invites: 1, verified: false, examples: false };
    await page.route("**/api/admin/prepared", (route) => route.fulfill({ json: { pages: [published] } }));
    const main = page.locator("#main");
    await page.goto("/de/admin/creators");
    await expect(main.getByRole("region", { name: words.list.publishedTitle, exact: true }).getByRole("link", { name: /Ada Blum/ })).toBeVisible();
    for (const gone of [words.list.teamTitle, words.list.teamError, words.list.toTeam]) await expect(main.getByText(gone, { exact: true })).toHaveCount(0);

    // The sheet: the link is the address, without an ending, and the creator's e-mail stays an e-mail here.
    const username = `nova-${randomUUID().slice(0, 6)}`;
    await main.getByRole("button", { name: words.list.new, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: words.list.create.title });
    await sheet.getByLabel(words.list.create.name, { exact: true }).fill("Nova Stern");
    await sheet.getByLabel(words.list.create.username, { exact: true }).fill(username);
    await expect(sheet.getByLabel(words.list.create.slug, { exact: true })).toHaveValue(username);
    await expect(sheet).toContainText(words.list.create.slugHint);
    await sheet.getByLabel(words.list.create.email, { exact: true }).fill("nova@example.com");
    await sheet.getByRole("button", { name: words.list.create.submit, exact: true }).click();
    await page.waitForURL(`**/admin/creators/${username}`);

    // Three steps to publish it, and no press that could not work.
    await page.getByRole("tab", { name: words.page.tabs.settings, exact: true }).click();
    const publish = main.getByRole("region", { name: words.page.publish.title, exact: true });
    for (const step of [words.page.publish.step1, words.page.publish.step2, words.page.publish.step3, words.page.publish.phase1]) await expect(publish.getByText(step, { exact: true })).toBeVisible();
    await expect(publish.getByRole("button", { name: words.page.publish.now, exact: true })).toHaveCount(0);
    await expect(main.getByText("nova@example.com", { exact: true })).toBeVisible();
    await expect(page.locator("[data-editor-status]")).not.toContainText(words.page.save.saved);

    // On the list it is a draft of this device. The Overview says so too, without asking again.
    await page.getByRole("link", { name: words.page.back, exact: true }).click();
    const drafts = main.getByRole("region", { name: words.list.draftsTitle, exact: true });
    await expect(drafts.getByRole("link", { name: /Nova Stern/ })).toBeVisible();
    await expect(drafts.getByRole("button")).toHaveCount(0);
    await page.getByRole("navigation", { name: de.admin.nav.label }).getByRole("link", { name: de.admin.nav.overview }).locator("visible=true").click();
    await expect(main.getByText(de.admin.overview.draftsHere, { exact: true })).toBeVisible();
    expect(calls.filter((name) => name.startsWith("admin_prepared"))).toEqual(["admin_prepared_pages"]);
    await expect(page.locator("[data-load-failed]:not([data-system] *)")).toHaveCount(0);
  });

  test("Arabic: Latin names and numbers in the console are isolated", async ({ page, context, baseURL }) => {
    const who = await member("ar");
    await signIn(context, baseURL, who);
    const paying = customer("Lina Brandt", `lina-${randomUUID().slice(0, 6)}@example.com`, true);
    await hostedDatabase(page, who, "owner", [paying]);

    await page.goto(`/ar/admin/customers/${paying.id}`);
    await expect(page.locator("[data-customer-source='live']")).toHaveText(ar.admin.customer.liveSource);
    await page.getByRole("tab", { name: ar.admin.customer.tabs.billing }).click();
    // "Stripe (مدفوع)": the name inside <bdi>.
    await expect(page.locator("[data-plan-source='stripe'] bdi")).toHaveText("Stripe");
    await expectAccessible(page);

    await page.goto("/ar/admin/subscriptions");
    await expect(page.locator("main bdi", { hasText: "Pro" }).first()).toBeVisible();
    await expect(page.getByText(shown(ar.admin.subscriptions.teamNote))).toBeVisible();
    await expectAccessible(page);
  });
});

/** Phone (390 × 844, 1×) and laptop (1440 × 900) pictures for the review, de and ar. Opt-in. */
test.describe("team console on the hosted database: screenshots", () => {
  test.skip(!stubEnabled || !SHOTS, "Needs E2E_STUB=1 and ADMIN_SHOTS=<dir>.");

  async function capture(browser: Browser, baseURL: string | undefined, locale: Locale, role: Role, size: "phone" | "laptop", address: (paying: { id: string }) => string, name: string) {
    const viewport = size === "phone" ? { width: 390, height: 844 } : { width: 1440, height: 900 };
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...(baseURL ? { baseURL } : {}) });
    const page = await context.newPage();
    const who = await member(locale);
    await signIn(context, baseURL, who);
    const paying = customer("Lina Brandt", `lina-${randomUUID().slice(0, 6)}@example.com`, true);
    await hostedDatabase(page, who, role, [paying, customer("Ole Sander", `ole-${randomUUID().slice(0, 6)}@example.com`, false)]);
    await page.goto(address(paying));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // The console keeps a connection open, so no "network idle": wait for its text and the fonts.
    await expect(page.locator("main h2").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${locale}-${size}.png`), fullPage: true });
    await context.close();
  }

  test("withheld figures, a real customer and the subscriptions", async ({ browser, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "One run makes every size.");
    test.setTimeout(180_000);
    for (const locale of ["de", "ar"] as const) {
      for (const size of ["phone", "laptop"] as const) {
        await capture(browser, baseURL, locale, "editor", size, () => `/${locale}/admin`, "editor-overview");
        await capture(browser, baseURL, locale, "owner", size, (paying) => `/${locale}/admin/customers/${paying.id}`, "owner-customer");
        await capture(browser, baseURL, locale, "owner", size, () => `/${locale}/admin/subscriptions`, "owner-subscriptions");
      }
    }
  });
});
