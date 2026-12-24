import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { misfits } from "./admin-bookings";

/**
 * The team console asks the database for what it shows (H2.4): one page of the customers, the figures of a screen, the
 * numbers above the blocked addresses. On a database that has the functions of 20261230100000_console_reads.sql:
 *
 * - a page is turned without a gap: the old rows stay until the new ones are there, the pressed button says that it works;
 * - a read that fails is said; rows of another filter never stand under this one, and the way back is always there;
 * - a list that changes while somebody has it open loses nobody, and no page of it is skipped;
 * - `admin_customers()`, everybody at once, is never asked.
 *
 * The stand-in answers the session (e2e/stub/supabase-stub.mjs), this file the team's functions. Opt-in, with the stub
 * build of stub-app.spec.ts (E2E_STUB=1). The same against the real functions: admin-reads-real-app.spec.ts; without
 * them: admin-hosted-app.spec.ts.
 */
const stubEnabled = process.env.E2E_STUB === "1";
const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const FILES = { de, en, ar } as const;
type Locale = keyof typeof FILES;
const t = de.admin;

const OWNER = ["activity.view", "analytics.view", "billing.manage", "billing.view", "bookings.view", "creators.verify", "customers.export", "customers.manage", "customers.view", "orders.view", "pages.edit", "reports.manage", "security.manage", "security.view", "team.manage"];
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** An owner of the team, signed in, known to the stand-in. */
async function signIn(context: BrowserContext, baseURL: string | undefined, locale: Locale): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const username = `team-${id.slice(0, 8)}`;
  const email = `${username}@example.com`;
  const page = { profile: { username, displayName: "Mara Team", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale }, blocks: [] };
  const response = await fetch(`${STUB}/__stub/seed`, {
    method: "POST",
    body: JSON.stringify({
      users: { [id]: { id, email } },
      roles: { [id]: "owner" },
      profiles: { [id]: { id, username, locale, status: "active", created_at: "2026-11-01T00:00:00Z" } },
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

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
/** 260 customers, the newest first; every fourth has Pro. */
const PEOPLE = Array.from({ length: 260 }, (_, index) => {
  const n = String(index + 1).padStart(3, "0");
  return {
    id: `00000000-0000-4000-8000-000000000${n}`,
    name: `Kundin ${n}`,
    email: `k${n}@example.com`,
    username: `k${n}`,
    locale: "de",
    country: index % 5 ? "DE" : "AT",
    createdAt: ago(24 * index + 1),
    lastSeenAt: ago(1),
    status: "active",
    verified: false,
    subscription: index % 4 ? { plan: "free", status: null, invoiceCount: 0, invoices: [] } : { plan: "pro", status: "active", source: "stripe", startedAt: ago(24 * index), invoiceCount: 2, invoices: [] },
    usage: { kind: "other", template: "nocturne", blocks: 3, onboarded: true, views30: 0, clicks30: 0 },
    logins: [],
    notes: [],
  };
});
const signIns = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    login: { id: `login-${String(index)}`, at: ago(1 + index), result: "failed", ip: "203.0.113.7", country: "DE", city: null, device: { type: "desktop", os: "macOS", browser: "Safari" }, deviceId: "dev_a" },
    customer: { id: PEOPLE[0]?.id, name: PEOPLE[0]?.name },
    flags: [],
  }));

type Args = Record<string, unknown>;
const cut = <T>(all: T[], args: Args) => {
  const size = Number(args.size);
  const page = Math.min(Number(args.page), Math.max(0, Math.ceil(all.length / size) - 1));
  return { total: all.length, page, rows: all.slice(page * size, (page + 1) * size) };
};
const listed = (people: typeof PEOPLE, args: Args) =>
  people.filter(
    (person) =>
      person.name.toLowerCase().includes(String(args.search_text).toLowerCase()) &&
      ((args.plans as string[]).length === 0 || (args.plans as string[]).includes(person.subscription.plan)) &&
      ((args.statuses as string[]).length === 0 || (args.statuses as string[]).includes(person.subscription.status ?? "")) &&
      (args.place === "" || person.country === args.place),
  );
/** Growth of one customer a day, `days` long. */
const overview = ({ range_days, months }: Args) => ({
  now: ago(0),
  customers: 260,
  active7: 200,
  suspended: 0,
  views: { measured: false, views: 0 },
  moments: Array.from({ length: 12 }, (_, index) => ({ customers: 249 + index, paying: 65 })),
  signups: { now: Number(range_days), before: Number(range_days), slices: Array.from({ length: 12 }, () => 1) },
  churn: [{ ended: 0, base: 65 }, { ended: 0, base: 65 }],
  days: Array.from({ length: Number(range_days) }, (_, index) => ({ date: ago(24 * (Number(range_days) - 1 - index)).slice(0, 10), value: 1 })),
  months: Array.from({ length: Number(months) }, (_, index) => ({ date: ago(24 * 30 * (Number(months) - 1 - index)).slice(0, 10), paying: 65, cents: 52_000 })),
  centsBefore: 0,
  states: { pro: 65, active: 65, trialing: 0, past_due: 0, canceled: 0, trialsEnding: 0 },
  risky: 3,
  countries: [{ key: "DE", value: 208 }, { key: "AT", value: 52 }],
  devices: [{ key: "macOS", value: 200 }],
  newest: PEOPLE.slice(0, 5),
});

type Way = "ok" | "500" | "none";
/** The team's functions over these customers. A test may break one, hold one back, or read what was asked. */
async function database(page: Page, who: { id: string; email: string }) {
  const calls: { name: string; args: Args }[] = [];
  /** Who is there, and how many sign-ins: a test may change it while the page is open. */
  const table = { people: PEOPLE, signIns: 60 };
  const answers: Record<string, (args: Args) => unknown> = {
    admin_me: () => ({ role: "owner", email: who.email, permissions: OWNER }),
    admin_team: () => [{ id: who.id, email: who.email, name: "Mara Team", role: "owner", addedAt: "2026-11-01T00:00:00Z" }],
    admin_activity_page: () => ({ rows: [], next: null }),
    admin_blocked_ips: () => [{ ip: "198.51.100.7", at: ago(3), by: who.email, reason: "Zu viele Versuche" }],
    admin_referral_queue: () => ({ verifications: [], held: [], rewards: [] }),
    admin_reports: () => [],
    admin_orders: () => [],
    admin_contract_requests: () => [],
    admin_customers_exported: () => null,
    admin_customers_page: (args) => {
      const found = listed(table.people, args);
      if (typeof args.after === "string") return { now: ago(0), viewsMeasured: false, rows: found.filter(({ id }) => id > String(args.after)).slice(0, Number(args.size)) };
      return { now: ago(0), viewsMeasured: false, ...cut(found, args), countries: ["AT", "DE"] };
    },
    admin_customer: ({ target }) => ({ now: ago(0), viewsMeasured: false, customer: table.people.find(({ id }) => id === target) ?? null }),
    admin_customer_lookup: ({ target, page_name }) => {
      const found = table.people.find(({ id, username }) => id === target || username === page_name);
      return found ? { id: found.id, name: found.name, username: found.username, status: found.status } : null;
    },
    admin_bookings_account: () => ({ configured: false, enabled: false, hidden: false, stopped: false, timeZone: null, services: [], calendars: [], upcoming: 0, requests: 0, created30: 0 }),
    admin_overview: overview,
    admin_sign_ins_page: (args) => ({ now: ago(0), ...cut(args.pane === "risky" ? [] : signIns(table.signIns), args), counts: { all: table.signIns, failed: table.signIns, risky: 0 }, figures: { signIns: 12, failed: 60, burst: true, newDevices: 4 } }),
  };
  const ways = new Map<string, Way>();
  const held = new Map<string, { answer: Promise<unknown>; release: () => void }>();
  await page.route(`${STUB}/rest/v1/rpc/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.continue();
    const name = new URL(request.url()).pathname.split("/").pop() ?? "";
    const args = (request.postDataJSON() ?? {}) as Args;
    calls.push({ name, args });
    await held.get(name)?.answer;
    const way = ways.get(name) ?? "ok";
    if (way === "none") return route.abort();
    const headers = { "access-control-allow-origin": "*" };
    if (way === "500") return route.fulfill({ status: 500, contentType: "application/json", headers, body: JSON.stringify({ code: "57014", message: "canceling statement due to statement timeout" }) });
    if (!(name in answers)) return route.continue();
    return route.fulfill({ status: 200, contentType: "application/json", headers, body: JSON.stringify(answers[name]?.(args)) });
  });
  return {
    table,
    /** What a function was asked, in order. */
    of: (name: string) => calls.filter((call) => call.name === name).map((call) => call.args),
    /** From now on it answers so; a question held back is answered so too. */
    set: (name: string, way: Way) => {
      ways.set(name, way);
      held.get(name)?.release();
      held.delete(name);
    },
    /** Its next questions wait for `set`. */
    hold: (name: string) => {
      let release: () => void = () => undefined;
      const answer = new Promise((resolve) => {
        release = () => resolve(null);
      });
      held.set(name, { answer, release });
    },
  };
}
type Database = Awaited<ReturnType<typeof database>>;

async function open(page: Page, context: BrowserContext, baseURL: string | undefined, locale: Locale = "de"): Promise<Database> {
  return database(page, await signIn(context, baseURL, locale));
}
/** What the shell and the overview read in hooks of their own (admin/revision.ts): so many times each, and no more after that. */
async function expectAsked(page: Page, team: Database, times: number): Promise<void> {
  const asked = () => ["admin_activity_page", "admin_referral_queue", "admin_reports", "admin_contract_requests"].map((name) => `${name} ${String(team.of(name).length)}`);
  const wanted = ["admin_activity_page", "admin_referral_queue", "admin_reports", "admin_contract_requests"].map((name) => `${name} ${String(times)}`);
  await expect.poll(asked).toEqual(wanted);
  // Longer than a second question would wait for the first one's answer.
  await page.waitForTimeout(1_500);
  expect(asked()).toEqual(wanted);
}
async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
}
const shot = async (page: Page, name: string, project: string) => {
  if (process.env.ADMIN_SHOTS) await page.screenshot({ path: `${process.env.ADMIN_SHOTS}/reads-${name}-${project}.png`, fullPage: true });
};
/** What the screen itself could not read; the System card asks our server, which the stand-in has no answer for. */
const failure = (page: Page): Locator => page.locator("#main [data-load-failed]:not([data-system] *)");
const again = (page: Page): Locator => failure(page).getByRole("button", { name: de.app.crash.retry, exact: true });
const people = (page: Page): Locator => page.getByRole("list", { name: t.customers.title, exact: true });
const pager = (page: Page, name = t.customers.pagination): Locator => page.getByRole("navigation", { name });
const step = (page: Page, way: "next" | "previous", name?: string): Locator => pager(page, name).getByRole("button", { name: t.customers[way] });
const query = (page: Page) => new URL(page.url()).search;
/** The three lists the database gives a page at a time: where, which function answers, the words of the pager, and one row's words. */
const LISTS = [
  { path: "/customers?country=AT", ask: "admin_customers_page", pager: t.customers.pagination, pages: ["Seite 1 von 3", "Seite 2 von 3", "Seite 3 von 3"] },
  { path: "/subscriptions", ask: "admin_customers_page", pager: t.customers.pagination, pages: ["Seite 1 von 3", "Seite 2 von 3", "Seite 3 von 3"] },
  { path: "/security", ask: "admin_sign_ins_page", pager: t.security.pagination, pages: ["1–25 von 60", "26–50 von 60", "51–60 von 60"] },
] as const;
/** The words of the screen without the marks around numbers. */
const plain = async (part: Locator) => (await part.innerText()).replace(/[\u2066-\u2069]/g, "");

test.describe("the console asks for what it shows", () => {
  test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  for (const locale of ["de", "en", "ar"] as const)
    test(`opened on the blocked addresses, the numbers above them are there (${locale})`, async ({ page, context, baseURL }, info) => {
      const words = FILES[locale].admin.security;
      const team = await open(page, context, baseURL, locale);
      await page.goto(`/${locale}/admin/security?filter=blocked`);
      const main = page.locator("#main");
      const tiles = main.locator("[data-kpis] dd").filter({ hasText: /^[\d٠-٩]/ });
      await expect(tiles).toHaveCount(4);
      const number = (value: number) => new Intl.NumberFormat(locale).format(value);
      await expect(tiles).toContainText([number(12), number(60), number(4), number(1)]);
      await expect(main.getByText("198.51.100.7")).toBeVisible();
      await expect(main.getByRole("radio", { name: words.filters.blocked })).toBeChecked();
      await expect(failure(page)).toHaveCount(0);
      await expect(main.locator("[data-login]")).toHaveCount(0);
      expect(team.of("admin_sign_ins_page")).toEqual([{ pane: "all", page: 0, size: 25 }]);
      expect(team.of("admin_customers")).toEqual([]);
      await expectAccessible(page);
      await shot(page, `blocked-${locale}`, info.project.name);

      // From there to the log and back: nothing is read twice, and the numbers never go.
      await main.getByRole("radio", { name: words.filters.all }).click();
      await expect(main.locator("[data-login]")).toHaveCount(25);
      await main.getByRole("radio", { name: words.filters.blocked }).click();
      await expect(main.getByText("198.51.100.7")).toBeVisible();
      expect(team.of("admin_sign_ins_page")).toHaveLength(1);
    });

  test("a page is turned without a gap, and Back shows the one before at once", async ({ page, context, baseURL }, info) => {
    const team = await open(page, context, baseURL);
    await page.goto("/de/admin/customers");
    await expect(people(page).getByRole("listitem")).toHaveCount(25);
    await expect(pager(page)).toContainText("Seite 1 von 11");
    expect(team.of("admin_customers_page")).toEqual([{ search_text: "", plans: [], statuses: [], place: "", sort: "newest", page: 0, size: 25 }]);

    team.hold("admin_customers_page");
    const next = pager(page).getByRole("button", { name: t.customers.next });
    const previous = pager(page).getByRole("button", { name: t.customers.previous });
    await next.click();
    await expect.poll(() => query(page)).toBe("?page=2");
    await expect(next).toHaveAttribute("aria-busy", "true");
    await expect(previous).toBeDisabled();
    await expect(page.locator("#main [aria-busy=true]").filter({ has: people(page) })).toHaveCount(1);
    await expect(people(page).getByRole("link", { name: "Kundin 001" })).toBeVisible();
    await expectAccessible(page);
    await shot(page, "turning", info.project.name);
    team.set("admin_customers_page", "ok");
    await expect(people(page).getByRole("link", { name: "Kundin 026" })).toBeVisible();
    await expect(people(page).getByRole("link", { name: "Kundin 001" })).toHaveCount(0);
    await expect(pager(page)).toContainText("Seite 2 von 11");
    await expect(next).not.toHaveAttribute("aria-busy", "true");
    await expect(page.locator("#main [aria-busy=true]").filter({ has: people(page) })).toHaveCount(0);

    // Read before: there at once, asked no more.
    team.hold("admin_customers_page");
    await previous.click();
    await expect(people(page).getByRole("link", { name: "Kundin 001" })).toBeVisible();
    await expect(pager(page)).toContainText("Seite 1 von 11");
    team.set("admin_customers_page", "ok");
    expect(team.of("admin_customers_page")).toHaveLength(2);

    // One customer and back: the same page, nobody else asked for.
    await people(page).getByRole("link", { name: "Kundin 003" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Kundin 003" })).toBeVisible();
    expect(team.of("admin_customer")).toEqual([{ target: PEOPLE[2]?.id }]);
    await page.goBack();
    await expect(people(page).getByRole("link", { name: "Kundin 001" })).toBeVisible();
    expect(team.of("admin_customers")).toEqual([]);
  });

  test("a page past the end is the last one, and the address says so", async ({ page, context, baseURL }) => {
    await open(page, context, baseURL);
    await page.goto("/de/admin/customers?plan=pro&page=99");
    await expect(pager(page)).toContainText("Seite 3 von 3");
    await expect.poll(() => query(page)).toBe("?plan=pro&page=3");
    await expect(people(page).getByRole("listitem")).toHaveCount(15);
    await pager(page).getByRole("button", { name: t.customers.previous }).click();
    await expect(pager(page)).toContainText("Seite 2 von 3");
  });

  for (const way of ["500", "none"] as const)
    test(`a page that cannot be read leaves the one before under a note, a filter never (${way})`, async ({ page, context, baseURL }, info) => {
      const team = await open(page, context, baseURL);
      await page.goto("/de/admin/customers");
      await expect(people(page).getByRole("listitem")).toHaveCount(25);
      team.set("admin_customers_page", way);
      await pager(page).getByRole("button", { name: t.customers.next }).click();
      await expect(failure(page)).toContainText(t.customers.pageFailed);
      await expect(people(page).getByRole("link", { name: "Kundin 001" })).toBeVisible();
      await expect(pager(page)).toContainText("Seite 1 von 11");
      await expect(page.getByRole("button", { name: /CSV/ })).toBeDisabled();
      await expectAccessible(page);
      await shot(page, `page-failed-${way}`, info.project.name);
      team.set("admin_customers_page", "ok");
      await again(page).click();
      await expect(people(page).getByRole("link", { name: "Kundin 026" })).toBeVisible();
      await expect(failure(page)).toHaveCount(0);

      // Another filter: nobody of the one before stands under it, and it is not "no customers" either.
      team.set("admin_customers_page", way);
      await page.goto("/de/admin/customers?plan=pro");
      await expect(failure(page)).toContainText(de.app.crash.title);
      await expect(people(page)).toHaveCount(0);
      await expect(page.getByText(t.customers.empty, { exact: true })).toHaveCount(0);
      team.set("admin_customers_page", "ok");
      await again(page).click();
      await expect(people(page).getByRole("listitem")).toHaveCount(25);
      // A timeout is no old database: everybody at once was never asked for.
      expect(team.of("admin_customers")).toEqual([]);
    });

  test("a search is asked once the typing rests, and its text is in no address", async ({ page, context, baseURL }) => {
    const team = await open(page, context, baseURL);
    const urls: string[] = [];
    page.on("request", (request) => urls.push(decodeURIComponent(request.url())));
    await page.goto("/de/admin/customers");
    await expect(people(page).getByRole("listitem")).toHaveCount(25);
    await page.getByRole("searchbox", { name: t.customers.search }).pressSequentially("kundin 12", { delay: 20 });
    await expect(people(page).getByRole("listitem")).toHaveCount(10);
    await expect(page.getByRole("status").first()).toContainText("10 Kunden");
    const asked = team.of("admin_customers_page").map((args) => args.search_text);
    expect(asked.at(-1)).toBe("kundin 12");
    // Not one question per key.
    expect(asked.length).toBeLessThanOrEqual(4);
    expect(query(page)).toBe("?q=1");
    expect(urls.filter((url) => /kundin 12/i.test(url))).toEqual([]);
  });

  test("the CSV file holds everybody the filters leave, read a hundred at a time, and is not made from half of them", async ({ page, context, baseURL }) => {
    const team = await open(page, context, baseURL);
    await page.goto("/de/admin/customers");
    await expect(people(page).getByRole("listitem")).toHaveCount(25);
    const button = page.getByRole("button", { name: /CSV/ });
    team.hold("admin_customers_page");
    const file = page.waitForEvent("download");
    await button.click();
    await expect(button).toHaveAttribute("aria-busy", "true");
    team.set("admin_customers_page", "ok");
    const text = await readFile(await (await file).path(), "utf8");
    const names = [...text.matchAll(/Kundin \d+/g)].map(([name]) => name);
    expect(names).toEqual(PEOPLE.map(({ name }) => name));
    const reads = team.of("admin_customers_page").slice(1);
    expect(reads.map(({ size, after }) => [size, after])).toEqual([
      [100, "00000000-0000-0000-0000-000000000000"],
      [100, PEOPLE[99]?.id],
      [100, PEOPLE[199]?.id],
    ]);
    expect(team.of("admin_customers_exported")).toEqual([{ row_count: 260 }]);

    let made = 0;
    page.on("download", () => (made += 1));
    team.set("admin_customers_page", "500");
    await button.click();
    // The message, and for a moment the same words for a screen reader.
    await expect(page.getByText(t.customers.exportUnread).first()).toBeVisible();
    await expect(button).toBeEnabled();
    expect(team.of("admin_customers_exported")).toHaveLength(1);
    expect(made).toBe(0);
  });

  test("the part of the console that reads the answers could not be fetched: the list says so, and is there after \"Neu laden\"", async ({ page, context, baseURL }) => {
    const team = await open(page, context, baseURL);
    let away = true;
    let stopped = 0;
    await page.route("**/_next/static/chunks/*.js", async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (away && body.includes("console: an answer that cannot be read")) {
        stopped += 1;
        return route.abort();
      }
      return route.fulfill({ response, body });
    });
    await page.goto("/de/admin/customers");
    await expect(failure(page)).toContainText(de.app.crash.title);
    expect(stopped).toBeGreaterThan(0);
    await expect(people(page)).toHaveCount(0);
    away = false;
    await again(page).click();
    await expect(people(page).getByRole("listitem")).toHaveCount(25);
    await expect(failure(page)).toHaveCount(0);
    expect(team.of("admin_customers")).toEqual([]);
  });

  test("a range that cannot be read is said, and the one before is one press away", async ({ page, context, baseURL }, info) => {
    const team = await open(page, context, baseURL);
    await page.goto("/de/admin");
    const numbers = page.locator("#main [data-kpis]");
    const fresh = (days: number) => numbers.getByText(t.overview.kpi.new.replace("{days}", String(days)), { exact: true });
    await expect(fresh(30)).toBeVisible();
    // While the next one is read the old numbers stay, under the old name.
    team.hold("admin_overview");
    await page.getByRole("radio", { name: t.overview.days.replace("{days}", "7"), exact: true }).click();
    await expect(numbers).toHaveAttribute("aria-busy", "true");
    await expect(fresh(30)).toBeVisible();
    team.set("admin_overview", "500");
    await expect(failure(page)).toContainText(de.app.crash.title);
    await expect(numbers).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "range-failed", info.project.name);
    await page.getByRole("radio", { name: t.overview.days.replace("{days}", "30"), exact: true }).click();
    await expect(fresh(30)).toBeVisible();
    await expect(failure(page)).toHaveCount(0);
    team.set("admin_overview", "ok");
    await page.getByRole("radio", { name: t.overview.days.replace("{days}", "7"), exact: true }).click();
    await expect(fresh(7)).toBeVisible();
    expect(team.of("admin_customers")).toEqual([]);
  });

  for (const list of LISTS)
    test(`the press after a page that could not be read asks for that page again, not for the one after it (${list.path})`, async ({ page, context, baseURL }) => {
      const team = await open(page, context, baseURL);
      await page.goto(`/de/admin${list.path}`);
      const turned = pager(page, list.pager);
      const next = step(page, "next", list.pager);
      await expect.poll(() => plain(turned)).toContain(list.pages[0]);
      team.set(list.ask, "500");
      await next.click();
      await expect(failure(page)).toContainText(t.customers.pageFailed);
      // Where the press leads, not above figures that are out of sight.
      await expect(failure(page)).toHaveCount(1);
      await expect(failure(page)).toBeInViewport();
      await expect.poll(() => plain(turned)).toContain(list.pages[0]);
      await expect(next).not.toHaveAttribute("aria-busy", "true");
      // Pressed once more with no better luck: still the same page.
      await next.click();
      await expect.poll(() => team.of(list.ask).map((args) => args.page)).toEqual([0, 1, 1]);
      await expect(next).not.toHaveAttribute("aria-busy", "true");
      expect(query(page)).toMatch(/[?&]page=2$/);
      team.hold(list.ask);
      await next.click();
      await expect(next).toHaveAttribute("aria-busy", "true");
      team.set(list.ask, "ok");
      await expect.poll(() => plain(turned)).toContain(list.pages[1]);
      await expect(failure(page)).toHaveCount(0);
      expect(query(page)).toMatch(/[?&]page=2$/);
      expect(team.of(list.ask).map((args) => args.page)).toEqual([0, 1, 1, 1]);

      // The third one fails: back is one page before the one drawn, and then on again to the third.
      team.set(list.ask, "500");
      await next.click();
      await expect(failure(page)).toContainText(t.customers.pageFailed);
      team.set(list.ask, "ok");
      await step(page, "previous", list.pager).click();
      await expect.poll(() => plain(turned)).toContain(list.pages[0]);
      await expect(failure(page)).toHaveCount(0);
      expect(query(page)).not.toContain("page=");
      await next.click();
      await expect.poll(() => plain(turned)).toContain(list.pages[1]);
      await next.click();
      await expect.poll(() => plain(turned)).toContain(list.pages[2]);
    });

  for (const list of LISTS)
    test(`a list that got shorter while it was open: the next press shows it as it is now (${list.path})`, async ({ page, context, baseURL }) => {
      const team = await open(page, context, baseURL);
      await page.goto(`/de/admin${list.path}`);
      const turned = pager(page, list.pager);
      await expect.poll(() => plain(turned)).toContain(list.pages[0]);
      // Everybody but twelve, and all sign-ins but twenty, are gone.
      team.table.people = PEOPLE.filter((_, index) => index % 20 === 0).slice(0, 12);
      team.table.signIns = 20;
      const address = query(page);
      team.hold(list.ask);
      await step(page, "next", list.pager).click();
      await expect.poll(() => query(page)).toContain("page=2");
      team.set(list.ask, "ok");
      // The answer is the first page, so the address goes back there: what stands then is what counts, not the moment before.
      await expect.poll(() => query(page)).toBe(address);
      if (list.path === "/security") {
        await expect.poll(() => plain(turned)).toContain("1–20 von 20");
        await expect(page.locator("#main [data-login]")).toHaveCount(20);
        await expect(step(page, "next", list.pager)).toBeDisabled();
      } else {
        await expect(turned).toHaveCount(0);
        await expect(page.locator("#main").getByRole("link", { name: /^Kundin \d+$/ })).toHaveCount(12);
      }
      await expect(failure(page)).toHaveCount(0);
      await expect.poll(() => team.of(list.ask).map((args) => args.page)).toEqual([0, 1, 0]);
    });

  test("somebody who moved to the page before, because one of it was deleted, is found there", async ({ page, context, baseURL }) => {
    const team = await open(page, context, baseURL);
    await page.goto("/de/admin/customers");
    await expect(pager(page)).toContainText("Seite 1 von 11");
    team.table.people = PEOPLE.filter(({ name }) => name !== "Kundin 010");
    await step(page, "next").click();
    await expect(people(page).getByRole("link", { name: "Kundin 027" })).toBeVisible();
    await expect(people(page).getByRole("link", { name: "Kundin 026" })).toHaveCount(0);
    await step(page, "previous").click();
    await expect(people(page).getByRole("link", { name: "Kundin 026" })).toBeVisible();
    await expect(people(page).getByRole("link", { name: "Kundin 010" })).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "259 Kunden" })).toBeVisible();
  });

  for (const [path, ask, first, broken, blocked] of [
    ["/subscriptions", "admin_customers_page", t.customers.all, t.customers.subscription.trialing, null],
    ["/security", "admin_sign_ins_page", t.security.filters.all, t.security.filters.risky, t.security.filters.blocked],
  ] as const)
    test(`a pane that cannot be read takes neither the other panes nor the focus away (${path})`, async ({ page, context, baseURL }, info) => {
      const team = await open(page, context, baseURL);
      await page.goto(`/de/admin${path}`);
      const main = page.locator("#main");
      const pane = (name: string) => main.getByRole("radio", { name: new RegExp(`^${name}`) });
      const rows = main.getByRole("link", { name: /^Kundin \d+$/ });
      await expect(rows).toHaveCount(25);
      const numbers = await plain(main.locator("[data-kpis]"));
      team.set(ask, "500");
      await pane(broken).focus();
      await page.keyboard.press("Enter");
      await expect(failure(page)).toContainText(de.app.crash.title);
      await expect(rows).toHaveCount(0);
      for (const nothing of [t.subscriptions.empty, t.security.empty]) await expect(main.getByText(nothing)).toHaveCount(0);
      await expect(pane(broken)).toBeFocused();
      expect(await plain(main.locator("[data-kpis]"))).toBe(numbers);
      await expectAccessible(page);
      await shot(page, `pane-failed${path.replace("/", "-")}`, info.project.name);
      if (blocked) {
        await pane(blocked).click();
        await expect(main.getByText("198.51.100.7")).toBeVisible();
        await expect(main.getByText(/vor 3 Std/)).toBeVisible();
        await expect(main.getByRole("form", { name: t.security.blockTitle })).toBeVisible();
      }
      // The one that was there before is one press away, and the broken one is there after "Neu laden".
      await pane(first).click();
      await expect(rows).toHaveCount(25);
      await expect(failure(page)).toHaveCount(0);
      await pane(broken).click();
      await expect(failure(page)).toContainText(de.app.crash.title);
      team.set(ask, "ok");
      await again(page).click();
      await expect(failure(page)).toHaveCount(0);
      await expect(main.getByText(path === "/security" ? t.security.empty : t.subscriptions.empty)).toBeVisible();
    });

  test("what was typed is on its way: not the answer to the text before, and not a turned page", async ({ page, context, baseURL }, info) => {
    const team = await open(page, context, baseURL);
    await page.goto("/de/admin/customers");
    await expect(pager(page)).toContainText("Seite 1 von 11");
    await step(page, "next").click();
    await expect(pager(page)).toContainText("Seite 2 von 11");
    const search = page.getByRole("searchbox", { name: t.customers.search });
    await search.fill("kundin");
    await expect(pager(page)).toContainText("Seite 1 von 11");
    team.hold("admin_customers_page");
    await search.fill("kundin 0");
    await expect(page.locator("#main [aria-busy=true]").filter({ has: people(page) })).toHaveCount(1);
    await expect(step(page, "next")).not.toHaveAttribute("aria-busy", "true");
    team.set("admin_customers_page", "ok");
    await expect(page.getByRole("status").filter({ hasText: "99 Kunden" })).toBeVisible();

    // Nobody is called so; the next text is another question, and nobody said yet that nobody is called that.
    await search.fill("zzz");
    const nobody = page.getByText(t.customers.empty, { exact: true });
    await expect(nobody).toBeVisible();
    team.hold("admin_customers_page");
    await search.fill("kundin 12");
    await expect(nobody).toHaveCount(0);
    await expect(page.locator("#main [role=status]").filter({ hasText: /Kunde/ })).toHaveCount(0);
    await expect(people(page)).toHaveAttribute("aria-busy", "true");
    await expectAccessible(page);
    await shot(page, "searching", info.project.name);
    team.set("admin_customers_page", "ok");
    await expect(page.getByRole("status").filter({ hasText: "10 Kunden" })).toBeVisible();
  });

  test("a filter that cannot be read leaves the countries to choose from, and the chosen one named", async ({ page, context, baseURL }) => {
    const team = await open(page, context, baseURL);
    await page.goto("/de/admin/customers?country=AT");
    await expect(people(page).getByRole("listitem")).toHaveCount(25);
    await page.locator("[data-customer-search]").getByRole("button").first().click();
    const sheet = page.getByRole("dialog", { name: de.ui.filter.title });
    const place = sheet.getByLabel(t.customers.country);
    await expect(place.locator("option")).toHaveText([t.customers.all, "Deutschland", "Österreich"]);
    team.set("admin_customers_page", "500");
    await sheet.getByRole("button", { name: "Pro", exact: true }).click();
    await expect(page.locator("[data-load-failed]")).toContainText(de.app.crash.title);
    await expect(place.locator("option")).toHaveText([t.customers.all, "Deutschland", "Österreich"]);
    await expect(place).toHaveValue("AT");

    // Opened on a filter that fails: nobody knows the countries, but the chosen one has its name.
    await page.goto("/de/admin/customers?country=AT&plan=pro");
    await expect(failure(page)).toContainText(de.app.crash.title);
    await page.locator("[data-customer-search]").getByRole("button").first().click();
    await expect(place).toHaveValue("AT");
    await expect(place.locator("option")).toHaveText([t.customers.all, "Österreich"]);
  });

  test("a page looked up in Buchungen is asked for once, and is there with its answer", async ({ page, context, baseURL }) => {
    test.skip(process.env.NEXT_PUBLIC_BOOKINGS !== "1", "Needs the stub build with NEXT_PUBLIC_BOOKINGS=1.");
    const team = await open(page, context, baseURL);
    await page.goto("/de/admin/bookings");
    const form = page.locator("[data-lookup]");
    await form.getByRole("radio", { name: t.bookings.lookup.ways.page, exact: true }).click();
    await form.getByRole("textbox").fill("k003");
    await form.getByRole("button", { name: t.bookings.lookup.submit, exact: true }).click();
    const title = page.getByRole("heading", { level: 2, name: /k003/ });
    await expect(title).toBeVisible();
    await expect(title).toBeFocused();
    await expect(page.locator("[data-account-bookings=ready]")).toBeVisible();
    expect(team.of("admin_customer_lookup")).toEqual([{ page_name: "k003" }]);
    expect(team.of("admin_customers")).toEqual([]);
  });

  test("the way from the dashboard into the console asks for the overview once", async ({ page, context, baseURL }) => {
    const team = await open(page, context, baseURL);
    await page.goto("/de/app/settings");
    // A document of its own (components/document-link.tsx): its gate asks who is on the team, then the screen reads once.
    await page.getByRole("link", { name: new RegExp(`^${de.app.teamArea}`) }).filter({ visible: true }).first().click();
    await expect(page.locator("#main [data-kpis]")).toBeVisible();
    await expect(page.locator("#main [data-kpis]")).not.toHaveAttribute("aria-busy", "true");
    expect(team.of("admin_overview")).toHaveLength(1);
    await expectAsked(page, team, 1);
  });

  test("back in the console with the browser's button, each of its reads is asked once more, not twice", async ({ page, context, baseURL }) => {
    const team = await open(page, context, baseURL);
    await page.goto("/de/admin");
    await expectAsked(page, team, 1);
    // The way out keeps the document, and with it who is on the team: the console then stands at once.
    await page.getByRole("button", { name: new RegExp(`^(${t.shell.account}|${t.shell.accountMenu})`) }).filter({ visible: true }).first().click();
    await page.getByRole("menuitem", { name: t.shell.toApp }).click();
    await page.waitForURL("**/de/app");
    await expect(page.locator("main").first()).toBeVisible();
    await expectAsked(page, team, 1);
    await page.goBack();
    await expect(page.locator("#main [data-kpis]")).toBeVisible();
    await expectAsked(page, team, 2);
  });

  for (const [path, name] of [["/referrals", "admin_referral_queue"], ["/customers", "admin_referral_queue"], ["/reports", "admin_reports"], ["/orders?tab=contracts", "admin_contract_requests"]] as const)
    test(`${path}: the number in the menu and the screen below it are one question (${name})`, async ({ page, context, baseURL }) => {
      const team = await open(page, context, baseURL);
      await page.goto(`/de/admin${path}`);
      await expect(page.locator("#main").getByRole("heading", { level: 1 })).toBeVisible();
      await expect.poll(() => team.of(name).length).toBeGreaterThan(0);
      await page.waitForLoadState("networkidle");
      expect(team.of(name)).toHaveLength(1);
    });

  test("the overview left before its answer, which then failed, is read anew by whoever comes back", async ({ page, context, baseURL }) => {
    const team = await open(page, context, baseURL);
    team.hold("admin_overview");
    await page.goto("/de/admin");
    const section = (name: string) => page.getByRole("navigation", { name: t.nav.label }).getByRole("link", { name: new RegExp(`^${name}`) }).filter({ visible: true }).first();
    await section(t.nav.customers).click();
    await expect(people(page).getByRole("listitem")).toHaveCount(25);
    const over = page.waitForResponse((response) => response.url().endsWith("/admin_overview"));
    team.set("admin_overview", "500");
    await over;
    team.set("admin_overview", "ok");
    await section(t.nav.overview).click();
    await expect(page.locator("#main [data-kpis]")).toBeVisible();
    await expect(failure(page)).toHaveCount(0);
    expect(team.of("admin_overview")).toHaveLength(2);
  });

  for (const locale of ["de", "ar"] as const)
    test(`a long name, a long address and a failed payment stay whole on the smallest phone (${locale})`, async ({ page, context, baseURL }, info) => {
      const team = await open(page, context, baseURL, locale);
      const long = "Donaudampfschifffahrtsgesellschaftskapitaenin";
      team.table.people = PEOPLE.slice(0, 8).map((person, index) => ({
        ...person,
        name: index % 2 ? person.name : `${long}${String(index)}`,
        email: `${long.toLowerCase()}-ohne-luecke-${String(index)}@example.com`,
        country: "AE",
        subscription: { ...person.subscription, plan: "pro", status: "past_due" },
      }));
      await page.setViewportSize({ width: 320, height: 800 });
      for (const path of ["/customers", "/subscriptions"]) {
        await page.goto(`/${locale}/admin${path}`);
        await expect(page.locator("#main").getByRole("link", { name: new RegExp(long) }).first()).toBeVisible();
        expect(await misfits(page), path).toEqual([]);
        await shot(page, `long${path.replace("/", "-")}-${locale}`, info.project.name);
      }
    });
});
