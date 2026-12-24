import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PreparedDraft } from "../types";
import { pageWith, rowOf, START, teamDatabase } from "./team.fixtures";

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
    all: () => ({ drafts: world.browser }),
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

/** Our server, as /api/admin/prepared answers. "lost" does the work and loses the answer, "never" does not answer at all. */
const server = { sent: [] as Record<string, unknown>[], answers: [] as ({ ok: boolean; body: Record<string, unknown> } | "lost" | "never")[], during: () => undefined as unknown };
const quiet = { addEventListener: () => undefined, removeEventListener: () => undefined };
vi.stubGlobal("window", quiet);
vi.stubGlobal("document", { ...quiet, visibilityState: "visible" });
vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
  const asked = JSON.parse(body) as { action: string; slug: string; version?: number };
  server.sent.push(asked);
  server.during();
  const answer = server.answers.shift();
  const row = db.rows.get(asked.slug);
  await Promise.resolve();
  if (answer === "never") return new Promise(() => undefined);
  if (answer === "lost") {
    work(asked);
    throw new Error("Failed to fetch");
  }
  if (answer) return { ok: answer.ok, json: () => Promise.resolve(answer.body) };
  if (!row) return { ok: false, json: () => Promise.resolve({ ok: false, error: "notFound" }) };
  if (asked.action === "publish") {
    if (row.version !== asked.version) return { ok: false, json: () => Promise.resolve({ ok: false, error: "conflict" }) };
    if (row.status !== "ready") return { ok: false, json: () => Promise.resolve({ ok: false, error: "notReady" }) };
    work(asked);
    return { ok: true, json: () => Promise.resolve({ ok: true, page: db.rows.get(asked.slug) }) };
  }
  work(asked);
  return { ok: true, json: () => Promise.resolve({ ok: true }) };
});
function work({ action, slug }: { action: string; slug: string }) {
  if (action === "publish") db.change(slug, { status: "draft", changed: false, published: { at: "2026-12-24T10:00:00+00:00", by: "mara@example.com", username: slug, locales: ["de"] } });
  else if (action === "unpublish") db.change(slug, { published: null });
  else db.rows.delete(slug);
}
afterAll(() => {
  vi.unstubAllGlobals();
});

const { pageActions } = await import("./actions");
const { editPage, pageOf, readOf, readWhole, refreshPrepared, saver, savesOf, watchPage } = await import("./store");
const actions = pageActions("mara@example.com");

