import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import type { Page } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };

import { literal, session } from "./db";
import { createTeamMember, expect, realEnabled, signInTeam, test } from "./real";

/**
 * No answer to the team console holds more than one page of customers (H2.4), against the real functions of
 * 20261230100000_console_reads.sql: sixty customers of the test's own, every screen of the console, every answer of the
 * database read for whose ids it holds. What the screens do while an answer is on its way or does not come is in
 * admin-reads-app.spec.ts; that the numbers are right is in supabase/tests/console_reads.test.sql.
 */
const COUNT = 60;
/** A page of the console; the CSV file is read in larger ones. */
const PAGE = 25;
const FILE_PAGE = 100;
const t = de.admin;

/** Sixty accounts "<prefix>-01" … "-60", the first the newest, each with a page and sign-ins, every third with Pro. */
async function customers(prefix: string): Promise<Map<string, string>> {
  const seeded = await session(`
begin;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at,
    email_confirmed_at, confirmation_token, recovery_token, email_change, email_change_token_new)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', name || '@example.com',
    jsonb_build_object('username', name, 'locale', 'de'), '{}', now(), now(), now(), '', '', '', ''
  from (select ${literal(prefix)} || '-' || lpad(n::text, 2, '0') as name from generate_series(1, ${String(COUNT)}) n) x;
create temporary table mine as select id, username::text as name, right(username::text, 2)::integer as n from public.profiles where username::text like ${literal(`${prefix}-%`)};
update public.profiles p set created_at = now() - n * interval '1 minute' from mine where p.id = mine.id;
insert into public.sites (profile_id, onboarded, theme, page)
  select id, true, '{"template": "nocturne"}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Kundin ' || name), 'blocks', '[]'::jsonb) from mine
  on conflict (profile_id) do update set onboarded = excluded.onboarded, theme = excluded.theme, page = excluded.page;
insert into public.subscriptions (profile_id, plan, status, started_at) select id, 'pro', 'active', now() - n * interval '1 day' from mine where n % 3 = 0
  on conflict (profile_id) do update set plan = excluded.plan, status = excluded.status, started_at = excluded.started_at;
insert into public.sign_ins (profile_id, at, result, ip, country, city, device, device_id)
  select id, now() - (n + 60 * k) * interval '1 minute', case when k = 2 then 'failed' else 'success' end, ('198.51.100.' || n)::inet, 'DE', 'Kiel',
    '{"type": "desktop", "os": "macOS", "browser": "Safari"}', 'dev_a' from mine cross join generate_series(1, 2) k;
commit;
select name, id from mine;`);
  if (seeded.code !== 0 || seeded.rows.length !== COUNT) throw new Error(`customers ${prefix}: ${seeded.messages}`);
  return new Map(seeded.rows.map((row) => row.split("|") as [string, string]));
}
const without = (prefix: string) => session(`delete from auth.users where email like ${literal(`${prefix}-%@example.com`)};`);

interface Heard {
  name: string;
  asked: string;
  /** How many of the test's customers this one answer names. */
  whose: number;
}

/** Every answer of the database's functions, read before the browser has it. */
async function listen(page: Page, ids: ReadonlySet<string>): Promise<Heard[]> {
  const heard: Heard[] = [];
  await page.route("**/rest/v1/rpc/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.continue();
    const name = new URL(request.url()).pathname.split("/").pop() ?? "";
    // Nobody waits for the answer of a page that was left.
    const response = await route.fetch().catch(() => null);
    if (!response) return route.abort().catch(() => undefined);
    const found = (await response.text()).match(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/g) ?? [];
    heard.push({ name, asked: request.postData() ?? "", whose: new Set(found.filter((id) => ids.has(id))).size });
    return route.fulfill({ response }).catch(() => undefined);
  });
  return heard;
}

