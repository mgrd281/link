import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PreparedDraft } from "../types";
import { pageWith, rowOf, teamDatabase } from "./team.fixtures";

/*
 * What a member does with a page, with the real queue between the editor and the database: an action always works with
 * what is really stored, and what is typed is never lost on the way.
 */
interface World {
  db: unknown;
  forget: (() => void)[];
  /** How often a code was asked for, and whether the member types one. */
  codes: number;
  code: boolean;
  /** How often everything was read again. */
  lists: number;
  browser: Record<string, unknown>;
  log: string[];
}
const world = vi.hoisted((): World => ({ db: null, forget: [], codes: 0, code: true, lists: 0, browser: {}, log: [] }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => world.db }));
vi.mock("@/lib/supabase/access-token", () => ({ accessToken: () => Promise.resolve("token") }));
vi.mock("../live", async (original) => ({
  ...(await original<object>()),
  withTeam: (part: { forget: () => void }) => {
    world.forget.push(part.forget);
    return part;
  },
  refreshLive: async () => {
    world.lists += 1;
    await (await import("./store")).refreshPrepared();
  },
}));
vi.mock("../session", () => ({}));
vi.mock("../store", async (original) => ({
  ...(await original<object>()),
  adminStore: {
    drafts: () => world.browser,
    draft: (slug: string): unknown => world.browser[slug],
    createDraft: (_: string, draft: { slug: string }) => (world.browser[draft.slug] = draft),
    updateDraft: (_: string, slug: string, update: (draft: unknown) => unknown, action: string) => {
      world.browser[slug] = update(world.browser[slug]);
      world.log.push(action);
      return true;
    },
    deleteDraft: (_: string, slug: string) => {
      const { [slug]: _gone, ...others } = world.browser;
      world.browser = others;
    },
  },
}));
vi.mock("../mfa/step-up", () => ({
  STEP_UP_CANCELLED: "stepUpCancelled",
  backToGate: () => Promise.resolve(),
  withStepUp: async (run: () => Promise<unknown>, refusal: (answer: unknown) => unknown) => {
    const answer = await run();
    if (refusal(answer) !== "stepUpRequired") return answer;
    world.codes += 1;
    return world.code ? run() : "stepUpCancelled";
  },
}));

/** Our server, as /api/admin/prepared answers. */
const server = { sent: [] as Record<string, unknown>[], answers: [] as { ok: boolean; body: Record<string, unknown> }[], during: () => undefined as unknown };
vi.stubGlobal("window", { addEventListener: () => undefined, removeEventListener: () => undefined });
vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
  const asked = JSON.parse(body) as { action: string; slug: string; version?: number };
  server.sent.push(asked);
  server.during();
  const answer = server.answers.shift();
  const row = db.rows.get(asked.slug);
  await Promise.resolve();
  if (answer) return { ok: answer.ok, json: () => Promise.resolve(answer.body) };
  if (!row) return { ok: false, json: () => Promise.resolve({ ok: false, error: "notFound" }) };
  if (asked.action === "publish") {
    if (row.version !== asked.version) return { ok: false, json: () => Promise.resolve({ ok: false, error: "conflict" }) };
    if (row.status !== "ready") return { ok: false, json: () => Promise.resolve({ ok: false, error: "notReady" }) };
    db.change(asked.slug, { status: "draft", changed: false, published: { at: "2026-12-24T10:00:00+00:00", by: "mara@example.com", username: row.username, locales: ["de"] } });
    return { ok: true, json: () => Promise.resolve({ ok: true, page: db.rows.get(asked.slug) }) };
  }
  if (asked.action === "unpublish") db.change(asked.slug, { published: null });
  else db.rows.delete(asked.slug);
  return { ok: true, json: () => Promise.resolve({ ok: true }) };
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const { pageActions } = await import("./actions");
const { editPage, pageOf, readOf, readWhole, refreshPrepared, saver, watchPage } = await import("./store");
const actions = pageActions("mara@example.com");

let db = teamDatabase();
let close: () => void = () => undefined;
const typed = (bio: string) => {
  editPage("mira-k7", (page) => ({ ...page, pages: { de: pageWith(bio, "mira-k7") } }));
};
const asked = (name: string) => db.asked(name);
const names = () => db.calls.map((call) => call.name).filter((name) => name !== "admin_prepared_pages");

