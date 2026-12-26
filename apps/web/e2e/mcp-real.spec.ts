import { createHash, randomBytes } from "node:crypto";

import type { Block as PageBlock } from "@linkyo/blocks";
import type { APIRequestContext, Locator, Page } from "@playwright/test";

import de from "../src/messages/de.json" with { type: "json" };

import { clearMail, mail } from "./mailpit";
import { createRealAccount, expect, grantPro, realEnabled, seedPage, seedRelease, service, signIn, test, uniqueName, type RealAccount } from "./real";

/**
 * Editing a Linkyo page from an AI assistant over MCP (ADR 0126), end to end against the local Supabase stack: an
 * assistant discovers the server (RFC 9728, RFC 8414), registers (RFC 7591), sends the creator to the consent screen
 * with PKCE and the resource (RFC 8707), gets a code back at its loopback address, exchanges it, initializes, lists the
 * tools, reads the page (no e-mail address or phone number) and proposes a change. The suggestion waits in Settings ›
 * KI-Assistenten and is not on the public page; it goes live only when the creator applies it, and with manual
 * publishing only after "Veröffentlichen". Refresh tokens rotate, a reused one ends the connection, and "Trennen" in
 * the dashboard ends it at once. Connecting is part of Pro (ADR 0144), so the creators here have it; the last journey
 * starts without an account: the assistant leads to the sign-up, Pro comes on the way, the assistant fills the whole page
 * from one call, and it is public only after the creator applied it and chose the address.
 *
 * Needs the real-mode build and run (skill linkyo-qa-release) with LINKYO_MCP=on in the build too (the Datenschutz is
 * built with it; Playwright's web server sets it for the run) and NEXT_PUBLIC_MANUAL_PUBLISHING=1, and without a
 * NEXT_PUBLIC_SITE_URL other than this server (the issuer and the consent address follow it). Desktop only (the mobile
 * project's testMatch).
 *
 *   E2E_SUPABASE=1 E2E_MOCKS=1 SUPABASE_SECRET_KEY=<local> … npx playwright test mcp-real.spec.ts --project desktop
 */

const a = de.app.assistants;
const p = de.app.publishing;
/** The assistant's own address on this machine (RFC 8252): the browser lands here with the code; Playwright answers. */
const CALLBACK = "http://127.0.0.1:9/callback";
const CLIENT = "Testassistent E2E";
const MAIL = "paula@example.com";
const PHONE = "0171 2345678";
const MCP_HEADERS = { Accept: "application/json, text/event-stream", "Content-Type": "application/json", "MCP-Protocol-Version": "2025-06-18" };

const realLink = (id: string, title: string): PageBlock => ({ id, type: "link", title, url: `https://example.com/${id}`, visible: true, highlight: false });
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const toasts = (page: Page) => page.locator("[role=region][aria-label$='(F8)'] li[data-state=open]");
const visibleButton = (scope: Locator | Page, name: string) => scope.getByRole("button", { name, exact: true }).locator("visible=true").first();
/** With MCP_SHOTS set, the consent and the review are photographed once each (computer and phone, German and Arabic). */
const SHOTS = process.env.MCP_SHOTS ?? "";
const shot = { consent: false, review: false, signup: false, needsPro: false, reviewNew: false, paused: false };

