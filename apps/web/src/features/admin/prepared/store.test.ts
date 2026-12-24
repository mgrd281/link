import type { Page } from "@linkyo/blocks";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { pageWith, rowOf, teamDatabase } from "./team.fixtures";

/*
 * The team's pages in this browser, against a stand-in for the database: nothing that is not stored is ever replaced, a
 * page of the list is never written back, and nobody goes over a colleague's change.
 */
interface World {
  db: unknown;
  forget: (() => void)[];
  drafts: string[][];
  gate: number;
}
const world = vi.hoisted((): World => ({ db: null, forget: [], drafts: [], gate: 0 }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => world.db }));
vi.mock("../live", async (original) => ({
  ...(await original<object>()),
  withTeam: (part: { forget: () => void }) => {
    world.forget.push(part.forget);
    return part;
  },
}));
vi.mock("../store", async (original) => ({ ...(await original<object>()), adminStore: { rekey: (slugs: string[]) => world.drafts.push(slugs) } }));
vi.mock("../mfa/step-up", () => ({ backToGate: () => Promise.resolve((world.gate += 1)) }));

const listeners = new Map<string, Set<(event: Event) => void>>();
vi.stubGlobal("window", {
  addEventListener: (name: string, listener: (event: Event) => void) => listeners.set(name, (listeners.get(name) ?? new Set()).add(listener)),
  removeEventListener: (name: string, listener: (event: Event) => void) => listeners.get(name)?.delete(listener),
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const { editPage, deletePage, pageOf, readOf, readWhole, refreshPrepared, saver, takeRow, watchPage } = await import("./store");

let db = teamDatabase();
const saves = () => db.asked("admin_prepared_save");
const type = (slug: string, bio: string) => {
  editPage(slug, (page) => ({ ...page, pages: { ...page.pages, de: pageWith(bio, slug) } }));
};
const bio = (page: { pages: Partial<Record<string, Page>> } | undefined) => page?.pages.de?.profile.bio;
const opened: (() => void)[] = [];
const open = async (slug: string, flush?: () => void) => {
  await refreshPrepared();
  opened.push(watchPage(slug, flush));
  await readWhole(slug);
};

beforeEach(() => {
  for (const close of opened.splice(0)) close();
  for (const forget of world.forget) forget();
  db = teamDatabase();
  world.db = db;
  world.drafts = [];
  world.gate = 0;
  db.put(rowOf("mira-k7"));
});

describe("the list", () => {
  it("holds every page without its blocks, and moves the drafts of this browser out of its way first", async () => {
    await refreshPrepared();
    expect(pageOf("mira-k7")).toMatchObject({ username: "mira-k7", server: { whole: false, version: 1 } });
    expect(world.drafts).toEqual([["mira-k7"]]);
  });

  it("never writes one of its rows back", async () => {
    await refreshPrepared();
    type("mira-k7", "Ein Satz auf einer Seite ohne ihre Blöcke");
    expect(saver.waiting()).toBe(false);
    expect(saves()).toEqual([]);
    expect(bio(pageOf("mira-k7"))).toBe("Keramik");
  });

  it("that could not be read, or does not read, leaves what was there", async () => {
    await refreshPrepared();
    db.instead.push({ name: "admin_prepared_pages", answer: { data: null, error: { message: "timeout" } } });
    await refreshPrepared();
    db.instead.push({ name: "admin_prepared_pages", answer: { data: [{ slug: "broken" }], error: null } });
    await refreshPrepared();
    expect(pageOf("mira-k7")).toBeDefined();
    expect(pageOf("broken")).toBeUndefined();
  });

  it("refused for want of the second step hands over to the gate", async () => {
    db.instead.push({ name: "admin_prepared_pages", answer: { data: null, error: { message: "linkyo:mfaRequired" } } });
    await refreshPrepared();
    expect(world.gate).toBe(1);
  });

  it("drops a page a colleague deleted", async () => {
    await open("mira-k7");
    db.rows.delete("mira-k7");
    await refreshPrepared();
    expect(pageOf("mira-k7")).toBeUndefined();
  });
});

describe("a page that is open", () => {
  it("is stored with the version it was read in, and goes on from the one the database answers", async () => {
    await open("mira-k7");
    type("mira-k7", "Eins");
    type("mira-k7", "Eins, zwei");
    type("mira-k7", "Eins, zwei, drei");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(saves().map((args) => args.expected)).toEqual([1, 2]);
    expect(bio(db.rows.get("mira-k7"))).toBe("Eins, zwei, drei");
    // Its editor was filled from version 1 and goes on: a save of ours does not start it over.
    expect(pageOf("mira-k7")?.server).toMatchObject({ version: 3, read: 1, changed: true });
  });

  it("sends only what differs, and nothing when nothing does", async () => {
    await open("mira-k7");
    editPage("mira-k7", (page) => ({ ...page }));
    editPage("mira-k7", (page) => ({ ...page, username: "mira-feld" }));
    await saver.settled("mira-k7");
    expect(saves()).toEqual([{ page_slug: "mira-k7", expected: 1, changes: { username: "mira-feld" } }]);
  });

  it("keeps what is not stored yet when the list is read again", async () => {
    await open("mira-k7");
    db.instead.push({ name: "admin_prepared_save", answer: { data: null, error: { message: "Failed to fetch" } } });
    type("mira-k7", "Noch nicht gespeichert");
    expect(await saver.settled("mira-k7")).toBe(false);
    db.change("mira-k7", { status: "ready" });
    await refreshPrepared();
    expect(bio(pageOf("mira-k7"))).toBe("Noch nicht gespeichert");
    expect(pageOf("mira-k7")).toMatchObject({ status: "ready", server: { whole: true, version: 1, read: 1 } });
    saver.retry("mira-k7");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(bio(db.rows.get("mira-k7"))).toBe("Noch nicht gespeichert");
  });

  it("is refused over a colleague's change, sends nothing more, and takes the newest version when asked", async () => {
    await open("mira-k7");
    db.change("mira-k7", { version: 2, pages: { de: pageWith("Von Tom", "mira-k7") } });
    type("mira-k7", "Von Mara");
    expect(await saver.settled("mira-k7")).toBe(false);
    type("mira-k7", "Von Mara, noch ein Wort");
    expect(saves()).toHaveLength(1);
    expect(bio(pageOf("mira-k7"))).toBe("Von Mara, noch ein Wort");
    expect(await readWhole("mira-k7")).toBe("read");
    expect(bio(pageOf("mira-k7"))).toBe("Von Tom");
    expect(readOf("mira-k7")).toBe(2);
    expect(saver.waiting()).toBe(false);
    expect(bio(db.rows.get("mira-k7"))).toBe("Von Tom");
  });

  it("takes a colleague's version by itself when nothing was typed here", async () => {
    await open("mira-k7");
    db.change("mira-k7", { version: 2, pages: { de: pageWith("Von Tom", "mira-k7") } });
    await refreshPrepared();
    await vi.waitFor(() => {
      expect(readOf("mira-k7")).toBe(2);
    });
    expect(bio(pageOf("mira-k7"))).toBe("Von Tom");
  });

  it("hands over the change its editor holds back before a colleague's version comes: that is a conflict, not a loss", async () => {
    let held = true;
    await open("mira-k7", () => {
      if (held) type("mira-k7", "Gerade getippt");
      held = false;
    });
    db.change("mira-k7", { version: 2, pages: { de: pageWith("Von Tom", "mira-k7") } });
    await refreshPrepared();
    expect(await saver.settled("mira-k7")).toBe(false);
    expect(bio(pageOf("mira-k7"))).toBe("Gerade getippt");
    expect(bio(db.rows.get("mira-k7"))).toBe("Von Tom");
  });

  it("knows its own save again when only the answer was lost", async () => {
    await open("mira-k7");
    db.instead.push({ name: "admin_prepared_save", answer: "lost" });
    type("mira-k7", "Angekommen, aber ohne Antwort");
    expect(await saver.settled("mira-k7")).toBe(false);
    type("mira-k7", "Angekommen, und weiter");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(bio(db.rows.get("mira-k7"))).toBe("Angekommen, und weiter");
    expect(pageOf("mira-k7")?.server?.version).toBe(3);
  });

  it("stops being ready when somebody who may not publish changes it", async () => {
    db.change("mira-k7", { status: "ready" });
    db.world.mayPublish = false;
    await open("mira-k7");
    expect(pageOf("mira-k7")?.status).toBe("ready");
    type("mira-k7", "Noch ein Wort");
    await saver.settled("mira-k7");
    expect(pageOf("mira-k7")?.status).toBe("draft");
  });

  it("deleted here leaves with its screen", async () => {
    await open("mira-k7");
    type("mira-k7", "Egal");
    deletePage("mira-k7");
    db.rows.delete("mira-k7");
    await refreshPrepared();
    expect(pageOf("mira-k7")).toBeDefined();
    for (const close of opened.splice(0)) close();
    expect(pageOf("mira-k7")).toBeUndefined();
    expect(saver.waiting()).toBe(false);
  });

  it("that does not read is not opened, and one that is gone leaves the list", async () => {
    await refreshPrepared();
    const { profile } = pageWith("Keramik", "mira-k7");
    db.change("mira-k7", { pages: { de: { profile, blocks: [{ id: "x", type: "hologram" }] } as unknown as Page } });
    expect(await readWhole("mira-k7")).toBe("failed");
    expect(pageOf("mira-k7")?.server?.whole).toBe(false);
    db.rows.delete("mira-k7");
    expect(await readWhole("mira-k7")).toBe("gone");
    expect(pageOf("mira-k7")).toBeUndefined();
  });

  it("asks before the tab closes while something is not stored, and hands over what the editor holds back", async () => {
    let held = true;
    await open("mira-k7", () => {
      if (held) type("mira-k7", "Im letzten Moment");
      held = false;
    });
    const close = () => {
      const preventDefault = vi.fn();
      for (const listener of listeners.get("beforeunload") ?? []) listener({ preventDefault } as unknown as Event);
      return preventDefault.mock.calls.length;
    };
    expect(close()).toBe(1);
    await saver.settled("mira-k7");
    expect(close()).toBe(0);
    for (const end of opened.splice(0)) end();
    expect(listeners.get("beforeunload")?.size).toBe(0);
  });
});

describe("the answer of an action", () => {
  it("goes in without starting the open editor over", async () => {
    await open("mira-k7");
    await takeRow(rowOf("mira-k7", { version: 5, changed: false, published: { at: "2026-12-24T10:00:00+00:00", by: null, username: "mira-k7", locales: ["de"] } }));
    expect(pageOf("mira-k7")?.server).toMatchObject({ version: 5, read: 1, changed: false, online: { by: null } });
  });

  it("does not replace what was typed while it was on its way", async () => {
    await open("mira-k7");
    saver.hold("mira-k7");
    type("mira-k7", "Währenddessen");
    await takeRow(rowOf("mira-k7", { changed: false, published: { at: "2026-12-24T10:00:00+00:00", by: null, username: "mira-k7", locales: ["de"] } }));
    expect(bio(pageOf("mira-k7"))).toBe("Währenddessen");
    expect(pageOf("mira-k7")?.server).toMatchObject({ changed: true });
    saver.release("mira-k7", 1);
    expect(await saver.settled("mira-k7")).toBe(true);
  });
});

it("a sign-out leaves nothing: what comes back afterwards is not shown", async () => {
  await refreshPrepared();
  const late = readWhole("mira-k7");
  for (const forget of world.forget) forget();
  await late;
  expect(pageOf("mira-k7")).toBeUndefined();
});