beforeEach(async () => {
  close();
  for (const forget of world.forget) forget();
  db = teamDatabase();
  Object.assign(world, { db, codes: 0, code: true, lists: 0, browser: {}, log: [] });
  Object.assign(server, { sent: [], answers: [], during: () => undefined });
  db.put(rowOf("mira-k7"));
  await refreshPrepared();
  close = watchPage("mira-k7");
  await readWhole("mira-k7");
  db.calls.length = 0;
});

describe("an action works with what is stored", () => {
  it("typed and pressed at once: one save, then the publish with the version that save answered", async () => {
    db.change("mira-k7", { status: "ready" });
    await refreshPrepared();
    db.calls.length = 0;
    // What `useStored` does before every action: the editor hands over what it holds back, and the page is stored.
    typed("Mit dem letzten Wort");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(await actions.publish("mira-k7")).toBe(true);
    expect(names()).toEqual(["admin_prepared_save"]);
    expect(server.sent).toEqual([{ action: "publish", slug: "mira-k7", version: 2 }]);
    expect(db.rows.get("mira-k7")?.pages.de?.profile.bio).toBe("Mit dem letzten Wort");
    expect(pageOf("mira-k7")).toMatchObject({ status: "draft", server: { read: 1, version: 2, changed: false, online: { by: "mara@example.com" } } });
  });

  it("asks nothing when something is not stored", async () => {
    db.instead.push({ name: "admin_prepared_save", answer: { data: null, error: { message: "Failed to fetch" } } });
    typed("Nicht gespeichert");
    for (const outcome of [actions.status("mira-k7", "ready"), actions.publish("mira-k7"), actions.verify("mira-k7", true), actions.unpublish("mira-k7")]) expect(await outcome).toBe("unsaved");
    expect(names()).toEqual(["admin_prepared_save"]);
    expect(server.sent).toEqual([]);
  });

  it("saves nothing beside an action, and goes on from its version: the badge raises it", async () => {
    db.world.during = (name) => {
      if (name === "admin_prepared_verify") typed("Während des Häkchens");
    };
    expect(await actions.verify("mira-k7", true)).toBe(true);
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(asked("admin_prepared_save").map((args) => args.expected)).toEqual([2]);
    expect(pageOf("mira-k7")).toMatchObject({ verified: true, server: { version: 3, read: 1 } });
  });

  it("the badge does not hide a colleague's change: the next save is refused instead of going over it", async () => {
    db.change("mira-k7", { version: 2, pages: { de: pageWith("Von Tom", "mira-k7") } });
    db.world.during = (name) => {
      if (name === "admin_prepared_verify") typed("Von Mara");
    };
    expect(await actions.verify("mira-k7", true)).toBe(true);
    expect(await saver.settled("mira-k7")).toBe(false);
    expect(db.rows.get("mira-k7")?.pages.de?.profile.bio).toBe("Von Tom");
  });

  it("two actions of one page run one after the other", async () => {
    const ready = actions.status("mira-k7", "ready");
    const online = actions.publish("mira-k7");
    expect(await ready).toBe(true);
    expect(await online).toBe(true);
    expect(server.sent).toHaveLength(1);
  });
});

describe("publishing", () => {
  it.each([
    ["notReady", "notReady"],
    ["usernameTaken", "usernameTaken"],
    ["pictures", "pictures"],
    ["builtIn", "builtIn"],
    ["something new", "failed"],
    [undefined, "failed"],
  ])("tells a refusal by its word (%s)", async (word, told) => {
    server.answers.push({ ok: false, body: { ok: false, error: word } });
    expect(await actions.publish("mira-k7")).toBe(told);
  });

  it("over a colleague's change brings that change onto the screen", async () => {
    db.change("mira-k7", { version: 2, status: "ready", pages: { de: pageWith("Von Tom", "mira-k7") } });
    expect(await actions.publish("mira-k7")).toBe("conflict");
    expect(readOf("mira-k7")).toBe(2);
    expect(pageOf("mira-k7")?.pages.de?.profile.bio).toBe("Von Tom");
  });

  it("keeps what is typed while it is on its way: that is not online", async () => {
    db.change("mira-k7", { status: "ready" });
    server.during = () => {
      typed("Zu spät");
    };
    expect(await actions.publish("mira-k7")).toBe(true);
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(pageOf("mira-k7")).toMatchObject({ server: { changed: true, online: { by: "mara@example.com" } } });
    expect(db.rows.get("mira-k7")?.pages.de?.profile.bio).toBe("Zu spät");
  });

  it("and back: the page is offline at once", async () => {
    db.change("mira-k7", { changed: false, published: { at: "2026-12-24T10:00:00+00:00", by: null, username: "mira-k7", locales: ["de"] } });
    await refreshPrepared();
    expect(await actions.unpublish("mira-k7")).toBe(true);
    expect(pageOf("mira-k7")?.server?.online).toBeNull();
  });
});

