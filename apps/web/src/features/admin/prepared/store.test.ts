import type { Page } from "@linkyo/blocks";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { pageWith, rowOf, START, teamDatabase } from "./team.fixtures";

/*
 * The team's pages in this browser, against a stand-in for the database: nothing that is not stored is ever replaced, a
 * page of the list is never written back, and nobody goes over a colleague's change.
 */
interface World {
  db: unknown;
  forget: (() => void)[];
  drafts: string[][];
  /** The drafts of this browser that have one of those links, and the link each gets. */
  moving: Record<string, string>;
  gate: number;
  /** How often the whole console was read again. */
  again: number;
}
const world = vi.hoisted((): World => ({ db: null, forget: [], drafts: [], moving: {}, gate: 0, again: 0 }));
vi.mock("@/lib/supabase/browser", () => ({ browserSupabase: () => world.db }));
vi.mock("../live", async (original) => ({
  ...(await original<object>()),
  withTeam: (part: { forget: () => void }) => {
    world.forget.push(part.forget);
    return part;
  },
  refreshLive: () => Promise.resolve((world.again += 1)),
}));
vi.mock("./device", () => ({
  rekey: (slugs: string[]) => {
    world.drafts.push(slugs);
    return new Map(Object.entries(world.moving).filter(([from]) => slugs.includes(from)));
  },
}));
vi.mock("../mfa/step-up", () => ({ backToGate: () => Promise.resolve((world.gate += 1)) }));

const listeners = new Map<string, Set<(event: Event) => void>>();
const events = {
  addEventListener: (name: string, listener: (event: Event) => void) => listeners.set(name, (listeners.get(name) ?? new Set()).add(listener)),
  removeEventListener: (name: string, listener: (event: Event) => void) => listeners.get(name)?.delete(listener),
};
const box = new Map<string, string>();
vi.stubGlobal("window", {
  ...events,
  localStorage: { getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => void box.set(key, value), removeItem: (key: string) => void box.delete(key) },
});
const tab = { ...events, visibilityState: "visible" };
vi.stubGlobal("document", tab);
const happens = (name: string) => {
  for (const listener of [...(listeners.get(name) ?? [])]) listener({} as Event);
};
afterAll(() => {
  vi.unstubAllGlobals();
});

const { current, deletePage, dropAll, editPage, lost, movedTo, pageOf, readOf, readWhole, refreshPrepared, renew, saver, savesOf, storeAll, subscribe, takeRow, typeOn, watchPage } = await import("./store");
/** What a colleague stored, one version after the one given. */
const byTom = (version = START) => {
  db.change("mira-k7", { version: version + 1, pages: { de: pageWith("Von Tom", "mira-k7") } });
};
const NO_LINE = { data: null, error: { message: "Failed to fetch" } };
/** Nobody waits any longer for the request that is on its way. */
const patience = () => {
  const ends: AbortController[] = [];
  const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const end = new AbortController();
    ends.push(end);
    return end.signal;
  });
  return {
    /** The limits asked for, in milliseconds. */
    limits: () => spy.mock.calls.map(([limit]) => limit),
    over: () => {
      for (const end of ends.splice(0)) end.abort();
    },
    back: () => {
      spy.mockRestore();
    },
  };
};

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
  world.moving = {};
  world.gate = 0;
  world.again = 0;
  tab.visibilityState = "visible";
  db.put(rowOf("mira-k7"));
});