let db = teamDatabase();
let close: () => void = () => undefined;
const typed = (bio: string) => {
  editPage("mira-k7", (page) => ({ ...page, pages: { de: pageWith(bio, "mira-k7") } }));
};
/** What a colleague stored. */
const byTom = () => {
  db.change("mira-k7", { version: START + 1, pages: { de: pageWith("Von Tom", "mira-k7") } });
};
const bio = () => pageOf("mira-k7")?.pages.de?.profile.bio;
const stored = () => db.rows.get("mira-k7")?.pages.de?.profile.bio;
const NO_LINE = { data: null, error: { message: "Failed to fetch" } };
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
    typed("Mit dem letzten Wort");
    expect(await actions.publish("mira-k7")).toBe(true);
    expect(names()).toEqual(["admin_prepared_save"]);
    expect(server.sent).toEqual([{ action: "publish", slug: "mira-k7", version: START + 1 }]);
    expect(db.rows.get("mira-k7")?.pages.de?.profile.bio).toBe("Mit dem letzten Wort");
    expect(pageOf("mira-k7")).toMatchObject({ status: "draft", server: { read: START, version: START + 1, changed: false, online: { by: "mara@example.com" } } });
  });

  it("asks nothing when something is not stored", async () => {
    db.instead.push({ name: "admin_prepared_save", answer: NO_LINE });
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
    expect(asked("admin_prepared_save").map((args) => args.expected)).toEqual([START + 1]);
    expect(pageOf("mira-k7")).toMatchObject({ verified: true, server: { version: START + 2, read: START } });
  });

  it.each([
    ["the badge", () => actions.verify("mira-k7", true), "admin_prepared_verify"],
    ["the approval", () => actions.status("mira-k7", "ready"), "admin_prepared_status"],
  ])("%s goes on the version that is on the screen: over a colleague's change it is refused, and that change comes", async (_, act, name) => {
    byTom();
    expect(await act()).toBe("conflict");
    expect(asked(name).map((args) => args.expected)).toEqual([START]);
    expect(readOf("mira-k7")).toBe(START + 1);
    expect(bio()).toBe("Von Tom");
    expect(db.rows.get("mira-k7")).toMatchObject({ verified: false, status: "draft" });
  });

  it("and what was typed meanwhile stays: the save line says that somebody else was faster", async () => {
    byTom();
    db.world.during = (name) => {
      if (name === "admin_prepared_verify") typed("Von Mara");
    };
    expect(await actions.verify("mira-k7", true)).toBe("conflict");
    expect(await saver.settled("mira-k7")).toBe(false);
    expect([bio(), stored(), savesOf("mira-k7").state]).toEqual(["Von Mara", "Von Tom", "conflict"]);
  });

  it("two actions of one page run one after the other", async () => {
    const ready = actions.status("mira-k7", "ready");
    const online = actions.publish("mira-k7");
    expect(await ready).toBe(true);
    expect(await online).toBe(true);
    expect(server.sent).toHaveLength(1);
  });

  it("each with what was on the screen when it was pressed", async () => {
    typed("Vor der Freigabe");
    const ready = actions.status("mira-k7", "ready");
    typed("Vor dem Veröffentlichen");
    const online = actions.publish("mira-k7");
    typed("Danach");
    expect([await ready, await online]).toEqual([true, true]);
    expect(asked("admin_prepared_status").map((args) => args.expected)).toEqual([START + 1]);
    expect(server.sent).toEqual([{ action: "publish", slug: "mira-k7", version: START + 2 }]);
    expect(await saver.settled("mira-k7")).toBe(true);
    expect([stored(), pageOf("mira-k7")?.server?.version, pageOf("mira-k7")?.server?.changed]).toEqual(["Danach", START + 3, true]);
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
    byTom();
    db.change("mira-k7", { status: "ready" });
    expect(await actions.publish("mira-k7")).toBe("conflict");
    expect(readOf("mira-k7")).toBe(START + 1);
    expect(bio()).toBe("Von Tom");
  });

  it("over a colleague's change does not take away what was typed since the press", async () => {
    byTom();
    server.during = () => {
      typed("Der Satz danach");
    };
    expect(await actions.publish("mira-k7")).toBe("conflict");
    await saver.settled("mira-k7");
    expect([bio(), stored(), savesOf("mira-k7").state]).toEqual(["Der Satz danach", "Von Tom", "conflict"]);
  });

  it("puts online what was there at the press: what is typed before the page is stored waits too", async () => {
    db.change("mira-k7", { status: "ready" });
    typed("Vor dem Druck");
    db.world.during = (name) => {
      if (name === "admin_prepared_save" && !server.sent.length) typed("Noch nicht für alle");
    };
    server.during = () => {
      // Exactly this goes online.
      expect(stored()).toBe("Vor dem Druck");
      typed("Zu spät");
    };
    expect(await actions.publish("mira-k7")).toBe(true);
    expect(server.sent).toEqual([{ action: "publish", slug: "mira-k7", version: START + 1 }]);
    db.world.during = () => undefined;
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(pageOf("mira-k7")).toMatchObject({ server: { changed: true, online: { by: "mara@example.com" } } });
    expect(stored()).toBe("Zu spät");
  });

  it("and back: the page is offline at once", async () => {
    db.change("mira-k7", { changed: false, published: { at: "2026-12-24T10:00:00+00:00", by: null, username: "mira-k7", locales: ["de"] } });
    await refreshPrepared();
    expect(await actions.unpublish("mira-k7")).toBe(true);
    expect(pageOf("mira-k7")?.server?.online).toBeNull();
  });
});

const nova = { slug: "nova-k2", name: { de: "Nova" }, username: "nova", pages: rowOf("nova-k2").pages, theme: { template: "nocturne" as const }, invites: ["kontakt@example.com"], verified: false, status: "draft" as const };

