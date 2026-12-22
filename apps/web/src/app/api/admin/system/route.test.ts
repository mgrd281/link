import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * GET /api/admin/system (H3.3): the database decides who is an owner, asked as the signed-in member; only an owner gets
 * the server's part (`site`). A refusal says no more than its word.
 */
interface Answer {
  data: unknown;
  error: { code?: string; message?: string; details?: string } | null;
}
interface State {
  signedIn: boolean | "outage";
  options: unknown;
  answers: Record<string, unknown>;
  calls: { name: string; args: unknown }[];
}
const state = vi.hoisted((): State => ({ signedIn: true, options: null, answers: {}, calls: [] }));

vi.mock("@/lib/server/user", () => ({
  requireUser: (_: Request, options: unknown) => {
    state.options = options;
    if (state.signedIn !== true) return Promise.resolve(Response.json({ ok: false, error: state.signedIn === "outage" ? "unavailable" : "unauthorized" }, { status: state.signedIn === "outage" ? 503 : 401 }));
    return Promise.resolve({
      user: { id: "member-1", email: "mara@example.com" },
      db: {
        rpc: (name: string, args?: unknown) => {
          state.calls.push({ name, args });
          return Promise.resolve(state.answers[name]);
        },
      },
    });
  },
}));
vi.mock("@/features/admin/system/server", () => ({ systemSite: () => ({ serverKey: true, email: "sending" }) }));

const { GET, ...route } = await import("./route");
const get = () => GET(new Request("http://localhost/api/admin/system", { headers: { authorization: "Bearer member-session" } }));
const answers = (system: Answer, permission?: Answer) => {
  state.answers = { admin_system_state: system, has_permission: permission };
};
const MISSING: Answer = { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_system_state without parameters in the schema cache" } };

beforeEach(() => {
  Object.assign(state, { signedIn: true, options: null, answers: {}, calls: [] });
});

describe("GET /api/admin/system", () => {
  it("hands on the sign-in's own refusal, and tells an outage from a missing session", async () => {
    state.signedIn = false;
    expect((await get()).status).toBe(401);
    expect(state.options).toEqual({ outage: "unavailable" });
    state.signedIn = "outage";
    expect((await get()).status).toBe(503);
    expect(state.calls).toEqual([]);
  });

  it("gives an owner the database's answer and the server's part, stored nowhere", async () => {
    answers({ data: { v: 1, at: "2026-12-24T10:00:00Z" }, error: null });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, database: { v: 1, at: "2026-12-24T10:00:00Z" }, site: { serverKey: true, email: "sending" } });
    expect(state.calls.map((call) => call.name)).toEqual(["admin_system_state"]);
  });

  it.each<[string, Answer, Answer | undefined, number, string]>([
    ["an owner without the second step", { data: null, error: { code: "42501", message: "linkyo:mfaRequired" } }, undefined, 403, "mfaRequired"],
    ["anybody but an owner", { data: null, error: { code: "42501", message: "linkyo:forbidden" } }, undefined, 403, "forbidden"],
    ["any other error", { data: null, error: { code: "57014", message: "canceling statement: mila@example.com", details: "secret-detail" } }, undefined, 502, "database"],
    ["an empty answer", { data: null, error: null }, undefined, 502, "database"],
    ["a list", { data: [1], error: null }, undefined, 502, "database"],
    ["a missing function, for a member who is no owner", MISSING, { data: false, error: null }, 403, "forbidden"],
    ["a missing function, when the permission cannot be read", MISSING, { data: null, error: { code: "08006", message: "secret-detail" } }, 502, "database"],
  ])("refuses %s, without the server's part", async (_, system, permission, status, error) => {
    answers(system, permission);
    const response = await get();
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ ok: false, error });
    expect(body).not.toMatch(/site|secret|example|canceling/);
  });

  it("says that the migration is missing to who may manage the team", async () => {
    answers(MISSING, { data: true, error: null });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, database: "missing", site: { serverKey: true, email: "sending" } });
    expect(state.calls).toEqual([
      { name: "admin_system_state", args: undefined },
      { name: "has_permission", args: { wanted: "team.manage" } },
    ]);
  });

  it("runs on Node for every request and takes only GET", () => {
    expect({ ...route }).toEqual({ runtime: "nodejs", dynamic: "force-dynamic" });
  });
});
