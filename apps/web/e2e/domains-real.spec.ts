import { mkdirSync } from "node:fs";
import { request as httpRequest } from "node:http";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { textKey } from "@linkyo/blocks/translations";
import type { Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "../src/lib/supabase/database.types";
import de from "../src/messages/de.json" with { type: "json" };

import { bookingsOn, seedBookingAccount } from "./bookings";
import { createRealAccount, expect, grantPro, realEnabled, seedPage, service, signIn, test, uniqueName, type RealAccount } from "./real";

/**
 * Custom domains with real accounts (ADR 0125): the local Supabase stack, the local mocks (E2E_MOCKS=1) and a server
 * started with the Vercel stand-in (e2e/mocks/vercel.handler.mjs on MOCK_VERCEL_PORT) as its Vercel API and DNS:
 *
 *   VERCEL_API_TOKEN=vercel-local-test VERCEL_PROJECT_ID=prj_local VERCEL_API_BASE=http://127.0.0.1:54395
 *   LINKYO_FAKE_DNS=http://127.0.0.1:54395/__dns
 *
 * (no LINKYO_DOMAIN_CNAME / LINKYO_DOMAIN_A: the stand-in calls a domain configured on Vercel's default targets).
 * Each test's domains hold its `tag`, so the desktop and mobile workers never share one.
 *
 * 1. A Pro account connects `www.<tag>.example.test` in Settings › Eigene Domain: the pane lists the TXT record with
 *    the account's token and the CNAME; "Jetzt prüfen" before the records exist says what is missing; the records put
 *    into the stand-in's DNS, the next check turns the domain active, Vercel's project holds it, and the database row
 *    is active. A request with that Host header is served the creator's page, with the domain as its canonical
 *    address; the page's Linkyo-style addresses on that host lead to `/`; the dashboard, the sign-in and another
 *    creator's page answer 404 there, and the API answers as on Linkyo's own host (it is outside the proxy).
 *    Removing it (confirmed) empties the row and Vercel's project.
 * 2. A domain whose owner has no Pro (a lapsed plan): its host forwards to the Linkyo address (307), and the pane says
 *    it forwards and lists no records (they are set). A host nobody connected answers 404.
 * 3. A Free account sees the note and the row to the plan, and the API refuses to connect (403 notPro).
 * 4. A page in German and English on its active domain (ADR 0124): `/en` in English with its canonical, hreflang and
 *    og:url on the domain, `/` in English for `Accept-Language: en` and in German for German, the footer's
 *    `/en/<name>` led to `/en` (308), a language the page does not offer led to `/`, the fan result still to the site.
 * 5. Appointments on an active domain (ADR 0110; needs a build and a server with NEXT_PUBLIC_BOOKINGS=1): `/termin` is
 *    the flow under its own enforced policy, in the language `?lang=` names, without a cookie; the page's own links and
 *    a language in front of the name lead there (308); managing a booking is on the site (307).
 */

const MOCK = `http://127.0.0.1:${process.env.MOCK_VERCEL_PORT ?? "54395"}`;
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.DOMAINS_SHOTS ?? "";
const m = de.app.domain;

async function account(prefix: string): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  return createRealAccount({ email, username, locale: "de", onboarded: true, page: seedPage(username, "de", { displayName: "Mira Okafor" }) });
}

/** A GET to the app with another Host header, as a visitor of a creator's domain sends it (no redirects followed). */
function hostGet(
  baseURL: string,
  host: string,
  pathname: string,
  ip: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; location: string; cookies: string[]; policy: string; body: string }> {
  const base = new URL(baseURL);
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest({ hostname: base.hostname, port: base.port, path: pathname, method: "GET", headers: { host, "x-forwarded-for": ip, accept: "text/html", ...headers } }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () =>
        resolve({ status: response.statusCode ?? 0, location: response.headers.location ?? "", cookies: response.headers["set-cookie"] ?? [], policy: String(response.headers["content-security-policy"] ?? ""), body: Buffer.concat(chunks).toString("utf8") }),
      );
    });
    outgoing.on("error", reject);
    outgoing.end();
  });
}

/** Sets a name's records in the stand-in's fake DNS. */
async function dnsRecords(name: string, records: { TXT?: string[]; CNAME?: string[]; A?: string[] }) {
  const response = await fetch(`${MOCK}/__dns`, { method: "POST", body: JSON.stringify({ name, ...records }) });
  expect(response.status).toBe(200);
}

const onVercel = async (name: string) => (await (await fetch(`${MOCK}/__vercel/domains/${name}`)).json()) as { present: boolean; verified: boolean };

