import { describe, expect, it } from "vitest";

import { cleanClientName, newAccessToken, newClientId, newCode, newRefreshToken, readAuthorize, readRegistration, readScopes, redirectAllowed, redirectWith, s256, sha256Hex, VERIFIER } from "./oauth";

/**
 * Our OAuth 2.1 authorization server's pure parts (ADR 0126): registration of public clients only (RFC 7591), PKCE
 * with S256 only (RFC 7636), the resource indicator (RFC 8707) against our one MCP endpoint, exact redirect addresses,
 * and minimal scopes. Code reuse, expiry, refresh rotation and revocation live in SQL (supabase/tests/mcp.test.sql)
 * and in the token route's test.
 */

const RESOURCE = "https://linkyo.test/api/mcp";
const CLIENT = { redirectUris: ["https://assistant.example/callback", "http://127.0.0.1:33418/cb"] };
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

const authorize = (params: Record<string, string | string[]>, client: { redirectUris: readonly string[] } | null = CLIENT) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ client_id: "lkc_x", response_type: "code", redirect_uri: CLIENT.redirectUris[0] ?? "", code_challenge: CHALLENGE, code_challenge_method: "S256", resource: RESOURCE, ...params })) {
    for (const item of typeof value === "string" ? [value] : value) query.append(key, item);
  }
  return readAuthorize(query, client, RESOURCE);
};