test.describe("the console and the real functions @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

  const prefix = { of: "" };
  test.beforeEach(() => {
    prefix.of = `reads${randomUUID().slice(0, 8)}`;
  });
  test.afterEach(async () => {
    await without(prefix.of);
  });

  test("no answer holds more than one page of customers, on any screen, and none is everybody @real", async ({ page }) => {
    test.setTimeout(180_000);
    const mine = await customers(prefix.of);
    const owner = await createTeamMember("reads-owner", "owner");
    const heard = await listen(page, new Set(mine.values()));
    const main = page.locator("#main");
    const numbers = main.locator("[data-kpis]").first();
    const list = main.getByRole("list", { name: t.customers.title, exact: true });
    const pager = page.getByRole("navigation", { name: t.customers.pagination });
    const failed = main.locator("[data-load-failed]");
    const newest = `Kundin ${prefix.of}-01`;

    await signInTeam(page, owner, "/de/admin");
    await expect(numbers).toBeVisible();
    await expect(main.locator('a[href*="/admin/customers/"]').first()).toBeVisible();
    await page.getByRole("radio", { name: t.overview.days.replace("{days}", "90"), exact: true }).click();
    await expect(numbers.getByText(t.overview.kpi.new.replace("{days}", "90"), { exact: true })).toBeVisible();

    // The list: a page, the next one, a search, a filter with it, one customer and the way back.
    await page.goto("/de/admin/customers");
    await expect(list.getByRole("listitem")).toHaveCount(PAGE);
    await pager.getByRole("button", { name: t.customers.next }).click();
    await expect(pager).toContainText("Seite 2 von");
    const search = page.getByRole("searchbox", { name: t.customers.search });
    await search.fill(prefix.of.toUpperCase());
    await expect(page.getByRole("status").first()).toContainText(`${String(COUNT)} Kunden`);
    await expect(pager).toContainText("Seite 1 von 3");
    await pager.getByRole("button", { name: t.customers.next }).click();
    await expect(list.getByRole("link", { name: `Kundin ${prefix.of}-26` })).toBeVisible();
    await expect(list.getByRole("link", { name: newest })).toHaveCount(0);

    // The file: read in larger pages, written into the log, everybody once.
    const before = heard.length;
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /CSV/ }).click();
    const file = await readFile(await (await download).path(), "utf8");
    for (const name of mine.keys()) expect(file.split(`${name}@example.com`), name).toHaveLength(2);
    const reads = heard.slice(before);
    expect(reads.map(({ name }) => name)).toEqual(["admin_customers_page", "admin_customers_exported"]);
    for (const read of reads) expect(read.whose).toBeLessThanOrEqual(FILE_PAGE);
    expect(reads[0]?.whose).toBe(COUNT);

    await list.getByRole("link", { name: `Kundin ${prefix.of}-27` }).click();
    await expect(page.getByRole("heading", { level: 1, name: `Kundin ${prefix.of}-27` })).toBeVisible();
    for (const tab of ["security", "billing", "notes"] as const) await page.getByRole("tab", { name: t.customer.tabs[tab] }).click();
    await expect(main.getByText(t.customer.noHistory)).toBeVisible();
    await page.goBack();
    await expect(list.getByRole("link", { name: `Kundin ${prefix.of}-26` })).toBeVisible();

    // Everything else, each until it is there.
    for (const [address, there] of [
      ["/de/admin/subscriptions", main.locator('a[href*="/admin/customers/"]').first()],
      ["/de/admin/subscriptions?status=active", main.locator('a[href*="/admin/customers/"]').first()],
      ["/de/admin/analytics", numbers],
      ["/de/admin/security", main.locator("[data-login]").nth(PAGE - 1)],
      ["/de/admin/security?filter=failed&page=2", main.locator("[data-login]").nth(PAGE - 1)],
      ["/de/admin/security?filter=risky", numbers],
      ["/de/admin/security?filter=blocked", numbers],
      ["/de/admin/orders", main.getByRole("heading", { level: 1 })],
      ["/de/admin/reports", main.getByRole("heading", { level: 1 })],
      ["/de/admin/referrals", main.getByRole("tab").first()],
      ["/de/admin/creators", main.getByRole("heading", { level: 1 })],
      ["/de/admin/team", page.locator("#members-title")],
      ["/de/admin/activity", main.getByRole("heading", { level: 1 })],
      ["/de/admin/bookings", main.getByRole("heading", { level: 1 })],
    ] as const) {
      await page.goto(address);
      await expect(there, address).toBeVisible();
      await expect(main.locator("[aria-busy=true]"), address).toHaveCount(0);
      await expect(failed, address).toHaveCount(0);
    }

    const forFile = new Set(reads);
    for (const answer of heard) if (!forFile.has(answer)) expect(answer.whose, `${answer.name} ${answer.asked}`).toBeLessThanOrEqual(PAGE);
    const names = new Set(heard.map(({ name }) => name));
    expect([...names]).toEqual(expect.arrayContaining(["admin_overview", "admin_customers_page", "admin_customer", "admin_analytics", "admin_sign_ins_page"]));
    expect(names).not.toContain("admin_customers");
    // The answers were read: a page of the list named as many as it shows.
    expect(Math.max(...heard.filter((answer) => answer.name === "admin_customers_page" && !forFile.has(answer)).map(({ whose }) => whose))).toBe(PAGE);
  });

  test("an address of nobody is said to be nobody's, and only after the database said so @real", async ({ page }) => {
    const owner = await createTeamMember("reads-owner", "viewer");
    const heard = await listen(page, new Set());
    await signInTeam(page, owner, `/de/admin/customers/${randomUUID()}`);
    await expect(page.getByRole("heading", { level: 1, name: t.customer.notFound })).toBeVisible();
    expect(heard.filter(({ name }) => name === "admin_customer")).toHaveLength(1);
    // What is no id at all is nobody's without a question.
    await page.goto("/de/admin/customers/mila");
    await expect(page.getByRole("heading", { level: 1, name: t.customer.notFound })).toBeVisible();
    expect(heard.filter(({ name }) => name === "admin_customer")).toHaveLength(1);
  });

  test("an editor's Overview and Analytics have figures and nobody's name @real", async ({ page }) => {
    const mine = await customers(prefix.of);
    const editor = await createTeamMember("reads-editor", "editor");
    const heard = await listen(page, new Set(mine.values()));
    await signInTeam(page, editor, "/de/admin");
    const numbers = page.locator("#main [data-kpis]").first();
    await expect(numbers).toBeVisible();
    await expect(page.locator("#main")).not.toContainText(/€|Kundin/);
    await page.goto("/de/admin/analytics");
    await expect(numbers).toBeVisible();
    expect(heard.filter(({ whose }) => whose > 0)).toEqual([]);
    expect(heard.map(({ name }) => name)).not.toContain("admin_customers");
  });
});