describe("the other actions", () => {
  it("a new page keeps its creator's address to itself: only a checksum leaves", async () => {
    expect(await actions.create(nova, true)).toBe(true);
    const [sent] = asked("admin_prepared_create");
    expect(JSON.stringify(sent)).not.toContain("kontakt@example.com");
    expect((sent?.draft as { invites: string[] }).invites).toEqual([expect.stringMatching(/^[a-f0-9]{64}$/)]);
    expect(pageOf("nova-k2")).toMatchObject({ server: { whole: true } });
    db.change("nova-k2", { createdBy: "tom@example.com" });
    expect(await actions.create(nova, true)).toBe("slugTaken");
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

  it("an invite a colleague has just removed is removed, which is what was asked for", async () => {
    db.change("mira-k7", { invites: [{ id: "i1", at: "2026-12-24T09:00:00+00:00", by: null }] });
    await refreshPrepared();
    db.change("mira-k7", { invites: [] });
    expect(await actions.uninvite("mira-k7", "i1")).toBe(true);
    expect(pageOf("mira-k7")?.server?.invites).toEqual([]);
  });

  it("no more than 500 pages: that has its own word", async () => {
    db.world.room = 1;
    expect(await actions.create(nova, true)).toBe("limit");
  });
});

describe("an answer that got lost", () => {
  const online = { at: "2026-12-24T10:00:00+00:00", by: null, username: "mira-k7", locales: ["de"] };
  const invite = { id: "i1", at: "2026-12-24T09:00:00+00:00", by: null };

  it.each<[string, Record<string, unknown>, () => Promise<unknown>, string | null, () => unknown]>([
    ["publishing", { status: "ready" }, () => actions.publish("mira-k7"), null, () => pageOf("mira-k7")?.server?.online?.by],
    ["taking it offline", { published: online }, () => actions.unpublish("mira-k7"), null, () => pageOf("mira-k7")?.server?.online === null],
    ["the approval", {}, () => actions.status("mira-k7", "ready"), "admin_prepared_status", () => pageOf("mira-k7")?.status === "ready"],
    ["the badge", {}, () => actions.verify("mira-k7", true), "admin_prepared_verify", () => pageOf("mira-k7")?.server?.version === START + 1],
    ["an invite", {}, () => actions.invite("mira-k7", "kontakt@example.com"), "admin_prepared_invite", () => pageOf("mira-k7")?.server?.invites.map(({ by }) => by).join()],
    ["its end", { invites: [invite] }, () => actions.uninvite("mira-k7", "i1"), "admin_prepared_uninvite", () => pageOf("mira-k7")?.server?.invites.length === 0],
  ])("is no failure when the page shows that it was done (%s)", async (_, before, act, name, shows) => {
    db.change("mira-k7", before);
    await refreshPrepared();
    if (name) db.instead.push({ name, answer: "lost" });
    else server.answers.push("lost");
    expect(await act()).toBe(true);
    expect(shows()).toBeTruthy();
    expect(readOf("mira-k7")).toBe(START);
    // And the next save goes on from there.
    typed("Danach");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(stored()).toBe("Danach");
  });

  it.each<[string, () => Promise<unknown>, string | null]>([
    ["publishing", () => actions.publish("mira-k7"), null],
    ["the approval", () => actions.status("mira-k7", "ready"), "admin_prepared_status"],
    ["the badge", () => actions.verify("mira-k7", true), "admin_prepared_verify"],
    ["an invite", () => actions.invite("mira-k7", "kontakt@example.com"), "admin_prepared_invite"],
  ])("is a failure when the page is as it was (%s)", async (_, act, name) => {
    if (name) db.instead.push({ name, answer: NO_LINE });
    else server.answers.push({ ok: false, body: {} });
    expect(await act()).toBe("failed");
  });

  it("of a deletion: the page is gone, and its screen closes", async () => {
    server.answers.push("lost");
    const leave = vi.fn();
    expect(await actions.remove("mira-k7", leave)).toBe(true);
    expect(leave).toHaveBeenCalledOnce();
  });

  it("of a new page opens that page, also when it is pressed once more, and no page of somebody else", async () => {
    db.instead.push({ name: "admin_prepared_create", answer: "lost" });
    expect(await actions.create(nova, true)).toBe(true);
    db.instead.push({ name: "admin_prepared_create", answer: "lost" }, { name: "admin_prepared_page", answer: NO_LINE });
    const luma = { ...nova, slug: "luma-k3", username: "luma" };
    expect(await actions.create(luma, true)).toBe("failed");
    expect(await actions.create(luma, true)).toBe(true);
    expect(pageOf("luma-k3")).toMatchObject({ server: { whole: true } });
    db.change("luma-k3", { createdBy: "tom@example.com" });
    expect(await actions.create(luma, true)).toBe("slugTaken");
  });

  it("of the badge that could not be looked up either: the next save is not a colleague's fault", async () => {
    db.instead.push({ name: "admin_prepared_verify", answer: "lost" }, { name: "admin_prepared_page", answer: NO_LINE });
    db.world.during = (name) => {
      // The list does not come either.
      if (name === "admin_prepared_verify") db.instead.push({ name: "admin_prepared_pages", answer: NO_LINE });
    };
    expect(await actions.verify("mira-k7", true)).toBe("failed");
    typed("Danach");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(db.rows.get("mira-k7")).toMatchObject({ verified: true, version: START + 2 });
  });

  it("does not hold the page for ever: after a while the action has failed, and what was typed goes out", async () => {
    const ends: AbortController[] = [];
    const patience = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const end = new AbortController();
      ends.push(end);
      return end.signal;
    });
    for (const [act, name] of [
      [() => actions.publish("mira-k7"), null],
      [() => actions.unpublish("mira-k7"), null],
      [() => actions.status("mira-k7", "draft"), "admin_prepared_status"],
      [() => actions.verify("mira-k7", true), "admin_prepared_verify"],
    ] as const) {
      if (name) db.instead.push({ name, answer: "never" });
      else server.answers.push("never");
      const before = server.sent.length;
      const outcome = act();
      typed(`Während ${String(name)}`);
      await vi.waitFor(() => {
        expect(name ? asked(name) : server.sent.slice(before)).toHaveLength(1);
      });
      db.instead.push({ name: "admin_prepared_page", answer: NO_LINE });
      for (const end of ends.splice(0)) end.abort();
      expect(await outcome).toBe("failed");
      expect(await saver.settled("mira-k7")).toBe(true);
      expect(stored()).toBe(`Während ${String(name)}`);
    }
    patience.mockRestore();
  });
});

it("an answer that comes after a sign-out says nothing to whoever is here now", async () => {
  server.during = () => {
    for (const forget of world.forget) forget();
  };
  db.change("mira-k7", { status: "ready" });
  expect(await actions.publish("mira-k7")).toBe("stepUpCancelled");
  expect(pageOf("mira-k7")).toBeUndefined();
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
