import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Store from "@/features/mcp/server/store";
import type * as User from "@/lib/server/user";

/**
 * The MCP endpoint and our OAuth endpoints over HTTP (ADR 0126), with the database faked: the switch (404 off, 503 in
 * the demo), discovery (RFC 9728, RFC 8414), the 401 challenge, bearer tokens only, Origin validation, one message per
 * request, JSON or one server-sent event; registration of public clients; the token endpoint's PKCE, resource and
 * client checks; and the consent screen's same-site check and nonce.
 */

const state = vi.hoisted(() => {
  const grant: { ok: boolean; scopes?: string[] } = { ok: true, scopes: ["page:read", "page:suggest"] };
  return {
    accounts: true,
    access: null as Store.McpAccess | null,
    exchanged: [] as Record<string, unknown>[],
    refreshed: [] as Record<string, unknown>[],
    registered: [] as unknown[],
    grant,
    decided: [] as unknown[],
    pro: true,
    user: { id: "profile-1" },
  };
});

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.accounts;
  },
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
}));

vi.mock("@/features/mcp/server/store", () => ({
  dbStore: {
    site: () => Promise.resolve({ page: { profile: { username: "mira-hahn", displayName: "Mira", bio: "", avatar: { src: "no-image", alt: "" }, verified: false, locale: "de" }, blocks: [] }, theme: {}, updatedAt: "", release: null, onboarded: true }),
    suggestion: () => Promise.resolve(null),
    saveSuggestion: () => Promise.resolve({ id: "4f9c1b2e-0d3a-4c5b-8e6f-7a8b9c0d1e2f", revision: 1 }),
    take: () => Promise.resolve(true),
    stats: () => Promise.resolve([]),
  },
  accessFor: (hash: string, resource: string) => Promise.resolve(state.access && hash.length === 64 && resource === "https://linkyo.test/api/mcp" ? state.access : null),
  exchangeCode: (args: Record<string, unknown>) => {
    state.exchanged.push(args);
    return Promise.resolve(state.grant);
  },
  refreshTokens: (args: Record<string, unknown>) => {
    state.refreshed.push(args);
    return Promise.resolve(state.grant);
  },
  registerClient: (clientId: string, registration: unknown) => {
    state.registered.push({ clientId, registration });
    return Promise.resolve("2026-12-12T10:00:00+00:00");
  },
  findClient: () => Promise.resolve({ redirectUris: ["https://assistant.example/callback"] }),
  createRequest: () => Promise.resolve("R".repeat(32)),
  openRequest: () => Promise.resolve({ clientName: "Claude", redirectUri: "https://assistant.example/callback", scopes: ["page:read", "page:suggest"], connected: false, pro: state.pro }),
  decideRequest: (...args: unknown[]) => {
    // As the database does: an "allow" without Pro decides nothing (20270105100000_mcp_pro.sql).
    if (args[4] === true && !state.pro) return Promise.resolve("notPro");
    state.decided.push(args);
    return Promise.resolve({ redirectUri: "https://assistant.example/callback", state: "st-1" });
  },
  revokeToken: () => Promise.resolve(),
}));

// The authorize route's error page in the visitor's language, from the real messages.
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const files = { de: (await import("@/messages/de.json")).default, en: (await import("@/messages/en.json")).default, ar: (await import("@/messages/ar.json")).default };
  return {
    getTranslations: ({ locale, namespace }: { locale: keyof typeof files; namespace: string }) => Promise.resolve(createTranslator({ locale, messages: files[locale], namespace: namespace as never })),
  };
});

vi.mock("@/lib/server/user", async (importOriginal) => ({
  ...(await importOriginal<typeof User>()),
  requireUser: (request: Request) =>
    Promise.resolve(request.headers.get("authorization")?.startsWith("Bearer ey") ? { user: state.user, db: {} } : Response.json({ ok: false, error: "unauthorized" }, { status: 401 })),
}));

