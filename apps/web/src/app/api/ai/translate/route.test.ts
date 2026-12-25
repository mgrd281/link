import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { handle } from "../../../../../e2e/mocks/anthropic.handler.mjs";

// The route with the real limits client (on a fake service database) and the real SDK against the local mock.

interface State {
  accounts: boolean;
  reserve: Record<string, unknown>;
  rpc: { name: string; args: unknown }[];
}

const state = vi.hoisted((): State => ({ accounts: false, reserve: {}, rpc: [] }));

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.accounts;
  },
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
}));

vi.mock("@/lib/server/user", () => ({
  requireUser: (request: Request) =>
    Promise.resolve(
      request.headers.get("authorization") === "Bearer good-token"
        ? { user: { id: "user-1", email: "mira@example.com" }, db: {} }
        : Response.json({ ok: false, error: "unauthorized" }, { status: 401 }),
    ),
}));

vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: unknown) => {
      state.rpc.push({ name, args });
      if (name === "ai_reserve_run") return Promise.resolve({ data: state.reserve, error: null });
      return Promise.resolve({ data: null, error: null });
    },
  }),
}));

const { POST } = await import("./route");

let server: Server;

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void handle(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`);
  vi.stubEnv("AI_IP_SALT_SECRET", "local-test");
  vi.stubEnv("VERCEL", "");
});

afterAll(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  state.accounts = true;
  state.reserve = { ok: true, id: "run-translate", plan: "free", allowance: 1, used: 0, left: 1 };
  state.rpc = [];
  vi.stubEnv("AI_ENABLED", "1");
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-local-test");
});

const body = (tag: string) => ({
  from: "de",
  to: "en",
  texts: [
    { key: "profile:a", text: "Musik aus Mannheim", max: 80 },
    { key: "profile:b", text: `Neue Songs jeden Monat. Booking: mira@example.com [[fixture:translate-en#${tag}]]`, max: 160 },
  ],
});

const post = (payload: unknown, token = "good-token") =>
  POST(new Request("http://localhost/api/ai/translate", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": "203.0.113.9" }, body: JSON.stringify(payload) }));

describe("POST /api/ai/translate", { timeout: 20_000 }, () => {
  it("does not exist in the demo, nor without AI_ENABLED=1 and a key", async () => {
    state.accounts = false;
    expect((await post(body("tr-demo"))).status).toBe(404);
    state.accounts = true;
    vi.stubEnv("AI_ENABLED", "");
    expect((await post(body("tr-off"))).status).toBe(404);
    vi.stubEnv("AI_ENABLED", "1");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect((await post(body("tr-nokey"))).status).toBe(404);
  });

  it("needs a signed-in owner and a good body, and reserves nothing before", async () => {
    expect((await post(body("tr-401"), "bad")).status).toBe(401);
    expect((await post({ from: "de", to: "de", texts: body("x").texts })).status).toBe(400);
    expect((await post({ from: "de" })).status).toBe(400);
    expect(state.rpc).toEqual([]);
  });

  it("answers the suggestions, stores no draft and counts one AI draft", async () => {
    const response = await post(body("tr-happy"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      ok: true,
      suggestions: [
        { key: "profile:a", text: "Music from Mannheim" },
        { key: "profile:b", text: "New songs every month. Booking: mira@example.com" },
      ],
      left: 0,
    });
    expect(state.rpc.map((call) => call.name)).toEqual(["ai_reserve_run", "ai_settle_run"]);
    expect(state.rpc[0]?.args).toMatchObject({ account: "user-1", route: "dashboard", prompt_version: "translate-v1", schema_version: "translations-v1", ip_hash: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown });
    expect(state.rpc[1]?.args).toMatchObject({ run: "run-translate", next_status: "succeeded", is_counted: true });
    expect(state.rpc[1]?.args).not.toHaveProperty("draft");
  });

  it("answers a refused reservation as ok: false with its code", async () => {
    state.reserve = { ok: false, reason: "quota" };
    const response = await post(body("tr-quota"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: false, error: "quota" });
  });
});