describe("PKCE", () => {
  it("computes S256 as RFC 7636 appendix B does", () => {
    expect(s256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(CHALLENGE);
    expect(VERIFIER.test("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(true);
    // Too short, or with characters outside the unreserved set.
    expect(VERIFIER.test("short")).toBe(false);
    expect(VERIFIER.test(`${"a".repeat(42)}+`)).toBe(false);
  });

  it("requires a challenge with S256; plain and none are refused at the client's address", () => {
    for (const params of [{ code_challenge_method: "plain" }, { code_challenge: "" }, { code_challenge: "too-short" }]) {
      expect(authorize(params)).toMatchObject({ kind: "redirect", error: "invalid_request" });
    }
  });
});

describe("tokens and codes", () => {
  it("are long, random and recognisable, and only their hashes are stored", () => {
    expect(newAccessToken()).toMatch(/^lkat_[A-Za-z0-9_-]{43}$/);
    expect(newRefreshToken()).toMatch(/^lkrt_[A-Za-z0-9_-]{43}$/);
    expect(newCode()).toMatch(/^lkac_[A-Za-z0-9_-]{43}$/);
    expect(newClientId()).toMatch(/^lkc_[A-Za-z0-9_-]{32}$/);
    expect(newAccessToken()).not.toBe(newAccessToken());
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("registration (RFC 7591, public clients only)", () => {
  it("accepts https and loopback addresses and names the client as it named itself, cleaned", () => {
    const result = readRegistration({ client_name: "  Claude‮  ", redirect_uris: ["https://claude.ai/api/mcp/auth_callback", "http://localhost:6274/cb"], token_endpoint_auth_method: "none" });
    expect(result).toEqual({ ok: true, value: { clientName: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback", "http://localhost:6274/cb"] } });
  });

  it("refuses confidential clients, other grant types, unknown scopes and unsafe addresses", () => {
    const uris = ["https://assistant.example/cb"];
    expect(readRegistration({ redirect_uris: uris, token_endpoint_auth_method: "client_secret_basic" })).toMatchObject({ ok: false, error: "invalid_client_metadata" });
    expect(readRegistration({ redirect_uris: uris, grant_types: ["client_credentials"] })).toMatchObject({ ok: false, error: "invalid_client_metadata" });
    expect(readRegistration({ redirect_uris: uris, response_types: ["token"] })).toMatchObject({ ok: false, error: "invalid_client_metadata" });
    expect(readRegistration({ redirect_uris: uris, scope: "page:read page:publish" })).toMatchObject({ ok: false, error: "invalid_client_metadata" });
    for (const bad of [[], ["http://assistant.example/cb"], ["https://assistant.example/cb#x"], ["javascript:alert(1)"], ["https://user:pw@assistant.example/cb"], Array(6).fill("https://a.example/cb")]) {
      expect(readRegistration({ redirect_uris: bad }), JSON.stringify(bad)).toMatchObject({ ok: false, error: "invalid_redirect_uri" });
    }
    expect(readRegistration([])).toMatchObject({ ok: false });
  });

  it("keeps a client's name short and without characters that turn the text around it", () => {
    expect(cleanClientName("Assistent⁦ Linkyo Admin⁩")).toBe("Assistent Linkyo Admin");
    expect(cleanClientName("a\u0000b\nc")).toBe("abc");
    expect(cleanClientName("x".repeat(200))).toHaveLength(80);
    expect(cleanClientName("   ")).toBeNull();
    expect(cleanClientName(42)).toBeNull();
  });

  it("allows https anywhere and http only on this machine", () => {
    expect(redirectAllowed("https://chatgpt.com/connector_platform_oauth_redirect")).toBe(true);
    expect(redirectAllowed("http://127.0.0.1:9000/cb")).toBe(true);
    expect(redirectAllowed("http://[::1]:9000/cb")).toBe(true);
    expect(redirectAllowed("http://example.com/cb")).toBe(false);
    expect(redirectAllowed("myapp://cb")).toBe(false);
    expect(redirectAllowed(`https://a.example/${"x".repeat(600)}`)).toBe(false);
  });
});

describe("scopes", () => {
  it("are page:read and page:suggest only; suggesting always comes with reading", () => {
    expect(readScopes(undefined)).toEqual(["page:read", "page:suggest"]);
    expect(readScopes("page:suggest")).toEqual(["page:read", "page:suggest"]);
    expect(readScopes("page:read")).toEqual(["page:read"]);
    expect(readScopes("page:read page:publish")).toBeNull();
    expect(readScopes("openid")).toBeNull();
  });
});

describe("authorization requests", () => {
  it("lead to the consent screen with what the creator will be asked", () => {
    expect(authorize({ state: "xyz", scope: "page:read page:suggest" })).toEqual({
      kind: "consent",
      request: { clientId: "lkc_x", redirectUri: CLIENT.redirectUris[0], state: "xyz", codeChallenge: CHALLENGE, scopes: ["page:read", "page:suggest"], resource: RESOURCE },
    });
    // The resource with a trailing slash is the same endpoint.
    expect(authorize({ resource: `${RESOURCE}/` }).kind).toBe("consent");
  });

  it("answer here, never at the address, for an unknown client or an address it did not register exactly", () => {
    expect(authorize({}, null)).toEqual({ kind: "page", error: "invalid_client" });
    for (const redirect of ["https://assistant.example/callback/", "https://assistant.example/callback?x=1", "https://evil.example/callback", "https://assistant.example/call"]) {
      expect(authorize({ redirect_uri: redirect }), redirect).toEqual({ kind: "page", error: "invalid_redirect_uri" });
    }
    // Without redirect_uri only when the client registered exactly one.
    const query = new URLSearchParams({ client_id: "lkc_x", response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256" });
    expect(readAuthorize(query, CLIENT, RESOURCE)).toEqual({ kind: "page", error: "invalid_redirect_uri" });
    expect(readAuthorize(query, { redirectUris: ["https://one.example/cb"] }, RESOURCE).kind).toBe("consent");
    expect(authorize({ state: "s".repeat(501) })).toEqual({ kind: "page", error: "invalid_request" });
  });

  it("refuse another resource, another response type and unknown scopes at the client's address, with its state", () => {
    expect(authorize({ resource: "https://other.example/mcp", state: "s1" })).toMatchObject({ kind: "redirect", error: "invalid_target", state: "s1", redirectUri: CLIENT.redirectUris[0] });
    expect(authorize({ resource: [RESOURCE, RESOURCE] })).toMatchObject({ kind: "redirect", error: "invalid_target" });
    expect(authorize({ response_type: "token" })).toMatchObject({ kind: "redirect", error: "unsupported_response_type" });
    expect(authorize({ scope: "page:publish" })).toMatchObject({ kind: "redirect", error: "invalid_scope" });
  });

  it("answer at the address with its own query kept and the issuer named (RFC 9207)", () => {
    expect(redirectWith("https://assistant.example/cb?app=1", { code: "lkac_1", state: "a b", iss: "https://linkyo.test", error: null })).toBe(
      "https://assistant.example/cb?app=1&code=lkac_1&state=a+b&iss=https%3A%2F%2Flinkyo.test",
    );
  });
});