const SITE = "https://linkyo.test";
const MCP = `${SITE}/api/mcp`;
const ACCESS: Store.McpAccess = { grantId: "grant-1", profileId: "profile-1", scopes: ["page:read", "page:suggest"], clientName: "Claude", pro: true };
const TOKEN = `lkat_${"a".repeat(43)}`;

beforeEach(() => {
  vi.stubEnv("LINKYO_MCP", "on");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
  state.accounts = true;
  state.access = ACCESS;
  state.exchanged = [];
  state.refreshed = [];
  state.registered = [];
  state.decided = [];
  state.pro = true;
  state.grant = { ok: true, scopes: ["page:read", "page:suggest"] };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const rpc = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(MCP, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${TOKEN}`, ...headers }, body: JSON.stringify(body) });

describe("the switch", () => {
  it("answers 404 everywhere while LINKYO_MCP is not on, and 503 in the demo", async () => {
    const mcp = await import("./route");
    const metadata = await import("../../.well-known/oauth-protected-resource/api/mcp/route");
    vi.stubEnv("LINKYO_MCP", "");
    expect((await mcp.POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }))).status).toBe(404);
    expect(mcp.GET().status).toBe(404);
    expect(metadata.GET(new Request(`${SITE}/.well-known/oauth-protected-resource/api/mcp`)).status).toBe(404);
    vi.stubEnv("LINKYO_MCP", "on");
    state.accounts = false;
    const demo = await mcp.POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }));
    expect(demo.status).toBe(503);
    expect(await demo.json()).toMatchObject({ error: "temporarily_unavailable", error_description: expect.stringContaining("real Linkyo account") as unknown });
  });
});

describe("discovery", () => {
  it("names the resource, our authorization server, PKCE S256 and public clients only", async () => {
    const resource = (await (await import("../../.well-known/oauth-protected-resource/api/mcp/route")).GET(new Request(`${SITE}/.well-known/oauth-protected-resource/api/mcp`)).json()) as Record<string, unknown>;
    expect(resource).toMatchObject({ resource: MCP, authorization_servers: [SITE], scopes_supported: ["page:read", "page:suggest"], bearer_methods_supported: ["header"] });
    const root = (await (await import("../../.well-known/oauth-protected-resource/route")).GET(new Request(`${SITE}/.well-known/oauth-protected-resource`)).json()) as Record<string, unknown>;
    expect(root).toEqual(resource);
    const server = (await (await import("../../.well-known/oauth-authorization-server/route")).GET(new Request(`${SITE}/.well-known/oauth-authorization-server`)).json()) as Record<string, unknown>;
    expect(server).toMatchObject({
      issuer: SITE,
      authorization_endpoint: `${SITE}/api/mcp/oauth/authorize`,
      token_endpoint: `${SITE}/api/mcp/oauth/token`,
      registration_endpoint: `${SITE}/api/mcp/oauth/register`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      authorization_response_iss_parameter_supported: true,
    });
  });
});

describe("the MCP endpoint", () => {
  it("challenges a request without a token, or with an unknown one, and names the resource metadata", async () => {
    const { POST } = await import("./route");
    const none = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { authorization: "" }));
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${SITE}/.well-known/oauth-protected-resource/api/mcp", scope="page:read page:suggest"`);
    state.access = null;
    const unknown = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }));
    expect(unknown.status).toBe(401);
    expect(unknown.headers.get("www-authenticate")).toContain('error="invalid_token"');
    // A session cookie opens nothing: only a bearer token from our authorization server does.
    const cookie = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { authorization: "", cookie: "sb-access-token=ey.x.y" }));
    expect(cookie.status).toBe(401);
  });

  it("refuses a browser page from elsewhere (DNS rebinding) and allows the assistants' web apps with CORS", async () => {
    const { POST, OPTIONS } = await import("./route");
    expect((await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { origin: "https://evil.example" }))).status).toBe(403);
    const claude = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { origin: "https://claude.ai" }));
    expect(claude.status).toBe(200);
    expect(claude.headers.get("access-control-allow-origin")).toBe("https://claude.ai");
    expect(claude.headers.get("access-control-allow-credentials")).toBeNull();
    const preflight = OPTIONS(new Request(MCP, { method: "OPTIONS", headers: { origin: "https://chatgpt.com" } }));
    expect(preflight.headers.get("access-control-allow-headers")).toContain("Authorization");
    expect(OPTIONS(new Request(MCP, { method: "OPTIONS", headers: { origin: "https://evil.example" } })).headers.get("access-control-allow-origin")).toBeNull();
  });

  it("answers one JSON-RPC message as JSON, or as one event to a client that takes only events", async () => {
    const { POST } = await import("./route");
    const init = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }));
    expect(init.headers.get("cache-control")).toBe("no-store");
    expect(await init.json()).toMatchObject({ id: 1, result: { protocolVersion: "2025-06-18", serverInfo: { name: "linkyo" } } });
    const events = await POST(rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { accept: "text/event-stream" }));
    expect(events.headers.get("content-type")).toContain("text/event-stream");
    expect(await events.text()).toMatch(/^event: message\ndata: \{"jsonrpc":"2.0","id":2,"result":\{"tools":\[/);
    const notification = await POST(rpc({ jsonrpc: "2.0", method: "notifications/initialized" }));
    expect(notification.status).toBe(202);
    const call = (await (await POST(rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "propose_profile", arguments: { tagline: "Keramik" } } }))).json()) as { result: { content: { text: string }[] } };
    expect(call.result.content[0]?.text).toMatch(/^Saved as a suggestion\. Open https:\/\/linkyo\.test\/app\/suggestions\/4f9c1b2e-0d3a-4c5b-8e6f-7a8b9c0d1e2f to review and apply it; nothing is live yet\./);
  });

  it("refuses batches, other content types, unknown protocol versions, broken JSON and large bodies", async () => {
    const { POST, GET } = await import("./route");
    expect((await POST(rpc([{ jsonrpc: "2.0", id: 1, method: "ping" }]))).status).toBe(400);
    expect((await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { "content-type": "text/plain" }))).status).toBe(415);
    expect((await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { "mcp-protocol-version": "2023-01-01" }))).status).toBe(400);
    expect((await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { "mcp-protocol-version": "2025-11-25" }))).status).toBe(200);
    const broken = new Request(MCP, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: "{" });
    expect(await (await POST(broken)).json()).toMatchObject({ error: { code: -32700 } });
    expect((await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping", params: { pad: "x".repeat(70 * 1024) } }))).status).toBe(413);
    const get = GET();
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
  });
});