describe("the other actions", () => {
  it("a new page keeps its creator's address to itself: only a checksum leaves", async () => {
    const { slug, ...rest } = rowOf("nova-k2");
    const draft = { slug, name: { de: "Nova" }, username: "nova", pages: rest.pages, theme: { template: "nocturne" as const }, invites: ["kontakt@example.com"], verified: false, status: "draft" as const };
    expect(await actions.create(draft, true)).toBe(true);
    const [sent] = asked("admin_prepared_create");
    expect(JSON.stringify(sent)).not.toContain("kontakt@example.com");
    expect((sent?.draft as { invites: string[] }).invites).toEqual([expect.stringMatching(/^[a-f0-9]{64}$/)]);
    expect(pageOf("nova-k2")).toMatchObject({ server: { whole: true } });
    expect(await actions.create(draft, true)).toBe("slugTaken");
  });

  it("an invite twice and one too many are told", async () => {
    expect(await actions.invite("mira-k7", "kontakt@example.com")).toBe(true);
    expect(await actions.invite("mira-k7", "kontakt@example.com")).toBe("duplicate");
    expect(JSON.stringify(asked("admin_prepared_invite"))).not.toContain("example.com");
    const [invite] = pageOf("mira-k7")?.server?.invites ?? [];
    expect(await actions.uninvite("mira-k7", invite?.id ?? "")).toBe(true);
    expect(pageOf("mira-k7")?.server?.invites).toEqual([]);
    db.change("mira-k7", { invites: Array.from({ length: 20 }, (_, index) => ({ id: String(index), at: "2026-12-24T09:00:00+00:00", by: null })) });
    expect(await actions.invite("mira-k7", "noch@example.com")).toBe("limit");
  });

  it("deleting opens the list as soon as the page is gone, and the open screen keeps it until then", async () => {
    server.answers.push({ ok: false, body: { ok: false, error: "stepUpRequired" } });
    typed("Egal");
    let seen: PreparedDraft | undefined;
    const leave = vi.fn(() => void (seen = pageOf("mira-k7")));
    expect(await actions.remove("mira-k7", leave)).toBe(true);
    expect(world.codes).toBe(1);
    expect(leave).toHaveBeenCalledOnce();
    expect(seen).toBeDefined();
    close();
    expect(pageOf("mira-k7")).toBeUndefined();
    expect(saver.waiting()).toBe(false);
  });

  it("closing the code dialog deletes nothing, and what was typed is stored after all", async () => {
    world.code = false;
    server.answers.push({ ok: false, body: { ok: false, error: "stepUpRequired" } });
    const leave = vi.fn();
    const removing = actions.remove("mira-k7", leave);
    typed("Doch behalten");
    expect(await removing).toBe("stepUpCancelled");
    expect(leave).not.toHaveBeenCalled();
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(db.rows.get("mira-k7")?.pages.de?.profile.bio).toBe("Doch behalten");
  });

  it("a deletion that failed keeps the page, and one a colleague was faster with is one", async () => {
    server.answers.push({ ok: false, body: { ok: false, error: "forbidden" } });
    const leave = vi.fn();
    expect(await actions.remove("mira-k7", leave)).toBe("failed");
    expect(leave).not.toHaveBeenCalled();
    db.rows.delete("mira-k7");
    expect(await actions.remove("mira-k7", leave)).toBe(true);
  });
});

it("a draft of this browser stays one: nothing of it goes to the database", async () => {
  world.browser = { nizar: { slug: "nizar", invites: ["a@example.com"], status: "draft", verified: false } };
  expect(actions.edit("nizar", (draft) => ({ ...draft, username: "nizar-neu" }))).toBe(true);
  expect(await actions.status("nizar", "ready")).toBe(true);
  expect(await actions.verify("nizar", true)).toBe(true);
  expect(await actions.invite("nizar", "b@example.com")).toBe(true);
  expect(await actions.uninvite("nizar", "a@example.com")).toBe(true);
  expect(world.browser.nizar).toEqual({ slug: "nizar", username: "nizar-neu", invites: ["b@example.com"], status: "ready", verified: true });
  expect(world.log).toEqual(["page.edit", "page.ready", "page.verify", "invite.add", "invite.remove"]);
  expect(await actions.remove("nizar", () => undefined)).toBe(true);
  expect(world.browser).toEqual({});
  expect(names()).toEqual([]);
  expect(world.lists).toBe(0);
});