/** The screen as it is, on a computer and on a phone, in German and under the same address in Arabic; then back. */
async function photograph(page: Page, name: keyof typeof shot, ready: () => Promise<void>) {
  if (!SHOTS || shot[name]) return;
  shot[name] = true;
  const url = page.url();
  const size = page.viewportSize();
  for (const locale of ["de", "ar"] as const) {
    if (locale === "ar") {
      await page.goto(url.replace("/de/", "/ar/"));
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await ready();
    }
    await page.screenshot({ path: `${SHOTS}/${name}-real-${locale}-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await ready();
    await page.screenshot({ path: `${SHOTS}/${name}-real-${locale}-mobile.png`, fullPage: true });
    if (size) await page.setViewportSize(size);
  }
  await page.goto(url);
  await ready();
}

/** A confirmed, onboarded account (de) with Pro, a shop and a merch link and a bio with an address and a number. */
async function creator(prefix: string): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  const page = seedPage(username, "de", { displayName: "Paula Beispiel", bio: `Schreib mir: ${MAIL} oder ruf an: ${PHONE}` }, [realLink("l-shop", "Shop"), realLink("l-merch", "Merch")]);
  const account = await createRealAccount({ email, username, locale: "de", onboarded: true, page });
  await grantPro(account.id);
  return account;
}

/** What a visitor gets at /<username> (no cookies). */
const visitor = async (request: APIRequestContext, username: string) => (await request.get(`/${username}`)).text();

/** The working copy's link titles as the database holds them. */
async function titles(id: string): Promise<string[]> {
  const { data, error } = await service().from("sites").select("page").eq("profile_id", id).single();
  if (error) throw new Error(error.message);
  return (data.page as { blocks: PageBlock[] }).blocks.map((block) => ("title" in block ? String(block.title) : block.id));
}

/** The published copy's link titles (manual publishing), or null without one. */
async function releaseTitles(id: string): Promise<string[] | null> {
  const { data, error } = await service().from("site_releases").select("page").eq("profile_id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? (data.page as { blocks: PageBlock[] }).blocks.map((block) => ("title" in block ? String(block.title) : block.id)) : null;
}

const waitingSuggestions = async (id: string) => (await service().from("mcp_suggestions").select("id").eq("profile_id", id)).data?.length ?? 0;

interface Discovery {
  resource: string;
  issuer: string;
  authorize: string;
  token: string;
  register: string;
}

/** What an assistant reads first: the resource's metadata, then its authorization server's. */
async function discover(request: APIRequestContext): Promise<Discovery> {
  const prm = await request.get("/.well-known/oauth-protected-resource/api/mcp");
  expect(prm.status()).toBe(200);
  const resource = (await prm.json()) as { resource: string; authorization_servers: string[]; scopes_supported: string[]; bearer_methods_supported: string[] };
  expect(resource.resource).toMatch(/\/api\/mcp$/);
  expect(resource.scopes_supported).toEqual(["page:read", "page:suggest"]);
  expect(resource.bearer_methods_supported).toEqual(["header"]);
  const issuer = resource.authorization_servers[0] ?? "";
  const asm = await request.get("/.well-known/oauth-authorization-server");
  expect(asm.status()).toBe(200);
  const meta = (await asm.json()) as Record<string, unknown> & { issuer: string; authorization_endpoint: string; token_endpoint: string; registration_endpoint: string };
  expect(meta).toMatchObject({
    issuer,
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    authorization_response_iss_parameter_supported: true,
  });
  // The endpoints are this server's (the paths are asked here, whatever the configured origin).
  const path = (url: string) => new URL(url).pathname;
  return { resource: resource.resource, issuer, authorize: path(meta.authorization_endpoint), token: path(meta.token_endpoint), register: path(meta.registration_endpoint) };
}

interface Connection {
  clientId: string;
  access: string;
  refresh: string;
}

/** Registers a public client with a loopback address (no secret). */
async function register(request: APIRequestContext, found: Discovery, ip: string): Promise<string> {
  const response = await request.post(found.register, {
    headers: { "x-forwarded-for": ip },
    data: { client_name: CLIENT, redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] },
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { client_id: string; client_secret?: string; client_name: string };
  expect(body.client_id).toMatch(/^lkc_/);
  expect(body.client_secret).toBeUndefined();
  return body.client_id;
}

/** The address an assistant opens in the browser (PKCE S256, the resource, German), and where it gets the browser back. */
async function authorizeAddress(page: Page, found: Discovery, clientId: string, challenge: string): Promise<{ state: string; address: string }> {
  await page.route(`${CALLBACK}**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Assistant</title><p>Back in the assistant.</p>" }));
  const state = randomBytes(12).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: "page:read page:suggest",
    resource: found.resource,
    state,
    ui_locales: "de",
  });
  return { state, address: `${found.authorize}?${query.toString()}` };
}

/**
 * The creator's side of connecting: the authorization request (PKCE S256, the resource, German), the consent screen
 * in the signed-in dashboard, Allow or Deny, and the browser back at the assistant's address. Answers the query it
 * arrived with.
 */
async function consent(page: Page, found: Discovery, clientId: string, challenge: string, decision: "allow" | "deny"): Promise<URLSearchParams> {
  const { state, address } = await authorizeAddress(page, found, clientId, challenge);
  await page.goto(address);
  await page.waitForURL(/\/de\/app\/connect\/[A-Za-z0-9_-]{32}$/);
  await expect(page.locator("main h1")).toHaveText(a.consent.title);
  // The name as the app gave it, isolated; where the browser goes back to; the warning that Linkyo did not check it.
  const main = page.locator("main");
  await expect(main.locator("bdi", { hasText: CLIENT })).toBeVisible();
  // The @handle and the address read left to right in any language (an Arabic line keeps "@" and its full stop apart).
  const ltr = () => Promise.all([expect(main.locator('bdi[dir="ltr"]', { hasText: "127.0.0.1:9" })).toHaveText("127.0.0.1:9"), expect(main.locator('bdi[dir="ltr"]', { hasText: /^@/ })).toHaveText(/^@[a-z0-9-]+$/)]);
  await ltr();
  await expect(main).toContainText(a.consent.suggest);
  await expect(main).toContainText(a.consent.never);
  await expect(main).toContainText(a.consent.warning);
  if (decision === "allow") await photograph(page, "consent", async () => {
    await expect(page.locator("main bdi", { hasText: CLIENT })).toBeVisible();
    await ltr();
  });
  await page.getByRole("button", { name: decision === "allow" ? a.consent.allow : a.consent.deny, exact: true }).click();
  await page.waitForURL((url) => url.href.startsWith(CALLBACK));
  const back = new URL(page.url()).searchParams;
  expect(back.get("state")).toBe(state);
  expect(back.get("iss")).toBe(found.issuer);
  return back;
}

/** PKCE: a verifier and its S256 challenge. */
function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

/** Registration, consent and the code exchange: a connected assistant. */
async function connect(page: Page, request: APIRequestContext, ip: string, found: Discovery): Promise<Connection & { code: string; verifier: string }> {
  const clientId = await register(request, found, ip);
  const { verifier, challenge } = pkce();
  const back = await consent(page, found, clientId, challenge, "allow");
  const code = back.get("code") ?? "";
  expect(code).toMatch(/^lkac_/);
  const tokens = await exchange(request, found, ip, { grant_type: "authorization_code", code, redirect_uri: CALLBACK, client_id: clientId, code_verifier: verifier, resource: found.resource });
  expect(tokens.status).toBe(200);
  const body = tokens.body as { access_token: string; refresh_token: string; token_type: string; expires_in: number; scope: string };
  expect(body).toMatchObject({ token_type: "Bearer", scope: "page:read page:suggest" });
  expect(body.expires_in).toBeGreaterThan(3000);
  expect(body.access_token).toMatch(/^lkat_/);
  expect(body.refresh_token).toMatch(/^lkrt_/);
  return { clientId, access: body.access_token, refresh: body.refresh_token, code, verifier };
}

async function exchange(request: APIRequestContext, found: Discovery, ip: string, form: Record<string, string>): Promise<{ status: number; body: Record<string, unknown>; headers: Record<string, string> }> {
  const response = await request.post(found.token, { headers: { "x-forwarded-for": ip }, form });
  return { status: response.status(), body: (await response.json()) as Record<string, unknown>, headers: response.headers() };
}

let rpcId = 0;
/** One JSON-RPC message to the MCP endpoint with the bearer token. */
async function rpc(request: APIRequestContext, token: string, method: string, params?: Record<string, unknown>) {
  rpcId += 1;
  const response = await request.post("/api/mcp", { headers: { ...MCP_HEADERS, Authorization: `Bearer ${token}` }, data: { jsonrpc: "2.0", id: rpcId, method, ...(params ? { params } : {}) } });
  const text = await response.text();
  return { status: response.status(), headers: response.headers(), body: text ? (JSON.parse(text) as { result?: Record<string, unknown>; error?: { code: number; message: string } }) : null };
}

/** A tool call's text and structured answer. */
async function tool(request: APIRequestContext, token: string, name: string, args: Record<string, unknown> = {}) {
  const answer = await rpc(request, token, "tools/call", { name, arguments: args });
  expect(answer.status).toBe(200);
  const result = answer.body?.result as { content: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
  return { text: result.content[0]?.text ?? "", data: result.structuredContent ?? {}, isError: result.isError === true };
}

/** Initialize, the notification, and the tools the assistant sees. */
async function handshake(request: APIRequestContext, token: string): Promise<string[]> {
  const init = await rpc(request, token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1.0.0" } });
  expect(init.status).toBe(200);
  expect(init.body?.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: expect.any(String) as unknown } });
  const note = await request.post("/api/mcp", { headers: { ...MCP_HEADERS, Authorization: `Bearer ${token}` }, data: { jsonrpc: "2.0", method: "notifications/initialized" } });
  expect(note.status()).toBe(202);
  const list = await rpc(request, token, "tools/list");
  expect(list.status).toBe(200);
  return ((list.body?.result?.tools ?? []) as { name: string }[]).map((entry) => entry.name);
}

/** Opens the waiting suggestion from Settings › KI-Assistenten and applies every change in it. */
async function applyFromDashboard(page: Page, label: RegExp, note: string) {
  await page.goto("/de/app/settings/assistants");
  await expect(page.locator("#main h1").first()).toHaveText(a.title);
  // The connection, by the name it gave itself.
  await expect(page.locator("#main").getByRole("button", { name: new RegExp(CLIENT) })).toBeVisible();
  const row = page.locator("#main").getByRole("link", { name: new RegExp(`Vorschlag von\\s*${CLIENT}`) });
  await expect(row).toBeVisible();
  await row.click();
  await page.waitForURL(/\/de\/app\/suggestions\/[0-9a-f-]{36}$/);
  // The screen's own title (the phone preview below carries the creator page's h1 too).
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`Vorschlag von\\s*${CLIENT}`) })).toBeVisible();
  await expect(page.locator("main")).toContainText(a.review.lead);
  await expect(page.locator("main")).toContainText(note);
  await photograph(page, "review", () => expect(page.getByRole("checkbox").first()).toBeVisible());
  const change = page.getByRole("checkbox", { name: label });
  await expect(change).toBeChecked();
  await page.getByRole("button", { name: a.review.apply, exact: true }).click();
  await expect(toasts(page).filter({ hasText: a.review.applied })).toBeVisible();
  await page.waitForURL("**/de/app/editor");
}

