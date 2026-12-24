import { randomUUID } from "node:crypto";

import { expect, type BrowserContext, type Page, type Route } from "@playwright/test";

/**
 * An owner of the team at the Supabase stand-in (e2e/stub/supabase-stub.mjs), and the team's functions as a test wants
 * them answered. Opt-in, with the stub build of stub-app.spec.ts (E2E_STUB=1).
 */
export const stubEnabled = process.env.E2E_STUB === "1";
export const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;

export const OWNER_PERMISSIONS = ["activity.view", "analytics.view", "billing.manage", "billing.view", "customers.view", "pages.create", "pages.edit", "security.view", "team.manage"];

/** Arabic texts carry <bdi> tags; on screen they read without them. */
export const plain = (text: string) => text.replace(/<\/?bdi>/g, "");
export const fill = (text: string, values: Record<string, string>) => Object.entries(values).reduce((all, [name, value]) => all.replace(`{${name}}`, value), plain(text));
/** The same where only plain text fits (a toast, a dialog's title, a button's name): in Arabic isolates stand for the tags. */
export const fillPlain = (text: string, values: Record<string, string>) => fill(text.replace(/<bdi>(.*?)<\/bdi>/g, "\u2068$1\u2069"), values);

/** An owner's account at the stand-in, signed in in this browser. */
export const signInOwner = (context: BrowserContext, baseURL: string | undefined, lang: "de" | "en" | "ar") => signInAccount(context, baseURL, lang, "owner");

/** Any account with a page, signed in in this browser; `role`: a member of the team. */
export async function signInAccount(context: BrowserContext, baseURL: string | undefined, lang: "de" | "en" | "ar", role?: "owner") {
  const id = randomUUID();
  const username = `${role ? "team" : "page"}-${id.slice(0, 8)}`;
  const email = `${username}@example.com`;
  const site = {
    profile_id: id,
    kind: null,
    onboarded: true,
    prepared: null,
    page: { profile: { username, displayName: "Mara Team", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: lang }, blocks: [] },
    theme: { template: "nocturne" },
    legal: { name: "", address: "", email, phone: "" },
    updated_at: "2026-11-20T10:00:00Z",
  };
  const seeded = await fetch(`${STUB}/__stub/seed`, {
    method: "POST",
    body: JSON.stringify({
      users: { [id]: { id, email } },
      ...(role ? { roles: { [id]: role } } : {}),
      profiles: { [id]: { id, username, locale: lang, status: "active", created_at: "2026-11-01T00:00:00Z" } },
      sites: { [id]: site },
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
  return { id, email, site };
}

export type Args = Record<string, unknown>;
/** What a function answers: a value, or what goes wrong with it. */
export type Answer = { value: unknown } | { status: number; error: object } | "down" | "away";
const DOWN = { status: 500, error: { code: "XX000", message: "canceling statement due to statement timeout", details: null, hint: null } };

/** The team's functions, each with an answer a test may change at any time; every call is kept with what it asked. */
export async function database(page: Page, who: { id: string; email: string }, change: Record<string, (args: Args) => Answer | Promise<Answer>>) {
  const calls: { name: string; args: Args }[] = [];
  const answers: Record<string, (args: Args) => Answer | Promise<Answer>> = {
    admin_me: () => ({ value: { role: "owner", email: who.email, permissions: OWNER_PERMISSIONS } }),
    admin_team: () => ({ value: [{ id: who.id, email: who.email, name: "Mara Team", role: "owner", addedAt: "2026-11-01T00:00:00Z" }] }),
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
    const answer = await answers[name]?.(args);
    if (!answer) return route.continue();
    if (answer === "away") return route.abort("connectionfailed");
    const { status, body } = answer === "down" ? { status: DOWN.status, body: DOWN.error } : "error" in answer ? { status: answer.status, body: answer.error } : { status: 200, body: answer.value };
    return route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
  });
  return { answers, of: (name: string) => calls.filter((call) => call.name === name).map((call) => call.args) };
}
