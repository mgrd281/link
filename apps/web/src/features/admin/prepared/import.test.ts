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
  site: unknown;
}
const world = vi.hoisted((): World => ({ rpc: null, storage: null, forget: [], drafts: {}, site: null }));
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
    rekey: () => undefined,
    drafts: () => Object.values(world.drafts),
    draft: (slug: string): unknown => world.drafts[slug],
    forget: (slug: string) => {
      const { [slug]: _gone, ...others } = world.drafts;
      world.drafts = others;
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
const go = (drafts: PreparedDraft[], options: Partial<Parameters<typeof importDrafts>[1]> = {}) => importDrafts(drafts, { taken: [], withInvites: true, ...options });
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
  await refreshPrepared();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe("a draft of this browser", () => {
  it("lies with the team afterwards, its pictures in the page's own folder, and is gone here", async () => {
    const mine = stored(`${OWN}/2026/a.webp`);
    const drafts = keep(draft("mira-k7", { de: page([PNG, mine]), en: page([PNG, mine]) }));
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
    expect(world.drafts).toEqual({ "mira-k7": drafts[0] });
    expect(files.removed).toEqual([]);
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
