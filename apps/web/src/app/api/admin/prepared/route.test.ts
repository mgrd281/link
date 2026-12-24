import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PRE-3: with real accounts the team console asked for the prepared pages without a team token and
 * got 401 on every Overview and Creators screen. The route now also takes the signed-in member's
 * own session and checks the role on the server (admin_me, as that member). Since the second step
 * (H2.1) that session must have passed it, and the demo's team token opens the list only in the demo.
 */

interface State {
  /** The member's functions of the database, by name; an entry with `error` refuses. */
  db: Record<string, { data?: unknown; error?: { message: string; code?: string } | null }>;
  asked: [string, unknown][];
  /** What `prepared_page` (the service's read) answers. */
  online: unknown;
  pictures: boolean;
  /** Work, in order: picture copies, files removed, the purge queue. */
  done: unknown[][];
  storageFails: boolean;
  refreshed: string[];
  accounts: boolean;
  me: unknown;
  meError: unknown;
  calls: string[];
}

const state = vi.hoisted((): State => ({ accounts: true, me: null, meError: null, calls: [], db: {}, asked: [], online: null, pictures: true, done: [], storageFails: false, refreshed: [] }));

vi.mock("next/cache", () => ({ revalidatePath: (path: string) => state.refreshed.push(path) }));
vi.mock("@/features/previews/server/pictures", () => ({
  movePicturesOnServer: (pages: unknown, folder: string, from: (path: string) => boolean) => {
    state.done.push(["copy", folder, from(`${folder}2026/a.jpg`), from("member/2026/a.jpg"), from("prepared/other/a.jpg")]);
    return Promise.resolve(state.pictures ? pages : null);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({ rpc: (name: string) => Promise.resolve({ data: name === "prepared_page" ? state.online : null, error: null }) }),
}));
vi.mock("@/lib/server/storage-purge", () => ({
  removePrefix: (bucket: string, prefix: string) => {
    state.done.push(["remove", bucket, prefix]);
    return state.storageFails ? Promise.reject(new Error("storage")) : Promise.resolve(1);
  },
  supabasePurgeQueue: () => ({
    add: (bucket: string, prefix: string) => {
      state.done.push(["queue", bucket, prefix]);
      return Promise.resolve();
    },
  }),
}));

vi.mock("@/lib/supabase/config", () => ({
  get supabaseEnabled() {
    return state.accounts;
  },
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
}));

vi.mock("@/lib/server/user", () => ({
  requireUser: (request: Request) => {
    if (!state.accounts || request.headers.get("authorization") !== "Bearer member-session") {
      return Promise.resolve(Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } }));
    }
    return Promise.resolve({
      user: { id: "member-1", email: "mara@example.com" },
      db: {
        rpc: (name: string, args?: unknown) => {
          state.calls.push(name);
          if (name !== "admin_me") {
            state.asked.push([name, args]);
            const found = state.db[name];
            return Promise.resolve({ data: found?.data ?? null, error: found?.error ?? null });
          }
          return Promise.resolve({ data: state.me, error: state.meError });
        },
      },
    });
  },
}));

// A fictional prepared page and an example page (examples are never listed).
vi.mock("@/features/previews/registry", () => ({
  PREVIEWS: {
    "juna-test": { name: { de: "Juna Test" }, username: "juna-test", theme: { template: "nocturne" }, pages: {}, invite: { emailSha256: ["a", "b"] }, verified: true },
    "example-kind": { name: { de: "Beispiel" }, username: "example-kind", theme: { template: "daylight" }, pages: {}, sample: { kind: "coach" } },
  },
}));

const { GET, POST } = await import("./route");
const { teamToken } = await import("@/features/admin/server");

const get = (authorization?: string) => GET(new Request("http://localhost/api/admin/prepared", authorization ? { headers: { authorization } } : {}));

