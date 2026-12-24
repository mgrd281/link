import type { Page } from "@linkyo/blocks";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PreparedDraft } from "../types";
import { rowOf, teamDatabase } from "./team.fixtures";

/*
 * Drafts of this browser go to the team, each with its pictures: a draft leaves here only after the database has it, and
 * nothing of it is removed that something else still shows.
 */
const PROJECT = "https://abcd.supabase.co";
const OWN = "0b8f7c1e-1111-4222-8333-444455556666";
const stored = (path: string) => `${PROJECT}/storage/v1/object/public/media/${path}`;
const PNG = "data:image/png;base64,iVBORw0KGgo=";

interface World {
  rpc: unknown;
  storage: unknown;
  forget: (() => void)[];
  drafts: Record<string, unknown>;
  originals: string[] | undefined;
  site: unknown;
}
const world = vi.hoisted((): World => ({ rpc: null, storage: null, forget: [], drafts: {}, originals: undefined, site: null }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true, SUPABASE_URL: "https://abcd.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" }));
vi.mock("@/lib/supabase/browser", () => ({
  browserSupabase: () => ({
    rpc: world.rpc,
    storage: { from: () => world.storage },
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: "0b8f7c1e-1111-4222-8333-444455556666" } } } }) },
  }),
}));
vi.mock("@/features/account/store", () => ({ accountStore: { getSnapshot: () => ({ status: "signedIn", site: world.site }) } }));
vi.mock("../live", async (original) => ({
  ...(await original<object>()),
  withTeam: (part: { forget: () => void }) => {
    world.forget.push(part.forget);
    return part;
  },
}));
vi.mock("../mfa/step-up", () => ({ STEP_UP_CANCELLED: "stepUpCancelled", backToGate: () => Promise.resolve(), withStepUp: (run: () => Promise<unknown>) => run() }));
vi.mock("../store", async (original) => ({
  ...(await original<object>()),
  adminStore: {
    all: () => ({ drafts: world.drafts, originals: world.originals }),
    move: (update: (db: Pick<World, "drafts" | "originals">) => Pick<World, "drafts" | "originals">) => {
      Object.assign(world, update({ drafts: world.drafts, originals: world.originals }));
      return true;
    },
  },
}));

const { importDrafts } = await import("./import");
const { pageOf, refreshPrepared } = await import("./store");

const page = (images: string[], avatar = "none:"): Page => ({
  profile: { username: "alt", displayName: "Mira", bio: "", avatar: { src: avatar, alt: "" }, verified: true, locale: "de" },
  blocks: [{ id: "g", type: "gallery", visible: true, highlight: false, images: images.map((src) => ({ src, alt: "" })) }],
});
const sources = (value: Page | undefined) => {
  const gallery = value?.blocks[0];
  return [value?.profile.avatar.src ?? "", ...(gallery?.type === "gallery" ? gallery.images.map((image) => image.src) : [])];
};
const draft = (slug: string, pages: PreparedDraft["pages"], change: Partial<PreparedDraft> = {}): PreparedDraft => ({
  slug,
  name: { de: "Mira Feld" },
  username: slug,
  pages,
  theme: { template: "nocturne" },
  invites: ["kontakt@example.com"],
  verified: false,
  status: "ready",
  createdBy: "mara@example.com",
  updatedAt: "2026-12-23T09:00:00Z",
  ...change,
});

let db = teamDatabase();
const files = { uploaded: [] as string[], copied: [] as [string, string][], removed: [] as string[], refuse: (_path: string): { statusCode: string } | null => null, full: false };
const keep = (...drafts: PreparedDraft[]) => {
  world.drafts = Object.fromEntries(drafts.map((one) => [one.slug, one]));
  return drafts;
};
const all = (drafts: PreparedDraft[], options: Partial<Parameters<typeof importDrafts>[1]> = {}) => importDrafts(drafts, { taken: [], withInvites: true, by: "mara@example.com", ...options });
/** How many went. */
const go = async (...args: Parameters<typeof all>) => (await all(...args)).done;
/** What lies in this browser now. */
const mine = () => Object.values(world.drafts) as PreparedDraft[];
const NO_LINE = { data: null, error: { message: "Failed to fetch" } };
const only = <T,>(items: Iterable<T>): T => {
  const [first, ...others] = items;
  if (first === undefined || others.length > 0) throw new Error("not exactly one");
  return first;
};

