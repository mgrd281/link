import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CodeRequest } from "./types";

const config = vi.hoisted(() => ({ key: "sb_publishable_test" }));
vi.mock("@/lib/supabase/config", () => ({
  supabaseEnabled: true,
  SUPABASE_URL: "https://project.example",
  get SUPABASE_PUBLISHABLE_KEY() {
    return config.key;
  },
}));

const { askInviter, codeBody, postAuth } = await import("./auth-requests");

const device = () => Promise.resolve({ device: { type: "mobile" as const, os: "iOS", browser: "Safari" }, deviceId: "dev_1" });
const asked = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const call = () => {
  const [url, init] = asked.mock.calls[0] ?? [];
  return { url, method: init?.method, headers: init?.headers, body: JSON.parse(typeof init?.body === "string" ? init.body : "null") as unknown };
};

beforeEach(() => {
  config.key = "sb_publishable_test";
  asked.mockReset();
  vi.stubGlobal("fetch", asked);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("asking our own routes", () => {
  it("sends the body with the device beside it and hands the answer on as it is", async () => {
    asked.mockResolvedValue(Response.json({ ok: true, pending: "code" }));
    expect(await postAuth("/api/auth/code", { email: "mila@example.com" }, device)).toEqual({ ok: true, pending: "code" });
    expect(call()).toEqual({
      url: "/api/auth/code",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: { email: "mila@example.com", device: { type: "mobile", os: "iOS", browser: "Safari" }, deviceId: "dev_1" },
    });
    asked.mockResolvedValue(Response.json({ ok: false, error: "tooManyAttempts" }, { status: 429 }));
    expect(await postAuth("/api/auth/code", {}, device)).toEqual({ ok: false, error: "tooManyAttempts" });
  });

  it("no connection, or an answer that is none, is the server's error", async () => {
    asked.mockRejectedValueOnce(new TypeError("offline"));
    expect(await postAuth("/api/auth/code", {}, device)).toEqual({ ok: false, error: "serverError" });
    asked.mockResolvedValueOnce(new Response("<!DOCTYPE html>", { status: 502 }));
    expect(await postAuth("/api/auth/code", {}, device)).toEqual({ ok: false, error: "serverError" });
  });

  it("a sign-up names address, invite, start and code of the invite link, never the prepared page itself", () => {
    const start = { kind: "music" as const, theme: { template: "pulse" as const } };
    const earlier = { email: "a@b.dee", held: "word" };
    const prepared = { page: {}, theme: {} } as unknown as NonNullable<NonNullable<CodeRequest["signUp"]>["prepared"]>;
    expect(codeBody({ email: "a@b.de", locale: "de", signUp: { username: "mila", prepared, invite: "x", start, ref: "abcdefgh", earlier } })).toEqual({
      email: "a@b.de",
      locale: "de",
      signUp: { username: "mila", invite: "x", start, ref: "abcdefgh", earlier },
    });
    expect(codeBody({ email: "a@b.de", locale: "de" })).toEqual({ email: "a@b.de", locale: "de", signUp: undefined });
  });
});

describe("who invited this visitor", () => {
  it("asks the database's one public function, with the new kind of key only as a key", async () => {
    asked.mockResolvedValue(Response.json({ name: "Ana Lund" }));
    expect(await askInviter("abcdefgh")).toEqual({ name: "Ana Lund" });
    expect(call()).toEqual({
      url: "https://project.example/rest/v1/rpc/referral_inviter",
      method: "POST",
      headers: { apikey: "sb_publishable_test", "Content-Type": "application/json" },
      body: { code: "abcdefgh" },
    });
  });

  it("sends the older kind of key as a token too", async () => {
    config.key = "eyJhbGciOi.anon.key";
    asked.mockResolvedValue(Response.json({ name: null }));
    await askInviter("abcdefgh");
    expect(call().headers).toEqual({ apikey: "eyJhbGciOi.anon.key", Authorization: "Bearer eyJhbGciOi.anon.key", "Content-Type": "application/json" });
  });

  it("an inviter without a public page has no name; a code nobody has, an error and no connection say nothing", async () => {
    for (const body of [{ name: null }, { name: "" }, {}, { name: 7 }]) {
      asked.mockResolvedValueOnce(Response.json(body));
      expect(await askInviter("abcdefgh"), JSON.stringify(body)).toEqual({ name: null });
    }
    asked.mockResolvedValueOnce(Response.json(null));
    expect(await askInviter("abcdefgh")).toBeNull();
    asked.mockResolvedValueOnce(Response.json({ name: "Ana" }, { status: 500 }));
    expect(await askInviter("abcdefgh")).toBeNull();
    asked.mockResolvedValueOnce(new Response("<html>"));
    expect(await askInviter("abcdefgh")).toBeNull();
    asked.mockRejectedValueOnce(new TypeError("offline"));
    expect(await askInviter("abcdefgh")).toBeNull();
  });
});
