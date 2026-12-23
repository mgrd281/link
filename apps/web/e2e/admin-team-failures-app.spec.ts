import { randomUUID } from "node:crypto";

import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { applyCell, axe, capture, type Cell } from "./matrix";

/**
 * The team's own screens with real accounts when an answer does not come (D6): a member list or an activity log that
 * could not be read says so and can be read again, and never looks like a team of nobody or an empty log. And somebody
 * without a Linkyo account: a text to send them, and nothing that would be thrown away (a name) is asked for.
 *
 * The Supabase stand-in (e2e/stub/supabase-stub.mjs) answers the session; the team's functions are answered here.
 * Opt-in, with the stub build of stub-app.spec.ts (E2E_STUB=1).
 */
const stubEnabled = process.env.E2E_STUB === "1";
const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
const WORDS = { de, ar } as const;
type Lang = keyof typeof WORDS;

const OWNER = ["activity.view", "analytics.view", "billing.manage", "billing.view", "customers.view", "pages.create", "pages.edit", "security.view", "team.manage"];

/** Arabic texts carry <bdi> tags; on screen they read without them. */
const plain = (text: string) => text.replace(/<\/?bdi>/g, "");
const fill = (text: string, values: Record<string, string>) => Object.entries(values).reduce((all, [name, value]) => all.replace(`{${name}}`, value), plain(text));