beforeEach(() => {
  state.accounts = true;
  state.me = null;
  state.meError = null;
  state.calls = [];
  state.db = {};
  state.asked = [];
  state.online = null;
  state.pictures = true;
  state.done = [];
  state.storageFails = false;
  state.refreshed = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/admin/prepared", () => {
  it("answers 401 without a team token or a session", async () => {
    const response = await get();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ pages: [] });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("lists the prepared pages for a signed-in team member, checked as that member", async () => {
    for (const role of ["owner", "admin", "editor", "viewer"]) {
      state.me = { role, email: "mara@example.com", permissions: [] };
      const response = await get("Bearer member-session");
      expect(response.status, role).toBe(200);
      const body = (await response.json()) as { pages: { slug: string; invites: number }[] };
      expect(body.pages.map((page) => page.slug)).toEqual(["juna-test"]);
      // Only how many invites, never the hashes.
      expect(body.pages[0]?.invites).toBe(2);
      expect(JSON.stringify(body)).not.toContain("emailSha256");
    }
    expect(state.calls.every((name) => name === "admin_me")).toBe(true);
  });

  it("answers 403 for a signed-in account that is not on the team, or when the role cannot be read", async () => {
    for (const [me, error] of [
      [null, null],
      [{ role: "guest" }, null],
      [{ role: "owner" }, { message: "boom" }],
    ] as const) {
      state.me = me;
      state.meError = error;
      const response = await get("Bearer member-session");
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ pages: [] });
    }
  });

  it("answers 403 for a member whose session has not passed the second step, and lists again once it has", async () => {
    const mfa = { required: true, ok: false, here: false, state: "registered", factor: "f1", mailFresh: false };
    state.me = { role: "owner", email: "mara@example.com", permissions: [], mfa };
    const refused = await get("Bearer member-session");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ pages: [] });
    state.me = { role: "owner", email: "mara@example.com", permissions: ["pages.view"], mfa: { ...mfa, ok: true, here: true } };
    expect((await get("Bearer member-session")).status).toBe(200);
  });

  it("answers 401 to the demo's team token with real accounts: it would walk past the second step", async () => {
    vi.stubEnv("LINKYO_ADMIN_CODE_SHA256", createHash("sha256").update("local-test-team-code").digest("hex"));
    expect((await get(`Bearer ${teamToken()}`)).status).toBe(401);
    expect(state.calls).toEqual([]);
  });

  it("answers 401 for a session the server does not accept", async () => {
    expect((await get("Bearer forged")).status).toBe(401);
  });

  it("keeps the demo's team token working (no real accounts)", async () => {
    state.accounts = false;
    const token = teamToken();
    const response = await get(`Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(state.calls).toEqual([]);
    expect((await get("Bearer member-session")).status).toBe(401);
  });
});

const project = (slug: string) => ({ id: slug, type: "project", visible: true, highlight: false, slug, title: slug, summary: "One sentence." });
const doc = (locale: string, over: Record<string, unknown> = {}, blocks: unknown[] = []) => ({
  profile: { username: "old-name", displayName: "Juna", bio: "", avatar: { src: "none:", alt: "" }, verified: true, locale, ...over },
  blocks,
});
const link = { id: "l", type: "link", visible: true, highlight: false, title: "A", url: "https://example.com" };
const row = (over: Record<string, unknown> = {}) => ({ slug: "juna-neu", username: "juna", verified: false, version: 3, status: "ready", pages: { de: doc("de", {}, [link]), en: doc("en") }, ...over });

const send = async (body: unknown, authorization = "Bearer member-session") => {
  const response = await POST(new Request("http://localhost/api/admin/prepared", { method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: response.status, body: (await response.json()) as { ok: boolean; error?: string; page?: unknown }, store: response.headers.get("cache-control") };
};
const publish = { action: "publish", slug: "juna-neu", version: 3 };
const ready = (over: Record<string, unknown> = {}) => {
  state.db = { admin_prepared_page: { data: row(over) }, has_permission: { data: true }, admin_prepared_publish: { data: { slug: "juna-neu", version: 4 } } };
};
const acted = () => state.asked.filter(([name]) => /admin_prepared_(publish|unpublish|delete)/.test(name));

describe("GET /api/admin/prepared: the links the code uses", () => {
  it("names every one, an example's and an earlier one too", async () => {
    state.me = { role: "editor" };
    const body = (await (await get("Bearer member-session")).json()) as { taken: string[] };
    expect(body.taken).toEqual(["juna-test", "example-kind", "nizar-m3e8dw", "rihana-store"]);
  });
});

describe("POST /api/admin/prepared", () => {
  it("is a 404 without real accounts and a 401 without a session, for each action", async () => {
    for (const action of ["publish", "unpublish", "delete"]) {
      state.accounts = false;
      expect((await send({ ...publish, action })).status).toBe(404);
      state.accounts = true;
      expect(await send({ ...publish, action }, "Bearer forged")).toMatchObject({ status: 401, store: "no-store" });
    }
    expect(state.asked).toEqual([]);
  });

  it("refuses a body it does not know, and a publish without its version", async () => {
    for (const body of [null, {}, { action: "publish", slug: "juna-neu" }, { action: "take", slug: "juna-neu" }, { action: "delete", slug: "../juna" }]) expect((await send(body)).status, JSON.stringify(body)).toBe(400);
    expect(state.asked).toEqual([]);
  });

  it("never touches a link of the code", async () => {
    for (const action of ["publish", "unpublish", "delete"]) {
      for (const slug of ["juna-test", "example-kind", "nizar-m3e8dw"]) expect(await send({ action, slug, version: 1 })).toMatchObject({ status: 409, body: { error: "builtIn" } });
    }
    expect(state.asked).toEqual([]);
    expect(state.done).toEqual([]);
  });

  it.each([
    ["not there", null, 404, "notFound"],
    ["another version", row({ version: 4 }), 409, "conflict"],
    ["not ready", row({ status: "draft" }), 409, "notReady"],
  ])("publish: %s", async (_name, data, status, error) => {
    ready();
    state.db.admin_prepared_page = { data };
    expect(await send(publish)).toMatchObject({ status, body: { ok: false, error }, store: "no-store" });
    expect(acted()).toEqual([]);
    expect(state.done).toEqual([]);
  });

  it("publish: 403 without pages.publish, before any file is copied", async () => {
    ready();
    state.db.has_permission = { data: false };
    expect(await send(publish)).toMatchObject({ status: 403, body: { error: "forbidden" } });
    expect(state.asked.find(([name]) => name === "has_permission")?.[1]).toEqual({ wanted: "pages.publish" });
    expect(state.done).toEqual([]);
    expect(acted()).toEqual([]);
  });

  it("publish: a language that does not read, a data picture, and an address of the code", async () => {
    for (const [over, status, error] of [
      [{ pages: { de: { profile: {} } } }, 422, "invalid"],
      [{ pages: { de: doc("de", {}, [{ type: "nonsense" }]) } }, 422, "invalid"],
      [{ pages: {} }, 422, "invalid"],
      [{ pages: { de: doc("de", { avatar: { src: "data:image/png;base64,AAAA", alt: "" } }) } }, 422, "pictures"],
    ] as const) {
      ready(over);
      expect(await send(publish), error).toMatchObject({ status, body: { error } });
    }
    ready({ username: "juna-test" });
    expect(await send(publish)).toMatchObject({ status: 409, body: { error: "usernameTaken" } });
    expect(state.done).toEqual([]);
    expect(acted()).toEqual([]);
  });

  it("publish: copies into the page's folder, hands over the row's address and badge, refreshes, answers the row", async () => {
    ready({ pages: { de: doc("de", {}, [project("neu")]), en: doc("en") } });
    state.online = { slug: "juna-neu", pages: { de: doc("de", {}, [project("alt")]), ar: doc("ar") } };
    expect(await send(publish)).toMatchObject({ status: 200, body: { ok: true, page: { slug: "juna-neu", version: 4 } }, store: "no-store" });
    expect(state.done).toEqual([["copy", "prepared/juna-neu/", false, true, true]]);
    const handed = acted()[0]?.[1] as { page_slug: string; expected: number; final_pages: Record<string, { profile: unknown }> };
    expect([handed.page_slug, handed.expected]).toEqual(["juna-neu", 3]);
    for (const page of Object.values(handed.final_pages)) expect(page.profile).toMatchObject({ username: "juna", verified: false });
    const base = (l: string) => [`/${l}/p/juna-neu`, `/${l}/p/juna-neu/opengraph-image`, `/${l}/p/juna-neu/media-kit`, `/${l}/p/juna-neu/media-kit/opengraph-image`];
    const projects = ["alt", "neu"].flatMap((slug) => [`/de/p/juna-neu/${slug}`, `/de/p/juna-neu/${slug}/opengraph-image`]);
    expect([...state.refreshed].sort()).toEqual([...base("de"), ...base("en"), ...base("ar"), ...projects].sort());
  });

  it("publish: a picture that did not copy publishes nothing", async () => {
    ready();
    state.pictures = false;
    expect(await send(publish)).toMatchObject({ status: 502, body: { error: "pictures" } });
    expect(acted()).toEqual([]);
    expect(state.refreshed).toEqual([]);
  });

  it("unpublish and delete: act as the member and refresh what was online", async () => {
    state.online = { slug: "juna-neu", pages: { ar: doc("ar") } };
    for (const action of ["unpublish", "delete"]) {
      state.asked = [];
      state.refreshed = [];
      expect(await send({ action, slug: "juna-neu" })).toMatchObject({ status: 200, body: { ok: true }, store: "no-store" });
      expect(state.asked).toEqual([[`admin_prepared_${action}`, { page_slug: "juna-neu" }]]);
      expect(state.refreshed).toContain("/ar/p/juna-neu");
    }
    expect(state.done).toEqual([["remove", "media", "prepared/juna-neu/"]]);
  });

  it("delete: the folder waits in the purge queue when Storage fails", async () => {
    state.storageFails = true;
    expect((await send({ action: "delete", slug: "juna-neu" })).status).toBe(200);
    expect(state.done).toEqual([
      ["remove", "media", "prepared/juna-neu/"],
      ["queue", "media", "prepared/juna-neu/"],
    ]);
  });

  it.each([
    ["linkyo:mfaRequired", 403, "mfaRequired"],
    ["linkyo:stepUpRequired", 403, "stepUpRequired"],
    ["linkyo:forbidden", 403, "forbidden"],
    ["linkyo:notFound", 404, "notFound"],
    ["linkyo:conflict", 409, "conflict"],
    ["linkyo:notReady", 409, "notReady"],
    ["linkyo:usernameTaken", 409, "usernameTaken"],
    ["linkyo:invalid", 422, "invalid"],
    ["boom", 500, "server"],
  ])("maps the database's %s", async (message, status, error) => {
    ready();
    state.db.admin_prepared_publish = { error: { message } };
    expect(await send(publish)).toMatchObject({ status, body: { ok: false, error }, store: "no-store" });
    state.db.admin_prepared_delete = { error: { message } };
    state.done = [];
    expect((await send({ action: "delete", slug: "juna-neu" })).status).toBe(status);
    expect(state.done).toEqual([]);
  });
});