beforeEach(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", PROJECT);
  for (const forget of world.forget) forget();
  db = teamDatabase();
  Object.assign(files, { uploaded: [], copied: [], removed: [], refuse: () => null, full: false });
  world.rpc = db.rpc;
  world.storage = {
    upload: (path: string) => {
      if (files.full) return Promise.resolve({ error: { message: "too many requests" } });
      files.uploaded.push(path);
      return Promise.resolve({ error: null });
    },
    copy: (from: string, to: string) => {
      const error = files.refuse(from);
      if (!error) files.copied.push([from, to]);
      return Promise.resolve({ error });
    },
    remove: (paths: string[]) => {
      files.removed.push(...paths);
      return Promise.resolve({ error: null });
    },
  };
  world.site = { page: page([]) };
  world.drafts = {};
  world.originals = undefined;
  await refreshPrepared();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe("a draft of this browser", () => {
  it("lies with the team afterwards, its pictures in the page's own folder, and is gone here", async () => {
    const one = stored(`${OWN}/2026/a.webp`);
    const drafts = keep(draft("mira-k7", { de: page([PNG, one]), en: page([PNG, one]) }));
    expect(await go(drafts)).toBe(1);
    const row = only(db.rows.values());
    expect(row.slug).toBe("mira-k7");
    // The same picture in two languages goes up once.
    expect(files.uploaded).toHaveLength(1);
    expect(files.copied).toHaveLength(1);
    for (const locale of ["de", "en"]) for (const src of sources(row.pages[locale]).slice(1)) expect(src).toMatch(/\/media\/prepared\/mira-k7\/\d{4}\/[\w-]+\.(png|webp)$/);
    expect(world.drafts).toEqual({});
    expect(files.removed).toEqual([`${OWN}/2026/a.webp`]);
    // Its own address and badge in every language, and its creator's e-mail as a checksum.
    expect(row.pages.de?.profile).toMatchObject({ username: "mira-k7", verified: false });
    expect(JSON.stringify(db.calls)).not.toContain("kontakt@example.com");
    expect(db.asked("admin_prepared_create")[0]).toMatchObject({ origin: "import", draft: { invites: [expect.stringMatching(/^[a-f0-9]{64}$/)] } });
    expect(pageOf("mira-k7")?.server?.whole).toBe(true);
  });

  it("stays as it is when the database refuses it, or does not answer", async () => {
    const drafts = keep(draft("mira-k7", { de: page([stored(`${OWN}/2026/a.webp`)]) }));
    db.instead.push({ name: "admin_prepared_create", answer: { data: null, error: { message: "linkyo:invalid" } } });
    expect(await go(drafts)).toBe(0);
    db.instead.push({ name: "admin_prepared_create", answer: { data: null, error: { message: "Failed to fetch" } } });
    expect(await go(drafts)).toBe(0);
    // Only the link it was sent under is written on it.
    expect(world.drafts).toEqual({ "mira-k7": { ...drafts[0], sent: { link: "mira-k7", at: drafts[0]?.updatedAt } } });
    expect(files.removed).toEqual([]);
  });

  it("is told apart from the limit of the team: there nothing more is tried", async () => {
    db.world.room = 1;
    expect(await all(keep(draft("eins", { de: page([]) }), draft("zwei", { de: page([]) }), draft("drei", { de: page([]) })))).toEqual({ done: 1, full: true });
    expect(db.asked("admin_prepared_create")).toHaveLength(2);
    expect(Object.keys(world.drafts)).toEqual(["zwei", "drei"]);
  });

  it("stops at a picture that does not go up", async () => {
    files.full = true;
    const drafts = keep(draft("mira-k7", { de: page([PNG]) }));
    expect(await go(drafts)).toBe(0);
    expect(db.asked("admin_prepared_create")).toEqual([]);
    expect(Object.keys(world.drafts)).toEqual(["mira-k7"]);
  });

  it("keeps the address of a picture this member may not read: the server copies it when the page goes online", async () => {
    const theirs = stored("99999999-1111-4222-8333-444455556666/2026/b.webp");
    files.refuse = () => ({ statusCode: "403" });
    expect(await go(keep(draft("mira-k7", { de: page([theirs]) })))).toBe(1);
    expect(sources(only(db.rows.values()).pages.de)).toContain(theirs);
    expect(files.removed).toEqual([]);
  });

  it("leaves an original that another draft or the member's own page still shows", async () => {
    const [shared, own, alone] = ["shared", "own", "alone"].map((name) => stored(`${OWN}/2026/${name}.webp`)) as [string, string, string];
    world.site = { page: page([]), release: { page: page([], own) } };
    const [first] = keep(draft("mira-k7", { de: page([shared, own, alone]) }), draft("nova", { de: page([shared]) }));
    expect(await go(first ? [first] : [])).toBe(1);
    expect(files.removed).toEqual([`${OWN}/2026/alone.webp`]);
  });

  it("leaves an original that a page of the team still shows, because it could not be copied for a moment", async () => {
    const shared = stored(`${OWN}/2026/shared.webp`);
    files.refuse = () => ({ statusCode: "503" });
    expect(await go(keep(draft("mira-k7", { de: page([shared]) })))).toBe(1);
    files.refuse = () => null;
    // Another draft with the same picture, today or in a month: its copy works, and the first page still needs the original.
    expect(await go(keep(draft("nova", { de: page([shared]) })))).toBe(1);
    expect(files.copied).toHaveLength(1);
    expect(files.removed).toEqual([]);
    expect(sources(db.rows.get("mira-k7")?.pages.de)).toContain(shared);
  });

  it("that was changed in another tab meanwhile stays beside the team's page", async () => {
    const drafts = keep(draft("mira-k7", { de: page([]) }));
    db.world.during = (name) => {
      if (name === "admin_prepared_create") world.drafts = { "mira-k7": { ...drafts[0], updatedAt: "2026-12-24T09:00:00Z" } };
    };
    expect(await go(drafts)).toBe(1);
    expect(Object.keys(world.drafts)).toEqual(["mira-k7"]);
  });
});

describe("its link", () => {
  it.each([
    ["the team", () => db.put(rowOf("mira")), []],
    ["the code", () => undefined, ["mira"]],
  ])("gets an ending when %s has it already, and so does the pictures' folder", async (_, before, taken) => {
    before();
    await refreshPrepared();
    db.calls.length = 0;
    expect(await go(keep(draft("mira", { de: page([stored(`${OWN}/2026/a.webp`)]) })), { taken })).toBe(1);
    const link = (db.asked("admin_prepared_create")[0]?.draft as { slug: string }).slug;
    expect(link).toMatch(/^mira-[a-z0-9]{6}$/);
    expect(files.copied[0]?.[1]).toContain(`prepared/${link}/`);
    expect(world.drafts).toEqual({});
  });

  it("is tried once more with a new ending when somebody was faster, with the pictures as they are here", async () => {
    const drafts = keep(draft("mira", { de: page([stored(`${OWN}/2026/a.webp`)]) }));
    // Not in the list yet.
    db.put(rowOf("mira"));
    expect(await go(drafts)).toBe(1);
    const [first, second] = db.asked("admin_prepared_create").map((args) => (args.draft as { slug: string }).slug);
    expect(first).toBe("mira");
    expect(second).toMatch(/^mira-[a-z0-9]{6}$/);
    expect(files.copied.map(([from]) => from)).toEqual([`${OWN}/2026/a.webp`, `${OWN}/2026/a.webp`]);
    expect(files.copied[1]?.[1]).toContain(`prepared/${String(second)}/`);
    expect(sources(db.rows.get(String(second))?.pages.de)[1]).toContain(`prepared/${String(second)}/`);
  });
});

it("one after the other, without the invites for a role that may not add them", async () => {
  const drafts = keep(draft("eins", { de: page([]) }), draft("zwei", { de: page([]) }), draft("drei", { de: page([]) }));
  db.instead.push({ name: "admin_prepared_create", answer: { data: null, error: { message: "timeout" } } });
  expect(await go(drafts, { withInvites: false })).toBe(2);
  expect(db.asked("admin_prepared_create").map((args) => (args.draft as { invites: string[] }).invites)).toEqual([[], [], []]);
  expect(Object.keys(world.drafts)).toEqual(["eins"]);
});

describe("a draft whose answer got lost", () => {
  const one = () => draft("mira", { de: page([PNG]) });

  it("lies with the team all the same: the page itself says so", async () => {
    db.instead.push({ name: "admin_prepared_create", answer: "lost" });
    expect(await go(keep(one()))).toBe(1);
    expect([...db.rows.keys()]).toEqual(["mira"]);
    expect(world.drafts).toEqual({});
  });

  it("is not sent twice when even that could not be asked: the next press finds it", async () => {
    db.instead.push({ name: "admin_prepared_create", answer: "lost" }, { name: "admin_prepared_page", answer: NO_LINE });
    expect(await go(keep(one()))).toBe(0);
    expect(Object.keys(world.drafts)).toEqual(["mira"]);
    // The list comes meanwhile: the draft gives its link to the page, which is itself.
    await refreshPrepared();
    const [moved] = mine();
    expect(moved?.slug).toMatch(/^mira-[a-z0-9]{6}$/);
    expect(await go(mine())).toBe(1);
    expect([...db.rows.keys()]).toEqual(["mira"]);
    expect(world.drafts).toEqual({});
  });

  it("and stays when that cannot be asked again either", async () => {
    db.instead.push({ name: "admin_prepared_create", answer: "lost" }, { name: "admin_prepared_page", answer: NO_LINE }, { name: "admin_prepared_page", answer: NO_LINE });
    keep(one());
    expect([await go(mine()), await go(mine())]).toEqual([0, 0]);
    expect(db.asked("admin_prepared_create")).toHaveLength(1);
    expect(Object.keys(world.drafts)).toEqual(["mira"]);
  });

  it("goes out under the same link when it never arrived", async () => {
    db.put(rowOf("mira"));
    await refreshPrepared();
    db.instead.push({ name: "admin_prepared_create", answer: NO_LINE });
    expect(await go(keep(one()))).toBe(0);
    expect(await go(mine())).toBe(1);
    const [first, second] = db.asked("admin_prepared_create").map((args) => (args.draft as { slug: string }).slug);
    expect(second).toBe(first);
    expect(first).not.toBe("mira");
  });

  it("goes out as a page of its own when it was changed since: nothing typed is lost", async () => {
    db.instead.push({ name: "admin_prepared_create", answer: "lost" }, { name: "admin_prepared_page", answer: NO_LINE });
    await go(keep(one()));
    const [kept] = mine();
    if (kept) keep({ ...kept, updatedAt: "2026-12-24T10:00:00Z", name: { de: "Mira Feld-Sommer" } });
    expect(await go(mine())).toBe(1);
    expect([...db.rows.values()].map(({ name }) => (name as { de: string }).de)).toEqual(["Mira Feld", "Mira Feld-Sommer"]);
  });

  it.each([
    ["a colleague's", { createdBy: "tom@example.com" }],
    ["another one of this member", { username: "somebody" }],
  ])("is not taken for a page that has its link since: %s", async (_, other) => {
    db.instead.push({ name: "admin_prepared_create", answer: NO_LINE }, { name: "admin_prepared_page", answer: NO_LINE });
    await go(keep(one()));
    db.put(rowOf("mira", other));
    expect(await go(mine())).toBe(1);
    expect(db.rows.size).toBe(2);
    expect(world.drafts).toEqual({});
  });

  it("does not hold the others up for ever", async () => {
    const ends: AbortController[] = [];
    const patience = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const end = new AbortController();
      ends.push(end);
      return end.signal;
    });
    db.instead.push({ name: "admin_prepared_create", answer: "never" }, { name: "admin_prepared_page", answer: NO_LINE });
    const both = go(keep(draft("eins", { de: page([]) }), draft("zwei", { de: page([]) })));
    await vi.waitFor(() => {
      expect(db.asked("admin_prepared_create")).toHaveLength(1);
    });
    for (const end of ends.splice(0)) end.abort();
    expect(await both).toBe(1);
    patience.mockRestore();
    expect(Object.keys(world.drafts)).toEqual(["eins"]);
  });
});

describe("two at the same time", () => {
  it("send each draft once: the second waits, and finds it gone", async () => {
    let queue: Promise<unknown> = Promise.resolve();
    const request = vi.fn((_: string, run: () => Promise<unknown>) => (queue = queue.then(run)));
    vi.stubGlobal("navigator", { locks: { request } });
    const drafts = keep(draft("mira", { de: page([]) }));
    expect(await Promise.all([go(drafts), go(drafts)])).toEqual([1, 1]);
    vi.unstubAllGlobals();
    expect(new Set(request.mock.calls.map(([name]) => name)).size).toBe(1);
    expect(db.asked("admin_prepared_create")).toHaveLength(1);
  });

  it("the list is read while a draft is on its way: the draft is found under its new link, and goes", async () => {
    const drafts = keep(draft("mira", { de: page([]) }));
    db.world.during = (name) => {
      if (name === "admin_prepared_create") world.drafts = { "mira-ab12cd": { ...(world.drafts.mira as object), slug: "mira-ab12cd" } };
    };
    expect(await go(drafts)).toBe(1);
    expect(world.drafts).toEqual({});
  });
});