/** An owner's account at the stand-in, signed in in this browser. */
async function signInOwner(context: BrowserContext, baseURL: string | undefined, lang: Lang) {
  const id = randomUUID();
  const username = `team-${id.slice(0, 8)}`;
  const email = `${username}@example.com`;
  const seeded = await fetch(`${STUB}/__stub/seed`, {
    method: "POST",
    body: JSON.stringify({
      users: { [id]: { id, email } },
      roles: { [id]: "owner" },
      profiles: { [id]: { id, username, locale: lang, status: "active", created_at: "2026-11-01T00:00:00Z" } },
      sites: {
        [id]: {
          profile_id: id,
          kind: null,
          onboarded: true,
          prepared: null,
          page: { profile: { username, displayName: "Mara Team", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: lang }, blocks: [] },
          theme: { template: "nocturne" },
          legal: { name: "", address: "", email, phone: "" },
          updated_at: "2026-11-20T10:00:00Z",
        },
      },
    }),
  });
  expect(seeded.ok).toBe(true);
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const session = {
    access_token: `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: id, role: "authenticated", exp: 4_070_908_800 })}.stub`,
    refresh_token: "stub-refresh",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: 4_070_908_800,
    user: { id, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" },
  };
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${b64(session)}`, url: baseURL ?? "http://localhost:3100" }]);
  return { id, email };
}

type Args = Record<string, unknown>;
/** What a function answers: a value, or what goes wrong with it. */
type Answer = { value: unknown } | { status: number; error: object } | "down" | "away";
const DOWN = { status: 500, error: { code: "XX000", message: "canceling statement due to statement timeout", details: null, hint: null } };
/** What the hosted project says of a function it does not have. */
const MISSING = { status: 404, error: { code: "PGRST202", message: "Could not find the function public.admin_activity_page(max_rows) in the schema cache", details: null, hint: null } };

const SARA = { id: randomUUID(), email: "sara@example.com", name: "Sara", role: "editor", addedAt: "2026-11-02T00:00:00Z" };
const entry = (index: number, change: object = {}) => ({
  id: String(1000 - index),
  at: new Date(Date.now() - 60_000 - index * 60 * 60 * 1000).toISOString(),
  actor: "sara@example.com",
  action: "customer.note",
  target: `kunde-${String(index)}`,
  targetId: randomUUID(),
  ...change,
});

/** The team's functions, each with an answer a test may change at any time; every call is kept with what it asked. */
async function database(page: Page, who: { id: string; email: string }, change: Record<string, (args: Args) => Answer>) {
  const calls: { name: string; args: Args }[] = [];
  const answers: Record<string, (args: Args) => Answer> = {
    admin_me: () => ({ value: { role: "owner", email: who.email, permissions: OWNER } }),
    admin_team: () => ({ value: [{ id: who.id, email: who.email, name: "Mara Team", role: "owner", addedAt: "2026-11-01T00:00:00Z" }, SARA] }),
    admin_activity: () => ({ value: [] }),
    admin_activity_page: () => ({ value: { rows: [], next: null } }),
    admin_customers: () => ({ value: [] }),
    admin_blocked_ips: () => ({ value: [] }),
    ...change,
  };
  await page.route(`${STUB}/rest/v1/rpc/**`, async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.continue();
    const name = new URL(request.url()).pathname.split("/").pop() ?? "";
    const args = (request.postDataJSON() ?? {}) as Args;
    calls.push({ name, args });
    const answer = answers[name]?.(args);
    if (!answer) return route.continue();
    if (answer === "away") return route.abort("connectionfailed");
    const { status, body } = answer === "down" ? { status: DOWN.status, body: DOWN.error } : "error" in answer ? { status: answer.status, body: answer.error } : { status: 200, body: answer.value };
    return route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
  });
  return { answers, of: (name: string) => calls.filter((call) => call.name === name).map((call) => call.args) };
}

const failed = (page: Page) => page.locator("#main [data-load-failed]");
const again = (page: Page) => failed(page).getByRole("button", { name: de.app.crash.retry, exact: true });

test.describe("the team's screens when an answer does not come", () => {
  test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  for (const how of ["down", "away"] as const) {
    test(`the member list, ${how}: never a team of nobody, and "Neu laden" brings it`, async ({ page, context, baseURL }) => {
      const who = await signInOwner(context, baseURL, "de");
      const words = de.admin.team;
      let team: "down" | "away" | null = how;
      const list = [{ id: who.id, email: who.email, name: "Mara Team", role: "owner", addedAt: "2026-11-01T00:00:00Z" }, SARA];
      await database(page, who, { admin_team: () => team ?? { value: list } });

      await page.goto("/de/admin/team");
      await expect(failed(page)).toContainText(de.app.crash.title);
      await expect(page.locator("#members-title")).toHaveCount(0);
      await expect(page.getByRole("button", { name: words.add, exact: true })).toHaveCount(0);
      // What each role may do does not come from that list.
      await expect(page.getByRole("heading", { name: words.matrixTitle, exact: true })).toBeVisible();
      expect(await axe(page)).toEqual([]);
      // Still away: the button stays, and so does the notice.
      await again(page).click();
      await expect(again(page)).toBeFocused();
      await expect(failed(page)).toBeVisible();
      // That read is over: its last question would take the new answer, and the button with it.
      await expect(again(page)).not.toHaveAttribute("aria-busy", "true");

      team = null;
      await again(page).click();
      await expect(page.locator("#members-title")).toHaveText("2 Mitglieder");
      await expect(failed(page)).toHaveCount(0);
      await expect(page.getByRole("button", { name: words.add, exact: true })).toBeVisible();
    });

    test(`the activity log, ${how}: never "no entries", and "Neu laden" brings it`, async ({ page, context, baseURL }) => {
      const who = await signInOwner(context, baseURL, "de");
      const words = de.admin.activity;
      let log: "down" | "away" | null = how;
      // Sixty entries, fifty on the first page.
      const rows = Array.from({ length: 60 }, (_, index) => entry(index));
      const { of } = await database(page, who, {
        admin_activity_page: ({ before_id: before }) => log ?? { value: before === undefined ? { rows: rows.slice(0, 50), next: "951" } : { rows: rows.slice(50), next: null } },
      });

      await page.goto("/de/admin/activity");
      const status = page.locator("#main").getByRole("status");
      await expect(failed(page)).toContainText(de.app.crash.title);
      for (const gone of [words.empty, words.end, words.more]) await expect(page.getByText(gone, { exact: true })).toHaveCount(0);
      expect(await axe(page)).toEqual([]);

      log = null;
      await again(page).click();
      await expect(status).toHaveText("50 Einträge angezeigt");
      await expect(failed(page)).toHaveCount(0);

      // The next page fails too: what is there stays, and the way on is where the button was, with its focus.
      log = how;
      await page.getByRole("button", { name: words.more, exact: true }).click();
      await expect(again(page)).toBeFocused();
      await expect(status).toHaveText("50 Einträge angezeigt");
      await expect(page.locator("#main time")).toHaveCount(50);
      log = null;
      await again(page).click();
      await expect(status).toHaveText("60 Einträge angezeigt");
      await expect(page.getByText(words.end, { exact: true })).toBeFocused();
      expect(of("admin_activity_page").at(-1)).toEqual({ max_rows: 50, before_id: 951 });
    });
  }

  for (const broken of ["admin_team", "admin_me"] as const)
    test(`a list from before (${broken}): it stays, says so, and nobody can be changed on it`, async ({ page, context, baseURL }) => {
      const who = await signInOwner(context, baseURL, "de");
      const words = de.admin.team;
      let role = "editor";
      let down = false;
      const { of } = await database(page, who, {
        ...(broken === "admin_me" ? { admin_me: () => (down ? "down" : { value: { role: "owner", email: who.email, permissions: OWNER } }) } : {}),
        admin_team: () => (down && broken === "admin_team" ? "down" : { value: [{ id: who.id, email: who.email, name: "Mara Team", role: "owner", addedAt: "2026-11-01T00:00:00Z" }, { ...SARA, role }] }),
        admin_set_role: ({ member_role: next }) => {
          role = String(next);
          down = true;
          return { value: null };
        },
      });
      await page.goto("/de/admin/team");
      const row = page.getByRole("listitem").filter({ hasText: SARA.email });
      await row.getByRole("combobox").selectOption("viewer");
      const dialog = page.getByRole("alertdialog", { name: fill(words.roleDialog.title, { name: "Sara" }), exact: true });
      await expect(dialog).toBeVisible();
      // Nothing is asked of the database before the answer to the question.
      expect(of("admin_set_role")).toEqual([]);
      await dialog.getByRole("button", { name: words.roleDialog.confirm, exact: true }).click();

      // The role is changed, but the list could not be read again: it is the one from before, and says so.
      await expect(failed(page)).toContainText(words.stale);
      expect(of("admin_set_role")).toEqual([{ member: SARA.id, member_role: "viewer" }]);
      await expect(row).toContainText(de.admin.roles.editor.name);
      await expect(row.getByRole("combobox")).toHaveCount(0);
      await expect(row.getByRole("button")).toHaveCount(0);
      await expect(page.getByRole("button", { name: words.add, exact: true })).toHaveCount(0);
      expect(await axe(page)).toEqual([]);
      await capture(page, "team", "stale", { locale: "de", scheme: "light", motion: "reduce" });

      down = false;
      await again(page).click();
      await expect(row.getByRole("combobox")).toHaveValue("viewer");
      await expect(failed(page)).toHaveCount(0);
    });

  test("a database without the log's function: the last 300 entries, and nobody is told that this is all", async ({ page, context, baseURL }) => {
    const who = await signInOwner(context, baseURL, "de");
    const words = de.admin.activity;
    const rows = Array.from({ length: 300 }, (_, index) => entry(index, index % 100 === 0 ? { action: "customer.refund" } : {}));
    const { of } = await database(page, who, { admin_activity_page: () => MISSING, admin_activity: () => ({ value: rows }) });
    await page.goto("/de/admin/activity");
    const status = page.locator("#main").getByRole("status");
    await expect(status).toHaveText("300 Einträge angezeigt");
    await expect(page.getByText(fill(words.notePartial, { count: "300" }), { exact: true })).toBeVisible();
    await expect(page.getByText(words.noteReal, { exact: true })).toBeVisible();
    await page.getByRole("radiogroup", { name: words.filter }).getByRole("radio", { name: words.filters.money, exact: true }).click();
    await expect(status).toHaveText("3 Einträge angezeigt");
    for (const gone of [words.end, words.endFiltered, words.more]) await expect(page.getByText(gone, { exact: true })).toHaveCount(0);
    // Asked for once: what is missing stays missing while the page is open.
    expect(of("admin_activity_page")).toHaveLength(1);
  });

  test("the database is asked for a kind and a text, never for each letter", async ({ page, context, baseURL }) => {
    const who = await signInOwner(context, baseURL, "de");
    const words = de.admin.activity;
    const { of } = await database(page, who, { admin_activity_page: ({ search_text: text }) => ({ value: { rows: text ? [entry(1, { target: "mila" })] : [entry(1), entry(2)], next: null } }) });
    await page.goto("/de/admin/activity?kind=team");
    const status = page.locator("#main").getByRole("status");
    await expect(status).toHaveText("2 Einträge angezeigt");
    expect(of("admin_activity_page")).toEqual([{ max_rows: 50, kinds: ["member.%", "team.setup"] }]);
    await page.locator("#activity-search").pressSequentially("sara");
    await expect(status).toHaveText("1 Eintrag angezeigt");
    // The log knows addresses only: the members of that name go along.
    expect(of("admin_activity_page").slice(1)).toEqual([{ max_rows: 50, kinds: ["member.%", "team.setup"], search_text: "sara", actors: [SARA.email] }]);
    await expect(page.getByText(words.endFiltered, { exact: true })).toBeVisible();
  });

  for (const lang of ["de", "ar"] as const) {
    test(`${lang}: somebody without an account gets a text to copy or send, and nobody types a name`, async ({ page, context, baseURL, isMobile }) => {
      test.setTimeout(90_000);
      const cell: Cell = { ...(isMobile ? { width: 320 } : {}), locale: lang, scheme: isMobile ? "light" : "dark", motion: "reduce" };
      await applyCell(page, cell);
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const who = await signInOwner(context, baseURL, lang);
      const words = WORDS[lang].admin.team;
      const sheetWords = words.addSheet;
      let account = false;
      const { of } = await database(page, who, { admin_add_member: () => (account ? { value: null } : { status: 400, error: { code: "P0001", message: "linkyo:notFound", details: null, hint: null } }) });
      await page.goto(`/${lang}/admin/team`);
      await page.getByRole("button", { name: words.add, exact: true }).click();
      const sheet = page.getByRole("dialog", { name: sheetWords.title });
      const field = sheet.locator("#member-email");
      await expect(field).toBeVisible();
      await expect(sheet.locator("#member-name")).toHaveCount(0);
      const add = sheet.getByRole("button", { name: sheetWords.submit, exact: true });

      // Nothing filled in: the error is at the one field there is.
      await add.click();
      await expect(field).toBeFocused();
      await expect(sheet.getByText(sheetWords.emailErrors.invalid, { exact: true })).toBeVisible();
      expect(of("admin_add_member")).toEqual([]);

      await field.fill("Lena+Team@Example.com");
      await sheet.getByRole("combobox").selectOption("viewer");
      await add.click();
      const card = sheet.getByRole("alert");
      await expect(card).toContainText(fill(sheetWords.noAccount, { email: "lena+team@example.com" }));
      expect(of("admin_add_member")).toEqual([{ member_email: "lena+team@example.com", member_role: "viewer" }]);
      // What was typed is still there, for the second try.
      await expect(field).toHaveValue("Lena+Team@Example.com");
      await expect(sheet.getByRole("combobox")).toHaveValue("viewer");
      await expect(card.getByText(sheetWords.inviteLead, { exact: true })).toBeInViewport();
      expect(await axe(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await capture(page, "team", "no-account", cell, { fullPage: false });

      const text = fill(sheetWords.inviteText, { link: `${new URL(page.url()).origin}/${lang}/signup` });
      await card.getByRole("button", { name: sheetWords.inviteCopy, exact: true }).click();
      await expect(page.getByText(WORDS[lang].admin.creator.copied, { exact: true })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
      const mail = (await card.getByRole("link", { name: sheetWords.inviteMail, exact: true }).getAttribute("href")) ?? "";
      expect(mail).toMatch(/^mailto:lena%2Bteam@example\.com\?subject=/);
      const parts = new URLSearchParams(mail.slice(mail.indexOf("?")));
      expect({ subject: parts.get("subject"), body: parts.get("body") }).toEqual({ subject: plain(sheetWords.inviteSubject), body: text.replaceAll("\n", "\r\n") });

      // Another address: the text was about the one before. And once there is an account, the person is in.
      await field.fill("lena@example.com");
      await expect(card).toHaveCount(0);
      account = true;
      await add.click();
      await expect(page.getByText(fill(sheetWords.addedEmail, { email: "lena@example.com" }), { exact: true })).toBeVisible();
      await expect(sheet).toBeHidden();
    });
  }
});