test.describe("AI assistants over MCP with real accounts (ADR 0126) @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack with 20261212140000_mcp.sql and LINKYO_MCP=on (E2E_SUPABASE=1).");
  test.use({ reducedMotion: "reduce" });

  test.beforeEach(async ({ page }) => {
    // Nothing asks example.com for a title.
    await page.route("**/api/link-metadata**", (route) => route.fulfill({ json: {} }));
  });

  test("connect, read, suggest: the suggestion waits in the dashboard and is live only once applied @real", async ({ page, request, ip }) => {
    // A dashboard save keeps the public page's one-minute cache window (features/creator/revalidate.ts).
    test.setTimeout(180_000);
    const account = await creator("mcp-live");
    const found = await discover(request);

    // Without a token: the challenge names the metadata. A browser's session cookie opens nothing.
    const bare = await request.post("/api/mcp", { headers: MCP_HEADERS, data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    expect(bare.status()).toBe(401);
    expect(bare.headers()["www-authenticate"]).toContain(`resource_metadata="${found.issuer}/.well-known/oauth-protected-resource/api/mcp"`);
    await signIn(page, account.email, "/de/app");
    await page.waitForURL("**/de/app");
    const withCookie = await page.request.post("/api/mcp", { headers: MCP_HEADERS, data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    expect(withCookie.status()).toBe(401);

    // Visitors see the page as it is.
    const before = await visitor(request, account.username);
    expect(before).toContain("Shop");
    expect(before).not.toContain("Neuer Shop");

    const connection = await connect(page, request, ip, found);
    // Only hashes are stored: of the tokens and of the code (used once).
    const { data: grants } = await service().from("mcp_grants").select("id, client_name, scopes, revoked_at").eq("profile_id", account.id);
    expect(grants).toHaveLength(1);
    expect(grants?.[0]).toMatchObject({ client_name: CLIENT, scopes: ["page:read", "page:suggest"], revoked_at: null });
    const { data: tokens } = await service().from("mcp_tokens").select("*").eq("grant_id", grants?.[0]?.id ?? "");
    const stored = JSON.stringify(tokens);
    expect(stored).not.toContain(connection.access);
    expect(stored).not.toContain(connection.refresh);
    expect(stored).toContain(sha256(connection.access));
    const { data: codes } = await service().from("mcp_codes").select("code_hash, used_at").eq("code_hash", sha256(connection.code));
    expect(codes?.[0]?.used_at).not.toBeNull();

    const names = await handshake(request, connection.access);
    expect(names).toEqual(
      expect.arrayContaining([
        "get_page",
        "list_block_types",
        "get_stats_summary",
        "propose_page",
        "propose_add_block",
        "propose_update_block",
        "propose_remove_block",
        "propose_reorder_blocks",
        "propose_profile",
        "propose_theme",
      ]),
    );
    expect(names.some((name) => /publish|apply/.test(name))).toBe(false);

    // A page in a browser elsewhere may not use the token (DNS rebinding).
    const foreign = await request.post("/api/mcp", { headers: { ...MCP_HEADERS, Authorization: `Bearer ${connection.access}`, Origin: "https://evil.example" }, data: { jsonrpc: "2.0", id: 9, method: "tools/list" } });
    expect(foreign.status()).toBe(403);

    // The page as the assistant reads it: no e-mail address, no phone number.
    const read = await tool(request, connection.access, "get_page");
    expect(read.isError).toBe(false);
    const everything = `${read.text}${JSON.stringify(read.data)}`;
    expect(everything).not.toContain(MAIL);
    expect(everything).not.toContain(PHONE);
    expect(everything).toContain("[E-Mail]");
    expect(everything).toContain("[Telefon]");
    expect(everything).toContain("l-shop");

    // The suggestion: saved, not live, with the address where the creator reviews it.
    const proposed = await tool(request, connection.access, "propose_update_block", { id: "l-shop", changes: { title: "Neuer Shop" } });
    expect(proposed.isError).toBe(false);
    const sentence = proposed.text.split("\n\n")[0] ?? "";
    const id = (proposed.data.suggestion as { id: string }).id;
    expect(sentence).toBe(`Saved as a suggestion. Open ${found.issuer}/app/suggestions/${id} to review and apply it; nothing is live yet.`);
    expect(proposed.data).toMatchObject({ status: "suggested", live: false });
    expect(await titles(account.id)).toEqual(["Shop", "Merch"]);
    const meanwhile = await visitor(request, account.username);
    expect(meanwhile).toContain("Shop");
    expect(meanwhile).not.toContain("Neuer Shop");

    // The creator applies it: the working copy changes at once, the public page within its cache minute (manual
    // publishing off; a save drops no cached page, as any edit).
    await applyFromDashboard(page, /Shop/, a.review.liveNote);
    await expect.poll(() => titles(account.id), { timeout: 15_000 }).toEqual(["Neuer Shop", "Merch"]);
    await expect.poll(() => visitor(request, account.username), { timeout: 100_000, intervals: [3_000] }).toContain("Neuer Shop");
    expect(await waitingSuggestions(account.id)).toBe(0);

    // The code a second time: refused, and the tokens it gave are gone (RFC 6749 4.1.2).
    const again = await exchange(request, found, ip, { grant_type: "authorization_code", code: connection.code, redirect_uri: CALLBACK, client_id: connection.clientId, code_verifier: connection.verifier, resource: found.resource });
    expect(again.status).toBe(400);
    expect(again.body.error).toBe("invalid_grant");
    expect((await rpc(request, connection.access, "tools/list")).status).toBe(401);
  });

  test("with manual publishing an applied suggestion waits for Veröffentlichen @real", async ({ page, request, ip }) => {
    const account = await creator("mcp-manual");
    await seedRelease(account.id);
    const found = await discover(request);
    await signIn(page, account.email, "/de/app");
    await page.waitForURL("**/de/app");
    const connection = await connect(page, request, ip, found);
    await handshake(request, connection.access);

    const added = await tool(request, connection.access, "propose_add_block", { block: { type: "link", title: "Vom Assistenten", url: "https://example.com/neu" }, position: "start" });
    expect(added.isError).toBe(false);
    expect(added.text).toMatch(/^Saved as a suggestion\. Open \S+\/app\/suggestions\/[0-9a-f-]{36} to review and apply it; nothing is live yet\./);

    await applyFromDashboard(page, /Vom Assistenten/, a.review.manualNote);
    // Saved in the working copy, not published.
    await expect.poll(() => titles(account.id), { timeout: 15_000 }).toEqual(["Vom Assistenten", "Shop", "Merch"]);
    expect(await releaseTitles(account.id)).toEqual(["Shop", "Merch"]);
    expect(await visitor(request, account.username)).not.toContain("Vom Assistenten");

    // Published by the creator: now visitors see it.
    await page.locator("[data-app-toolbar]").getByRole("button", { name: p.buttonLong, exact: true }).click();
    const sheet = page.getByRole("dialog").filter({ has: page.locator("[data-publish-sheet]") });
    await expect(sheet).toBeVisible();
    await visibleButton(sheet, p.sheet.confirm).click();
    await expect(toasts(page).filter({ hasText: p.toast.published.title })).toBeVisible();
    expect(await releaseTitles(account.id)).toEqual(["Vom Assistenten", "Shop", "Merch"]);
    expect(await visitor(request, account.username)).toContain("Vom Assistenten");
  });

  test("refresh tokens rotate, a reused one ends the connection; Trennen ends it at once; Ablehnen sends access_denied @real", async ({ page, request, ip }) => {
    const account = await creator("mcp-revoke");
    const found = await discover(request);
    await signIn(page, account.email, "/de/app");
    await page.waitForURL("**/de/app");

    // Rotation: a new pair; the old refresh token a second time ends the whole connection.
    const first = await connect(page, request, ip, found);
    const rotated = await exchange(request, found, ip, { grant_type: "refresh_token", refresh_token: first.refresh, client_id: first.clientId });
    expect(rotated.status).toBe(200);
    const next = rotated.body as { access_token: string; refresh_token: string };
    expect(next.refresh_token).not.toBe(first.refresh);
    expect((await rpc(request, next.access_token, "tools/list")).status).toBe(200);
    const reused = await exchange(request, found, ip, { grant_type: "refresh_token", refresh_token: first.refresh, client_id: first.clientId });
    expect(reused.status).toBe(400);
    expect(reused.body.error).toBe("invalid_grant");
    expect((await rpc(request, next.access_token, "tools/list")).status).toBe(401);
    expect((await exchange(request, found, ip, { grant_type: "refresh_token", refresh_token: next.refresh_token, client_id: first.clientId })).status).toBe(400);

    // Connected again, then ended in Settings › KI-Assistenten after a question.
    const second = await connect(page, request, ip, found);
    expect((await rpc(request, second.access, "tools/list")).status).toBe(200);
    await page.goto("/de/app/settings/assistants");
    await expect(page.locator("#main h1").first()).toHaveText(a.title);
    await page.locator("#main").getByRole("button", { name: new RegExp(CLIENT) }).click();
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText(a.confirm.body);
    await question.getByRole("button", { name: a.confirm.confirm, exact: true }).click();
    await expect(toasts(page).filter({ hasText: CLIENT })).toBeVisible();
    await expect(page.locator("#main")).toContainText(a.connections.empty);
    const ended = await rpc(request, second.access, "tools/list");
    expect(ended.status).toBe(401);
    expect(ended.headers["www-authenticate"]).toContain('error="invalid_token"');
    expect((await exchange(request, found, ip, { grant_type: "refresh_token", refresh_token: second.refresh, client_id: second.clientId })).status).toBe(400);

    // Denied: the assistant hears access_denied, and nothing is connected.
    const clientId = await register(request, found, ip);
    const back = await consent(page, found, clientId, pkce().challenge, "deny");
    expect(back.get("error")).toBe("access_denied");
    expect(back.get("code")).toBeNull();
    const { data: live } = await service().from("mcp_grants").select("id").eq("profile_id", account.id).is("revoked_at", null);
    expect(live).toHaveLength(0);
  });

  test("someone without an account: from the assistant to the sign-up, Pro on the way, a whole page as one suggestion, public only after the address @real", async ({ page, request, ip }) => {
    test.setTimeout(180_000);
    const found = await discover(request);
    const clientId = await register(request, found, ip);
    const { verifier, challenge } = pkce();
    const { address, state } = await authorizeAddress(page, found, clientId, challenge);
    const { email } = uniqueName("mcp-new");
    await clearMail(page, email);

    // Signed out: the sign-up, which says what comes next and keeps the way back, on the way over to "Anmelden" too.
    await page.goto(address);
    await page.waitForURL(/\/de\/signup\?next=%2Fapp%2Fconnect%2F[\w-]{32}$/);
    const id = /connect%2F([\w-]{32})$/.exec(page.url())?.[1] ?? "";
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(de.auth.signup.connectTitle);
    await expect(page.getByText(de.auth.signup.connectLead)).toBeVisible();
    await photograph(page, "signup", () => expect(page.locator("#signup-email")).toBeVisible());
    await page.getByRole("link", { name: de.auth.signup.login, exact: true }).click();
    await page.waitForURL(new RegExp(`/de/login\\?next=%2Fapp%2Fconnect%2F${id}$`));
    await page.getByRole("link", { name: de.auth.login.signup, exact: true }).click();
    await page.waitForURL(new RegExp(`/de/signup\\?next=%2Fapp%2Fconnect%2F${id}$`));
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(email);
    await page.locator("form button[type=submit]").click();
    await page.getByLabel(de.auth.fields.code).fill((await mail(page, email)).code);

    // Straight to the request, before the welcome flow. Without Pro there is nothing to allow; the checkout knows the way back.
    await page.waitForURL(new RegExp(`/de/app/connect/${id}$`));
    const main = page.locator("main");
    await expect(main).toContainText(a.consent.pro.title);
    await expect(main).toContainText(a.consent.pro.body);
    await expect(page.getByRole("button", { name: a.consent.allow, exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: a.consent.cancel, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: a.consent.pro.cta, exact: true })).toHaveAttribute("href", `/de/checkout/pro?connect=${id}`);
    await photograph(page, "needsPro", () => expect(page.locator("[data-needs-pro]")).toBeVisible());
    const { data: users } = await service().auth.admin.listUsers({ perPage: 1000 });
    const account = users.users.find((user) => user.email === email)?.id ?? "";
    expect(account).not.toBe("");

    // The checkout's last page leads back; the payment is confirmed a moment later, and the screen notices by itself.
    await page.goto(`/de/checkout/done?session_id=cs_test_${id}&product=pro&connect=${id}`);
    await page.getByRole("link", { name: de.checkout.connect.cta, exact: true }).click();
    await page.waitForURL(new RegExp(`/de/app/connect/${id}\\?paid=1$`));
    await expect(main).toContainText(a.consent.pro.waitingTitle);
    await grantPro(account);
    await page.getByRole("button", { name: a.consent.allow, exact: true }).click({ timeout: 20_000 });
    await page.waitForURL((url) => url.href.startsWith(CALLBACK));
    const back = new URL(page.url()).searchParams;
    expect(back.get("state")).toBe(state);
    const tokens = await exchange(request, found, ip, { grant_type: "authorization_code", code: back.get("code") ?? "", redirect_uri: CALLBACK, client_id: clientId, code_verifier: verifier, resource: found.resource });
    expect(tokens.status).toBe(200);
    const access = tokens.body.access_token as string;
    await handshake(request, access);

    // The assistant hears that the account is new, asks, and sends the whole page in one call.
    const read = await tool(request, access, "get_page");
    expect(read.data.setUp).toBe(false);
    expect(read.text).toContain("propose_page");
    const proposed = await tool(request, access, "propose_page", {
      profile: { displayName: "Paula Beispiel", tagline: "Keramik aus Leipzig", bio: "Ich drehe Vasen und Schalen." },
      theme: { template: "mono" },
      blocks: [
        { type: "link", title: "Onlineshop", url: "https://example.com/shop" },
        { type: "contact", title: "Schreib mir", primary: { label: "E-Mail", url: `mailto:${MAIL}` } },
      ],
    });
    expect(proposed.isError, proposed.text).toBe(false);
    expect(await titles(account)).toEqual([]);

    // The review opens before the welcome flow too; applying leads to its last step, and only then is the page public.
    const { reviewUrl } = proposed.data.suggestion as { reviewUrl: string };
    // The address has no language of its own (the site picks the visitor's); here the German page is asked for.
    expect(new URL(reviewUrl).pathname).toMatch(/^\/app\/suggestions\/[0-9a-f-]{36}$/);
    await page.goto(`/de${new URL(reviewUrl).pathname}`);
    await expect(main).toContainText(a.review.newNote);
    await expect(page.getByRole("checkbox")).toHaveCount(4);
    await photograph(page, "reviewNew", () => expect(page.getByRole("checkbox").first()).toBeVisible());
    await page.getByRole("button", { name: a.review.apply, exact: true }).click();
    await page.waitForURL("**/de/app/welcome?from=ai");
    await expect(page.getByText(de.app.welcome.fromAi.lead)).toBeVisible();
    const chosen = uniqueName("paula").username;
    await page.locator("#welcome-address").fill(chosen);
    await expect(page.getByText(chosen).first()).toBeVisible();
    expect((await service().rpc("public_page", { handle: chosen })).data).toBeNull();
    await page.getByRole("button", { name: de.app.welcome.fromAi.finish }).click();
    await page.waitForURL(/\/de\/app$/);
    await expect.poll(async () => (await service().rpc("public_page", { handle: chosen })).data !== null, { timeout: 15_000 }).toBe(true);
    expect(await titles(account)).toEqual(["Onlineshop", "Schreib mir"]);
    expect(await visitor(request, chosen)).toContain("Keramik aus Leipzig");

    // Pro ends: the connection stays, the assistant gets nothing, and Settings says so. With Pro it goes on.
    await service().from("entitlements").update({ status: "canceled" }).eq("profile_id", account);
    const refused = await tool(request, access, "get_page");
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("part of Linkyo Pro");
    expect(JSON.stringify(refused)).not.toContain("Paula");
    await page.goto("/de/app/settings/assistants");
    await expect(page.locator("#main")).toContainText(a.pro.title);
    await expect(page.locator("#main")).toContainText(a.pro.paused);
    await expect(page.locator("#main").getByRole("button", { name: new RegExp(CLIENT) })).toBeVisible();
    await photograph(page, "paused", () => expect(page.locator("#main").getByRole("link", { name: /Plan|خطتك/ }).first()).toBeVisible());
    await service().from("entitlements").update({ status: "active" }).eq("profile_id", account);
    expect((await tool(request, access, "get_page")).data.setUp).toBe(true);
  });

  test("the Datenschutz names the feature in a build with it @real", async ({ page }) => {
    await page.goto("/de/datenschutz");
    await expect(page.locator("#ki-assistenten"), "build with LINKYO_MCP=on").toHaveCount(1);
    await expect(page.locator("main")).toContainText("Model Context Protocol (MCP)");
  });
});