async function domainRow(profileId: string) {
  const { data, error } = await service().from("custom_domains").select("hostname, status, token, last_error, active_at").eq("profile_id", profileId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}-${test.info().project.name}.png`), fullPage: true });
}

const main = (page: Page) => page.locator("#main");
/** A toast (the Toaster's list) holding `text`. */
const toastOf = (page: Page, text: string) => page.locator("ol li").filter({ hasText: text });

/** An access token for API calls as this account (a magic-link token verified directly). */
async function tokenFor(email: string): Promise<string> {
  const { data, error } = await service().auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw new Error(error.message);
  const anon = createClient<Database>(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const verified = await anon.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (verified.error || !verified.data.session) throw new Error(verified.error?.message ?? "no session");
  return verified.data.session.access_token;
}

test.describe("custom domains with real accounts @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
  test.skip(
    process.env.E2E_MOCKS !== "1" || process.env.VERCEL_API_TOKEN !== "vercel-local-test" || !process.env.LINKYO_FAKE_DNS,
    "Needs the local mocks (E2E_MOCKS=1) and a build and server with VERCEL_API_TOKEN=vercel-local-test, VERCEL_PROJECT_ID, VERCEL_API_BASE and LINKYO_FAKE_DNS on the stand-in.",
  );

  test("1. connect, check, serve the page under the domain, refuse everything else there, remove @real", async ({ page, tag, ip, baseURL }) => {
    const owner = await account("dom");
    await grantPro(owner.id);
    const host = `www.${tag}.example.test`;
    await signIn(page, owner.email, "/de/app/settings/domain");
    await page.waitForURL("**/de/app/settings/domain");
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText(de.app.settings.panes.domain);

    // Connect: the records the pane lists are the account's own.
    const field = main(page).getByRole("textbox", { name: m.field });
    await field.fill(`https://${host.toUpperCase()}/`);
    await main(page).getByRole("button", { name: m.connect }).click();
    await expect(toastOf(page, m.connected)).toBeVisible();
    await expect(main(page).getByText(m.status.pending, { exact: true })).toBeVisible();
    const row = await domainRow(owner.id);
    expect(row).toMatchObject({ hostname: host, status: "pending" });
    const records = main(page).locator("li").filter({ has: page.locator("dl") });
    await expect(records.nth(0).locator("dd")).toHaveText([`_linkyo.${host}`, row?.token ?? ""]);
    await expect(records.nth(1).locator("dd")).toHaveText([host, "cname.vercel-dns.com"]);
    expect(await axe(page)).toEqual([]);
    await shot(page, "domains-real-1-records");

    // Checked before the records exist: what is missing, and nothing sent to Vercel.
    await main(page).getByRole("button", { name: m.check }).click();
    await expect(main(page).getByRole("status")).toHaveText(m.checkedMissing);
    await expect(main(page).getByText(m.problem.txt)).toBeVisible();
    expect(await onVercel(host)).toMatchObject({ present: false });

    // The creator sets the records at "their provider"; the next check finds them.
    await dnsRecords(`_linkyo.${host}`, { TXT: [row?.token ?? ""] });
    await dnsRecords(host, { CNAME: ["cname.vercel-dns.com."] });
    await main(page).getByRole("button", { name: m.check }).click();
    await expect(main(page).getByText(m.status.active, { exact: true })).toBeVisible();
    await expect(main(page).getByRole("status")).toHaveText(m.checkedActive);
    await expect(main(page).getByRole("link", { name: m.open })).toHaveAttribute("href", `https://${host}`);
    expect(await domainRow(owner.id)).toMatchObject({ status: "active", last_error: null });
    expect(await onVercel(host)).toMatchObject({ present: true, verified: true });
    expect(await axe(page)).toEqual([]);
    await shot(page, "domains-real-2-active");

    // A visitor at the domain gets the creator's page, with the domain as its address.
    const base = baseURL ?? "http://localhost:3100";
    const served = await hostGet(base, host, "/", ip);
    expect(served.status).toBe(200);
    expect(served.body).toContain("Mira Okafor");
    expect(served.body).toMatch(new RegExp(`<link rel="canonical" href="https://${host.replaceAll(".", "\\.")}/?"`));
    // Creator pages set no cookies, on any host.
    expect(served.cookies).toEqual([]);
    // The page's own Linkyo-style address on that host leads to its root.
    const own = await hostGet(base, host, `/${owner.username}`, ip);
    expect(own.status).toBe(308);
    expect(own.location).toMatch(/^(https?:\/\/[^/]+)?\/$/);
    // Nothing of Linkyo's own pages answers there.
    for (const refused of ["/de/app", "/de/app/settings/domain", "/de/login", "/u/ben", "/a/b/c"]) {
      expect((await hostGet(base, host, refused, ip)).status, refused).toBe(404);
    }
    // The API is outside the proxy: there it answers as on Linkyo's own host (no session without a bearer token), and
    // sets no cookie.
    for (const path of ["/api/domains", "/api/account/delete"]) {
      const there = await hostGet(base, host, path, ip);
      const here = await hostGet(base, new URL(base).host, path, ip);
      expect(there.status, path).toBe(here.status);
      expect(there.status, path).toBeGreaterThanOrEqual(400);
      expect(there.cookies, path).toEqual([]);
    }

    // Removed after asking: the row and Vercel's project forget it.
    await main(page).getByRole("button", { name: m.remove }).click();
    const dialog = page.getByRole("alertdialog", { name: m.removeTitle });
    await dialog.getByRole("button", { name: m.removeConfirm }).click();
    await expect(toastOf(page, m.removed)).toBeVisible();
    await expect(main(page).getByRole("textbox", { name: m.field })).toBeVisible();
    expect(await domainRow(owner.id)).toBeNull();
    expect(await onVercel(host)).toMatchObject({ present: false });
  });

  test("2. without Pro the domain forwards to the Linkyo address; a host nobody connected is a 404 @real", async ({ page, tag, ip, baseURL }) => {
    const owner = await account("domf");
    const host = `lapsed.${tag}.example.test`;
    // A domain that went live while the account had Pro (written as the check leaves it), the plan since lapsed.
    const now = new Date().toISOString();
    const { error } = await service().from("custom_domains").insert({ profile_id: owner.id, hostname: host, status: "active", verified_at: now, active_at: now, last_checked_at: now });
    if (error) throw new Error(error.message);

    const base = baseURL ?? "http://localhost:3100";
    const forwarded = await hostGet(base, host, "/", ip);
    expect(forwarded.status).toBe(307);
    expect(forwarded.location).toMatch(new RegExp(`/${owner.username}$`));
    expect((await hostGet(base, `nobody.${tag}.example.test`, "/", ip)).status).toBe(404);

    await signIn(page, owner.email, "/de/app/settings/domain");
    await page.waitForURL("**/de/app/settings/domain");
    await expect(main(page).getByText(m.status.forwarding, { exact: true })).toBeVisible();
    // Its records are set (it is active): nothing to do at the provider, so the pane lists none.
    await expect(main(page).getByRole("heading", { name: m.groups.records })).toHaveCount(0);
    await expect(main(page).locator("li").filter({ has: page.locator("dl") })).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    await shot(page, "domains-real-3-forwarding");
  });

  test("3. a Free account: the note and the plan row; the API refuses to connect @real", async ({ page }) => {
    const owner = await account("domfree");
    await signIn(page, owner.email, "/de/app/settings/domain");
    await page.waitForURL("**/de/app/settings/domain");
    await expect(main(page).getByText(m.proOnly)).toBeVisible();
    await expect(main(page).getByRole("link", { name: m.planLink })).toBeVisible();
    await expect(main(page).getByRole("textbox", { name: m.field })).toHaveCount(0);
    expect(await axe(page)).toEqual([]);

    const answer = await page.request.post("/api/domains", { headers: { Authorization: `Bearer ${await tokenFor(owner.email)}` }, data: { host: "free.example.test" } });
    expect(answer.status()).toBe(403);
    expect(await answer.json()).toMatchObject({ ok: false, error: "notPro" });
    expect(await domainRow(owner.id)).toBeNull();
  });

  test("4. a page in several languages on its domain: /en, Accept-Language on /, its own links led to /en (ADR 0124) @real", async ({ tag, ip, baseURL }) => {
    // A German page with an English bio, on an active domain of a Pro account (written as the check leaves it).
    const { username, email } = uniqueName("domlang");
    const bio = "Neue Songs jeden Monat.";
    const bioEn = "New songs every month.";
    const seeded = seedPage(username, "de", { displayName: "Mira Okafor", bio });
    seeded.profile.translations = { en: { profile: { [textKey(bio)]: bioEn } } };
    const owner = await createRealAccount({ email, username, locale: "de", onboarded: true, page: seeded });
    await grantPro(owner.id);
    const host = `lang.${tag}.example.test`;
    const now = new Date().toISOString();
    const { error } = await service().from("custom_domains").insert({ profile_id: owner.id, hostname: host, status: "active", verified_at: now, active_at: now, last_checked_at: now });
    if (error) throw new Error(error.message);
    const base = baseURL ?? "http://localhost:3100";
    const origin = `https://${host}`.replaceAll(".", "\\.");
    const langOf = (html: string) => /<html[^>]*\slang="([a-z]{2})"/.exec(html)?.[1] ?? null;

    // /en: the page in English, its canonical and hreflang on the domain, x-default the domain's plain address.
    const english = await hostGet(base, host, "/en", ip, { "accept-language": "de" });
    expect(english.status).toBe(200);
    expect(langOf(english.body)).toBe("en");
    expect(english.body).toContain(bioEn);
    expect(english.body).toMatch(new RegExp(`<link rel="canonical" href="${origin}/en"`, "i"));
    for (const [hreflang, href] of [
      ["de", `${origin}/de`],
      ["en", `${origin}/en`],
      ["x-default", origin],
    ] as const) {
      expect(english.body).toMatch(new RegExp(`<link rel="alternate" hreflang="${hreflang}" href="${href}"`, "i"));
    }
    expect(english.body).toMatch(new RegExp(`<meta property="og:url" content="${origin}/en"`, "i"));
    // The footer's switcher links the page's own Linkyo-style addresses (one cached copy for both hosts).
    expect(english.body).toContain(`href="/de/${username}"`);
    expect(english.cookies).toEqual([]);

    // The plain address picks the visitor's language, as on linkyo.app.
    const picked = await hostGet(base, host, "/", ip, { "accept-language": "en-GB,en;q=0.9,de;q=0.5" });
    expect(picked.status).toBe(200);
    expect(langOf(picked.body)).toBe("en");
    expect(picked.body).toContain(bioEn);
    expect(picked.body).toMatch(new RegExp(`<link rel="canonical" href="${origin}/?"`, "i"));
    const german = await hostGet(base, host, "/", ip, { "accept-language": "de-DE" });
    expect(langOf(german.body)).toBe("de");
    expect(german.body).toContain(bio);
    expect(german.body).not.toContain(bioEn);

    // The switcher's /en/<name> leads to /en on the host, capital letters too.
    for (const path of [`/en/${username}`, `/en/${username.toUpperCase()}`]) {
      const led = await hostGet(base, host, path, ip);
      expect(led.status, path).toBe(308);
      expect(led.location, path).toMatch(/^(https?:\/\/[^/]+)?\/en$/);
    }
    // A language the page does not offer ends at the plain address on the host: the route's /<name>, then /.
    const arabic = await hostGet(base, host, "/ar", ip);
    expect([307, 308]).toContain(arabic.status);
    expect(arabic.location).toMatch(new RegExp(`^(https?://[^/]+)?/${username}$`));
    const plain = await hostGet(base, host, new URL(arabic.location, `https://${host}`).pathname, ip);
    expect(plain.status).toBe(308);
    expect(plain.location).toMatch(/^(https?:\/\/[^/]+)?\/$/);
    // The fan list's result still goes to the site in a language.
    expect((await hostGet(base, host, "/en/fans/sent", ip)).status).toBe(307);
  });

  test("5. appointments on the domain: the flow at /termin, the page's links led there, managing on the site (ADR 0110) @real", async ({ tag, ip, baseURL }) => {
    test.skip(!bookingsOn, "Needs a build and a server with NEXT_PUBLIC_BOOKINGS=1.");
    const owner = await seedBookingAccount({ prefix: "dombk", title: `Beratung ${tag}` });
    await grantPro(owner.id);
    const host = `termin.${tag}.example.test`;
    const now = new Date().toISOString();
    const { error } = await service().from("custom_domains").insert({ profile_id: owner.id, hostname: host, status: "active", verified_at: now, active_at: now, last_checked_at: now });
    if (error) throw new Error(error.message);
    const base = baseURL ?? "http://localhost:3100";
    const langOf = (html: string) => /<html[^>]*\slang="([a-z]{2})"/.exec(html)?.[1] ?? null;

    // The page leads into its flow with a Linkyo-style address (one cached copy for both hosts), which the host shortens.
    const home = await hostGet(base, host, "/", ip);
    expect(home.status).toBe(200);
    expect(home.body).toContain(`href="/${owner.username}/termin`);
    for (const [path, to] of [
      [`/${owner.username}/termin`, "/termin"],
      [`/en/${owner.username}/termin`, "/termin?lang=en"],
    ] as const) {
      const led = await hostGet(base, host, path, ip);
      expect(led.status, path).toBe(308);
      expect(led.location.replace(/^https?:\/\/[^/]+/, ""), path).toBe(to);
    }

    for (const [path, language] of [
      ["/termin", "de"],
      ["/termin?lang=en", "en"],
    ] as const) {
      const flow = await hostGet(base, host, path, ip);
      expect(flow.status, path).toBe(200);
      expect(langOf(flow.body), path).toBe(language);
      expect(flow.body, path).toContain(`Beratung ${tag}`);
      expect(flow.policy, path).toContain("frame-ancestors 'none'");
      expect(flow.cookies, path).toEqual([]);
    }

    const manage = await hostGet(base, host, "/de/termin", ip);
    expect(manage.status).toBe(307);
    expect(manage.location).toMatch(/\/de\/termin$/);
    expect(new URL(manage.location, base).host).not.toBe(host);
  });
});