describe("the list", () => {
  it("holds every page without its blocks, and moves the drafts of this browser out of its way first", async () => {
    await refreshPrepared();
    expect(pageOf("mira-k7")).toMatchObject({ username: "mira-k7", server: { whole: false, version: START } });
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

  it("says that it is from before while it can not be read again, and asks as soon as somebody comes back to it", async () => {
    const first = subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(current()).toMatchObject({ status: "team" });
    });
    first();
    expect(current()).not.toHaveProperty("old");
    db.instead.push({ name: "admin_prepared_pages", answer: NO_LINE });
    // Also when nobody looks at it in that moment.
    await refreshPrepared();
    expect(current()).toMatchObject({ status: "team", old: true, pages: { "mira-k7": { slug: "mira-k7" } } });
    const leave = subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(current()).not.toHaveProperty("old");
    });
    leave();
    expect(db.asked("admin_prepared_pages")).toHaveLength(3);
    db.instead.push({ name: "admin_prepared_pages", answer: NO_LINE });
    await refreshPrepared();
    for (const forget of world.forget) forget();
    await refreshPrepared();
    expect(current()).not.toHaveProperty("old");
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
    expect(saves().map((args) => args.expected)).toEqual([START, START + 1]);
    expect(bio(db.rows.get("mira-k7"))).toBe("Eins, zwei, drei");
    // Its editor was filled from the first version and goes on: a save of ours does not start it over.
    expect(pageOf("mira-k7")?.server).toMatchObject({ version: START + 2, read: START, changed: true });
  });

  it("sends only what differs, and nothing when nothing does", async () => {
    await open("mira-k7");
    editPage("mira-k7", (page) => ({ ...page }));
    editPage("mira-k7", (page) => ({ ...page, username: "mira-feld" }));
    await saver.settled("mira-k7");
    expect(saves()).toEqual([{ page_slug: "mira-k7", expected: START, changes: { username: "mira-feld" } }]);
  });

  it("keeps what is not stored yet when the list is read again", async () => {
    await open("mira-k7");
    db.instead.push({ name: "admin_prepared_save", answer: NO_LINE });
    type("mira-k7", "Noch nicht gespeichert");
    expect(await saver.settled("mira-k7")).toBe(false);
    db.change("mira-k7", { status: "ready" });
    await refreshPrepared();
    expect(bio(pageOf("mira-k7"))).toBe("Noch nicht gespeichert");
    expect(pageOf("mira-k7")).toMatchObject({ status: "ready", server: { whole: true, version: START, read: START } });
    saver.retry("mira-k7");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(bio(db.rows.get("mira-k7"))).toBe("Noch nicht gespeichert");
  });

  it("is refused over a colleague's change, sends nothing more, and takes the newest version when asked", async () => {
    await open("mira-k7");
    byTom();
    type("mira-k7", "Von Mara");
    expect(await saver.settled("mira-k7")).toBe(false);
    type("mira-k7", "Von Mara, noch ein Wort");
    expect(saves()).toHaveLength(1);
    expect(bio(pageOf("mira-k7"))).toBe("Von Mara, noch ein Wort");
    expect(await readWhole("mira-k7")).toBe("read");
    expect(bio(pageOf("mira-k7"))).toBe("Von Tom");
    expect(readOf("mira-k7")).toBe(START + 1);
    expect(saver.waiting()).toBe(false);
    expect(bio(db.rows.get("mira-k7"))).toBe("Von Tom");
  });

  it("takes a colleague's version by itself when nothing was typed here", async () => {
    await open("mira-k7");
    byTom();
    await refreshPrepared();
    await vi.waitFor(() => {
      expect(readOf("mira-k7")).toBe(START + 1);
    });
    expect(bio(pageOf("mira-k7"))).toBe("Von Tom");
  });

  it("hands over the change its editor holds back before a colleague's version comes: that is a conflict, not a loss", async () => {
    let held = true;
    await open("mira-k7", () => {
      if (held) type("mira-k7", "Gerade getippt");
      held = false;
    });
    byTom();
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
    expect(pageOf("mira-k7")?.server?.version).toBe(START + 2);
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

describe("a change whose answer was lost", () => {
  it("twice in a row is still nobody else's", async () => {
    await open("mira-k7");
    db.instead.push({ name: "admin_prepared_save", answer: "lost" });
    type("mira-k7", "Eins");
    expect(await saver.settled("mira-k7")).toBe(false);
    // The refusal shows that the first one is stored; the second one's answer is lost as well.
    db.world.during = (name) => {
      if (name === "admin_prepared_page") db.instead.push({ name: "admin_prepared_save", answer: "lost" });
    };
    type("mira-k7", "Eins, zwei");
    expect(await saver.settled("mira-k7")).toBe(false);
    expect(savesOf("mira-k7").state).toBe("failed");
    db.world.during = () => undefined;
    type("mira-k7", "Eins, zwei, drei");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(bio(db.rows.get("mira-k7"))).toBe("Eins, zwei, drei");
  });

  it("is nobody's fault while the page cannot be asked: it can be tried again", async () => {
    await open("mira-k7");
    db.instead.push({ name: "admin_prepared_save", answer: "lost" }, { name: "admin_prepared_page", answer: NO_LINE });
    type("mira-k7", "Eins");
    await saver.settled("mira-k7");
    type("mira-k7", "Eins, zwei");
    expect(await saver.settled("mira-k7")).toBe(false);
    expect(savesOf("mira-k7").state).toBe("failed");
    saver.retry("mira-k7");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(bio(db.rows.get("mira-k7"))).toBe("Eins, zwei");
  });

  it("does not make a colleague's version ours: that is a conflict", async () => {
    await open("mira-k7");
    db.instead.push({ name: "admin_prepared_save", answer: NO_LINE });
    type("mira-k7", "Eins");
    await saver.settled("mira-k7");
    byTom();
    type("mira-k7", "Eins, zwei");
    expect(await saver.settled("mira-k7")).toBe(false);
    expect(savesOf("mira-k7").state).toBe("conflict");
    expect(bio(db.rows.get("mira-k7"))).toBe("Von Tom");
  });

  it("may have been the badge, which raises the version like a save", async () => {
    await open("mira-k7");
    db.change("mira-k7", { version: START + 1, verified: true });
    lost("mira-k7", START, { verified: true });
    type("mira-k7", "Danach");
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(db.rows.get("mira-k7")).toMatchObject({ version: START + 2, verified: true });
  });

  it("is given up after a while when nothing answers at all, and so is a page that is read", async () => {
    await open("mira-k7");
    const waiting = patience();
    db.instead.push({ name: "admin_prepared_save", answer: "never" }, { name: "admin_prepared_page", answer: "never" }, { name: "admin_prepared_pages", answer: "never" });
    type("mira-k7", "Ins Leere");
    const read = readWhole("mira-k7");
    const listed = refreshPrepared();
    const saved = saver.settled("mira-k7");
    await vi.waitFor(() => {
      expect(db.calls.slice(-3).map(({ name }) => name).sort()).toEqual(["admin_prepared_page", "admin_prepared_pages", "admin_prepared_save"]);
    });
    // What is read ends after 30 seconds, as everywhere in the console; what is saved has longer.
    expect(waiting.limits().sort((a, b) => a - b)).toEqual([30_000, 30_000, 60_000]);
    waiting.over();
    expect(await saved).toBe(false);
    expect(await read).toBe("failed");
    await listed;
    expect(savesOf("mira-k7").state).toBe("failed");
    waiting.back();
    saver.retry("mira-k7");
    expect(await saver.settled("mira-k7")).toBe(true);
  });

  it.each(["online", "visibilitychange"])("goes out by itself once more when the line or somebody is back (%s)", async (event) => {
    await open("mira-k7");
    db.instead.push({ name: "admin_prepared_save", answer: NO_LINE });
    type("mira-k7", "Unterwegs im Tunnel");
    expect(await saver.settled("mira-k7")).toBe(false);
    tab.visibilityState = "hidden";
    happens("visibilitychange");
    expect(saves()).toHaveLength(1);
    tab.visibilityState = "visible";
    happens(event);
    expect(await saver.settled("mira-k7")).toBe(true);
    expect(bio(db.rows.get("mira-k7"))).toBe("Unterwegs im Tunnel");
  });

  it("because the role may not change the page any more is said, and the team is read again", async () => {
    await open("mira-k7");
    db.instead.push({ name: "admin_prepared_save", answer: { data: null, error: { message: "linkyo:forbidden", code: "42501" } } });
    type("mira-k7", "Nicht mehr meine Aufgabe");
    expect(await saver.settled("mira-k7")).toBe(false);
    expect(savesOf("mira-k7").state).toBe("forbidden");
    expect(world.again).toBe(1);
    // The one way on: the page as it is stored.
    expect(await readWhole("mira-k7")).toBe("read");
    expect(savesOf("mira-k7").state).toBe("saved");
    expect(bio(pageOf("mira-k7"))).toBe("Keramik");
  });
});

describe("a colleague's version", () => {
  it("does not slip in under an open sheet: what is saved there is refused instead of going over it", async () => {
    await open("mira-k7");
    const through = typeOn("mira-k7");
    byTom();
    await refreshPrepared();
    await renew("mira-k7");
    expect(readOf("mira-k7")).toBe(START);
    expect(bio(pageOf("mira-k7"))).toBe("Keramik");
    // "Speichern" in the sheet: the whole profile goes to the page, and the sheet closes.
    type("mira-k7", "Das ganze Profil, wie es beim Öffnen war");
    through();
    expect(await saver.settled("mira-k7")).toBe(false);
    expect(savesOf("mira-k7").state).toBe("conflict");
    expect(bio(db.rows.get("mira-k7"))).toBe("Von Tom");
  });

  it("comes as soon as the sheet is closed without a change, however many are open", async () => {
    await open("mira-k7");
    const [sheet, form] = [typeOn("mira-k7"), typeOn("mira-k7")];
    byTom();
    await refreshPrepared();
    sheet();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(readOf("mira-k7")).toBe(START);
    form();
    await vi.waitFor(() => {
      expect(readOf("mira-k7")).toBe(START + 1);
    });
    expect(bio(pageOf("mira-k7"))).toBe("Von Tom");
  });

  it("is not taken when something is typed while it is on its way", async () => {
    await open("mira-k7");
    byTom();
    db.world.during = (name) => {
      if (name === "admin_prepared_page") type("mira-k7", "Im selben Augenblick");
    };
    await renew("mira-k7");
    expect(readOf("mira-k7")).toBe(START);
    expect(await saver.settled("mira-k7")).toBe(false);
    expect(bio(pageOf("mira-k7"))).toBe("Im selben Augenblick");
  });

  it("nor when a sheet was opened while it is on its way", async () => {
    await open("mira-k7");
    byTom();
    let through: () => void = () => undefined;
    db.world.during = (name) => {
      if (name === "admin_prepared_page") through = typeOn("mira-k7");
    };
    await renew("mira-k7");
    db.world.during = () => undefined;
    expect(readOf("mira-k7")).toBe(START);
    through();
    await vi.waitFor(() => {
      expect(readOf("mira-k7")).toBe(START + 1);
    });
  });

  it("asks the editor for what it holds back after it was read, too", async () => {
    let held = false;
    await open("mira-k7", () => {
      if (held) type("mira-k7", "Vor einem Augenblick");
      held = false;
    });
    byTom();
    held = true;
    await renew("mira-k7");
    expect(await saver.settled("mira-k7")).toBe(false);
    expect(bio(pageOf("mira-k7"))).toBe("Vor einem Augenblick");
  });

  it("read before our own last save does not take that save off the screen", async () => {
    await open("mira-k7");
    const before = structuredClone([...db.rows.values()]);
    type("mira-k7", "Schon gespeichert");
    await saver.settled("mira-k7");
    db.instead.push({ name: "admin_prepared_pages", answer: { data: before.map((row) => ({ ...row, whole: false })), error: null } });
    await refreshPrepared();
    expect(pageOf("mira-k7")).toMatchObject({ server: { whole: true, version: START + 1 } });
    expect(bio(pageOf("mira-k7"))).toBe("Schon gespeichert");
  });

  it("nor off a page that was closed since", async () => {
    const close = watchPage("mira-k7");
    await refreshPrepared();
    await readWhole("mira-k7");
    const before = structuredClone([...db.rows.values()]);
    editPage("mira-k7", (page) => ({ ...page, name: { de: "Mira Sommer" } }));
    await saver.settled("mira-k7");
    close();
    db.instead.push({ name: "admin_prepared_pages", answer: { data: before.map((row) => ({ ...row, whole: false })), error: null } });
    await refreshPrepared();
    expect(pageOf("mira-k7")).toMatchObject({ name: { de: "Mira Sommer" }, server: { version: START + 1 } });
  });
});

describe("a draft of this browser whose link goes to a page of the team", () => {
  it("is told where it went while it is open, and nothing is told of the others", async () => {
    world.moving = { "mira-k7": "mira-k7-ab12cd", nova: "nova-ef34gh" };
    db.put(rowOf("nova"));
    const close = watchPage("mira-k7");
    await refreshPrepared();
    expect(movedTo("mira-k7")).toBe("mira-k7-ab12cd");
    expect(movedTo("nova")).toBeUndefined();
    close();
    expect(movedTo("mira-k7")).toBeUndefined();
  });

  it("keeps its link while somebody types on it, and gives way afterwards", async () => {
    world.moving = { "mira-k7": "mira-k7-ab12cd" };
    db.put(rowOf("nova"));
    opened.push(watchPage("mira-k7"));
    const through = typeOn("mira-k7");
    await refreshPrepared();
    expect(world.drafts).toEqual([["nova"]]);
    expect([pageOf("mira-k7"), pageOf("nova")?.slug]).toEqual([undefined, "nova"]);
    through();
    await vi.waitFor(() => {
      expect(movedTo("mira-k7")).toBe("mira-k7-ab12cd");
    });
    expect(pageOf("mira-k7")).toBeDefined();
  });
});

describe("the answer of an action", () => {
  const online = { at: "2026-12-24T10:00:00+00:00", by: null, username: "mira-k7", locales: ["de"] };

  it("goes in without starting the open editor over", async () => {
    await open("mira-k7");
    type("mira-k7", "Eins");
    await saver.settled("mira-k7");
    await takeRow({ ...db.rows.get("mira-k7"), changed: false, published: online });
    expect(pageOf("mira-k7")?.server).toMatchObject({ version: START + 1, read: START, changed: false, online: { by: null } });
  });

  it("does not replace what was typed while it was on its way", async () => {
    await open("mira-k7");
    const fence = saver.fence("mira-k7", START);
    type("mira-k7", "Währenddessen");
    await takeRow(rowOf("mira-k7", { changed: false, published: online }));
    expect(bio(pageOf("mira-k7"))).toBe("Währenddessen");
    expect(pageOf("mira-k7")?.server).toMatchObject({ changed: true });
    fence.release(START);
    expect(await saver.settled("mira-k7")).toBe(true);
  });

  it("with what a colleague stored right after it does not hide that from the editor", async () => {
    await open("mira-k7");
    byTom();
    await takeRow({ ...db.rows.get("mira-k7"), published: online });
    // The document and its version come together, and the editor starts over from them.
    await vi.waitFor(() => {
      expect(readOf("mira-k7")).toBe(START + 1);
    });
    expect(bio(pageOf("mira-k7"))).toBe("Von Tom");
  });
});

describe("a sign-out", () => {
  const signOut = () => {
    for (const forget of world.forget) forget();
  };

  it("leaves nothing: what comes back afterwards is not shown", async () => {
    await refreshPrepared();
    const late = readWhole("mira-k7");
    signOut();
    await late;
    expect(pageOf("mira-k7")).toBeUndefined();
  });

  it("shows none of the last person's pages to the next one, not for a moment", async () => {
    const leave = subscribe(() => undefined);
    await refreshPrepared();
    expect(current()).toMatchObject({ status: "team", pages: { "mira-k7": { slug: "mira-k7" } } });
    leave();
    signOut();
    expect(current()).toEqual({ status: "loading" });
  });

  it("and the list is read anew for whoever comes next", async () => {
    subscribe(() => undefined)();
    await vi.waitFor(() => {
      expect(pageOf("mira-k7")).toBeDefined();
    });
    signOut();
    const before = db.asked("admin_prepared_pages").length;
    const leave = subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(current().status).toBe("team");
    });
    expect(db.asked("admin_prepared_pages")).toHaveLength(before + 1);
    leave();
  });

  it("a list that was on its way is not taken", async () => {
    const late = refreshPrepared();
    signOut();
    await late;
    expect(pageOf("mira-k7")).toBeUndefined();
  });

  it("a save that was on its way says nothing about the next person's pages", async () => {
    await open("mira-k7");
    let comes: () => void = () => undefined;
    db.instead.push({ name: "admin_prepared_save", answer: new Promise((resolve) => (comes = () => resolve({ data: null, error: { message: "linkyo:notFound" } }))) });
    type("mira-k7", "Zu spät");
    expect(saver.waiting()).toBe(true);
    signOut();
    expect(saver.waiting()).toBe(false);
    await refreshPrepared();
    comes();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(pageOf("mira-k7")).toBeDefined();
  });

  it("stores what the editor holds back first, and tells when something is not going to be stored", async () => {
    let held = "Der letzte Satz";
    await open("mira-k7", () => {
      if (held) type("mira-k7", held);
      held = "";
    });
    expect(await storeAll()).toBe(true);
    expect(bio(db.rows.get("mira-k7"))).toBe("Der letzte Satz");
    db.instead.push({ name: "admin_prepared_save", answer: NO_LINE });
    held = "Noch einer";
    expect(await storeAll()).toBe(false);
    dropAll();
    expect(await storeAll()).toBe(true);
  });

  it("asks this store before it ends the session", async () => {
    const { handOverPendingEdits } = await import("@/features/account/pending-edits");
    let held = true;
    await open("mira-k7", () => {
      if (held) type("mira-k7", "Beim Abmelden");
      held = false;
    });
    await handOverPendingEdits();
    expect(bio(db.rows.get("mira-k7"))).toBe("Beim Abmelden");
  });
});

describe("a database without prepared pages", () => {
  /** This browser on its next visit: nothing of this file is loaded yet. */
  const nextVisit = async () => {
    vi.resetModules();
    return import("./store");
  };

  it("is remembered, so the next visit starts as it goes on; and it is asked all the same", async () => {
    box.clear();
    db.instead.push({ name: "admin_prepared_pages", answer: { data: null, error: { message: "Could not find the function", code: "PGRST202" } } });
    const first = await nextVisit();
    expect(first.current().status).toBe("loading");
    const leave = first.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(first.current().status).toBe("missing");
    });
    leave();
    const second = await nextVisit();
    expect(second.current().status).toBe("missing");
    // No answer changes nothing about that; the migration does.
    db.instead.push({ name: "admin_prepared_pages", answer: NO_LINE });
    await second.refreshPrepared();
    expect(second.current().status).toBe("missing");
    const stay = second.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(second.current().status).toBe("team");
    });
    stay();
    expect((await nextVisit()).current().status).toBe("loading");
  });
});