describe("registration", () => {
  it("registers a public client and answers 201 without a secret", async () => {
    const { POST } = await import("./oauth/register/route");
    const response = await POST(new Request(`${SITE}/api/mcp/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] }) }));
    expect(response.status).toBe(201);
    const body = (await response.json()) as Record<string, string>;
    expect(body).toMatchObject({ client_id: expect.stringMatching(/^lkc_/) as unknown, client_name: "Claude", token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] });
    expect(body).not.toHaveProperty("client_secret");
    const refused = await POST(new Request(`${SITE}/api/mcp/oauth/register`, { method: "POST", body: JSON.stringify({ redirect_uris: ["https://a.example/cb"], token_endpoint_auth_method: "client_secret_post" }) }));
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: "invalid_client_metadata" });
  });
});

describe("the token endpoint", () => {
  const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const token = (fields: Record<string, string>, headers: Record<string, string> = {}) =>
    new Request(`${SITE}/api/mcp/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(fields).toString() });
  const code = { grant_type: "authorization_code", client_id: "lkc_x", code: "lkac_code", redirect_uri: "https://assistant.example/callback", code_verifier: VERIFIER, resource: MCP };

  it("exchanges a code with its PKCE verifier for tokens bound to our endpoint; only hashes reach the database", async () => {
    const { POST } = await import("./oauth/token/route");
    const response = await POST(token(code));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as Record<string, string>;
    expect(body).toMatchObject({ token_type: "Bearer", expires_in: 3600, access_token: expect.stringMatching(/^lkat_/) as unknown, refresh_token: expect.stringMatching(/^lkrt_/) as unknown, scope: "page:read page:suggest" });
    expect(state.exchanged[0]).toMatchObject({ clientId: "lkc_x", redirectUri: code.redirect_uri, challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", resource: MCP, accessSeconds: 3600, refreshSeconds: 2592000 });
    const stored = JSON.stringify(state.exchanged);
    for (const secret of ["lkac_code", body.access_token, body.refresh_token, VERIFIER]) expect(stored).not.toContain(secret);
  });

  it("refuses a missing or malformed verifier, another resource, a client secret and a code the database refuses", async () => {
    const { POST } = await import("./oauth/token/route");
    expect(await (await POST(token({ ...code, code_verifier: "" }))).json()).toMatchObject({ error: "invalid_grant" });
    expect(await (await POST(token({ ...code, code_verifier: "short" }))).json()).toMatchObject({ error: "invalid_grant" });
    expect(await (await POST(token({ ...code, resource: "https://other.example/mcp" }))).json()).toMatchObject({ error: "invalid_target" });
    expect((await POST(token({ ...code, client_secret: "s" }))).status).toBe(401);
    expect((await POST(token(code, { authorization: "Basic eDp5" }))).status).toBe(401);
    expect(await (await POST(token({ ...code, grant_type: "client_credentials" }))).json()).toMatchObject({ error: "unsupported_grant_type" });
    // A parameter twice is malformed.
    const twice = new Request(`${SITE}/api/mcp/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `${new URLSearchParams(code).toString()}&code=other` });
    expect(await (await POST(twice)).json()).toMatchObject({ error: "invalid_request" });
    // Used, expired, for another client or address: the database says no.
    state.grant = { ok: false };
    expect(await (await POST(token(code))).json()).toMatchObject({ error: "invalid_grant" });
    expect(state.exchanged).toHaveLength(1);
  });

  it("rotates a refresh token: the old one's hash in, a new pair out", async () => {
    const { POST } = await import("./oauth/token/route");
    const response = await POST(token({ grant_type: "refresh_token", client_id: "lkc_x", refresh_token: `lkrt_${"r".repeat(43)}` }));
    const body = (await response.json()) as Record<string, string>;
    expect(body.refresh_token).toMatch(/^lkrt_/);
    expect(state.refreshed[0]).toMatchObject({ clientId: "lkc_x", resource: MCP, refreshHash: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown });
    expect(JSON.stringify(state.refreshed)).not.toContain("lkrt_");
  });
});

describe("the authorization endpoint", () => {
  it("sends a valid request to the consent screen and never redirects to an address the client did not register", async () => {
    const { GET } = await import("./oauth/authorize/route");
    const query = new URLSearchParams({ client_id: "lkc_x", response_type: "code", redirect_uri: "https://assistant.example/callback", code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", code_challenge_method: "S256", resource: MCP, state: "st", ui_locales: "ar" });
    const ok = await GET(new Request(`${SITE}/api/mcp/oauth/authorize?${query.toString()}`));
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe(`${SITE}/ar/app/connect/${"R".repeat(32)}`);
    query.set("redirect_uri", "https://evil.example/callback");
    const bad = await GET(new Request(`${SITE}/api/mcp/oauth/authorize?${query.toString()}`));
    expect(bad.status).toBe(400);
    expect(bad.headers.get("location")).toBeNull();
    expect(bad.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    const page = await bad.text();
    expect(page).toContain('<html lang="ar" dir="rtl">');
    expect(page).toContain("<h1>تعذّر الربط</h1>");
    query.set("redirect_uri", "https://assistant.example/callback");
    query.set("code_challenge_method", "plain");
    const plain = await GET(new Request(`${SITE}/api/mcp/oauth/authorize?${query.toString()}`));
    expect(new URL(plain.headers.get("location") ?? "").searchParams.get("error")).toBe("invalid_request");
    expect(new URL(plain.headers.get("location") ?? "").searchParams.get("iss")).toBe(SITE);
  });
});

describe("the consent calls", () => {
  const ID = "R".repeat(32);
  const params = { params: Promise.resolve({ id: ID }) };
  const session = `ey${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ session_id: "sess-1" })).toString("base64url")}.sig`;

  it("hand the signed-in screen a nonce bound to its session, and answer with the assistant's address and a code", async () => {
    const { GET, POST } = await import("./consent/[id]/route");
    const opened = await GET(new Request(`${SITE}/api/mcp/consent/${ID}`, { headers: { authorization: `Bearer ${session}` } }), params);
    const body = (await opened.json()) as { nonce: string };
    expect(body).toMatchObject({ ok: true, clientName: "Claude", redirectHost: "assistant.example", connected: false, pro: true, nonce: expect.any(String) as unknown });
    const decide = (headers: Record<string, string>) =>
      POST(new Request(`${SITE}/api/mcp/consent/${ID}`, { method: "POST", headers: { authorization: `Bearer ${session}`, "content-type": "application/json", ...headers }, body: JSON.stringify({ decision: "allow", nonce: body.nonce }) }), params);
    // From another site, or without an Origin: refused before anything is decided.
    expect((await decide({ origin: "https://evil.example", "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await decide({ origin: SITE, "sec-fetch-site": "same-site" })).status).toBe(403);
    expect((await decide({})).status).toBe(403);
    expect(state.decided).toEqual([]);
    const allowed = (await (await decide({ origin: SITE, "sec-fetch-site": "same-origin" })).json()) as { redirect: string };
    const redirect = new URL(allowed.redirect);
    expect(redirect.origin + redirect.pathname).toBe("https://assistant.example/callback");
    expect(redirect.searchParams.get("code")).toMatch(/^lkac_/);
    expect(redirect.searchParams.get("state")).toBe("st-1");
    expect(redirect.searchParams.get("iss")).toBe(SITE);
    // The session the nonce was bound to, and only hashes of the nonce and the code.
    const [id, account, sessionId, nonceHash, allow, codeHash] = state.decided[0] as unknown[];
    expect([id, account, sessionId, allow]).toEqual([ID, "profile-1", "sess-1", true]);
    expect(nonceHash).toMatch(/^[0-9a-f]{64}$/);
    expect(codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(state.decided)).not.toContain(body.nonce);
  });

  it("say when the account has no Pro, refuse its allow and let it cancel (ADR 0144)", async () => {
    state.pro = false;
    const { GET, POST } = await import("./consent/[id]/route");
    const opened = (await (await GET(new Request(`${SITE}/api/mcp/consent/${ID}`, { headers: { authorization: `Bearer ${session}` } }), params)).json()) as { pro: boolean; nonce: string };
    expect(opened.pro).toBe(false);
    const decide = (decision: string) =>
      POST(new Request(`${SITE}/api/mcp/consent/${ID}`, { method: "POST", headers: { authorization: `Bearer ${session}`, "content-type": "application/json", origin: SITE, "sec-fetch-site": "same-origin" }, body: JSON.stringify({ decision, nonce: opened.nonce }) }), params);
    const refused = await decide("allow");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ ok: false, error: "notPro" });
    expect(state.decided).toEqual([]);
    const denied = (await (await decide("deny")).json()) as { redirect: string };
    expect(new URL(denied.redirect).searchParams.get("error")).toBe("access_denied");
  });

  it("need the creator signed in", async () => {
    const { GET } = await import("./consent/[id]/route");
    expect((await GET(new Request(`${SITE}/api/mcp/consent/${ID}`), params)).status).toBe(401);
  });
});
