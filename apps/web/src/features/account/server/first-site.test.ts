import type { User } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Db } from "@/lib/supabase/server";

/**
 * The first page of a new account, and the choices it is made from. The first request for a code makes the account with
 * what was chosen then, and Supabase Auth keeps that; somebody who goes back and chooses again gets another code, and no
 * word that the first choice stayed. Whoever types the code has the mailbox: what they last chose counts.
 */
interface State {
  profiles: { id: string; username: string; locale: string; referral_code: string; verified?: boolean }[];
  sites: { profile_id: string; kind: string | null; theme: unknown; page: { profile: { username: string; displayName: string; locale: string } } }[];
  referrals: { inviter_id: string; invitee_id: string; state: string }[];
  /** Names the check calls free and the database then refuses: taken in between. */
  raced: string[];
  /** The check does not answer. */
  checkFails: boolean;
}
const state = vi.hoisted((): State => ({ profiles: [], sites: [], referrals: [], raced: [], checkFails: false }));

const PREPARED = vi.hoisted(() => ({ slug: "mila-page", username: "mila-berg", email: "mila@example.com" }));
vi.mock("@/features/previews/claim", () => ({
  findPrepared: ({ email, username, invite }: { email: string; username: string; invite?: string }) => {
    if (invite === PREPARED.slug && email !== PREPARED.email) return { kind: "mismatch" };
    if (email === PREPARED.email) {
      const page = { profile: { username: PREPARED.username, displayName: "Mila Berg", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [] };
      return { kind: "match", slug: PREPARED.slug, username: PREPARED.username, theme: { template: "marquee" }, page };
    }
    return { kind: username === PREPARED.username ? "reserved" : "none" };
  },
}));

type Row = Record<string, unknown>;
/** The few calls the code makes, over the rows above; a name or an invited account can be there only once. */
const db = {
  rpc: (name: string, { candidate }: { candidate: string }) => {
    expect(name).toBe("username_status");
    if (state.checkFails) return Promise.resolve({ data: null, error: { code: "", message: "TypeError: fetch failed" } });
    if (candidate === "mail") return Promise.resolve({ data: "reservedUsername", error: null });
    return Promise.resolve({ data: state.profiles.some(({ username }) => username === candidate) ? "usernameTaken" : "ok", error: null });
  },
  from: (table: "profiles" | "sites" | "referrals") => {
    const rows = state[table] as unknown as Row[];
    const where = (tests: ((row: Row) => boolean)[], change?: Row) => {
      const found = () => rows.filter((row) => tests.every((test) => test(row)));
      const run = () => {
        if (change && typeof change.username === "string" && state.raced.includes(change.username)) return { data: null, error: { code: "23505", message: "duplicate key value" } };
        if (change) for (const row of found()) Object.assign(row, change);
        return { data: null, error: null };
      };
      return {
        eq: (column: string, value: unknown) => where([...tests, (row) => row[column] === value], change),
        maybeSingle: () => Promise.resolve({ data: found()[0] ?? null, error: null }),
        then: (done: (value: unknown) => unknown) => Promise.resolve(run()).then(done),
      };
    };
    return {
      select: () => where([]),
      update: (change: Row) => where([], change),
      insert: (row: Row) => {
        rows.push(row);
        return Promise.resolve({ error: null });
      },
      upsert: (row: Row, options: { onConflict: string; ignoreDuplicates: boolean }) => {
        expect(options).toEqual({ onConflict: "invitee_id", ignoreDuplicates: true });
        if (!rows.some((other) => other.invitee_id === row.invitee_id)) rows.push({ state: "pending", ...row });
        return Promise.resolve({ error: null });
      },
    };
  },
} as unknown as Db;

const { ensureFirstSite } = await import("./first-site");

const user = (meta: object = {}, email = "nora@example.com") => ({ id: "u1", email, user_metadata: meta }) as unknown as User;
const start = (kind: string, displayName?: string) => ({ kind, theme: { template: kind }, displayName });
const site = () => state.sites[0];
const name = () => state.profiles[0]?.username;

beforeEach(() => {
  state.profiles = [
    { id: "u1", username: "nora", locale: "de", referral_code: "nnnnnnnn" },
    { id: "u2", username: "tom", locale: "de", referral_code: "tttttttt" },
    { id: "u3", username: "ida", locale: "de", referral_code: "jjjjjjjj" },
  ];
  state.sites = [];
  state.referrals = [];
  state.raced = [];
  state.checkFails = false;
});

describe("without newer choices (the one-click link, a password)", () => {
  it("makes the page from what the account was made with", async () => {
    await ensureFirstSite(db, user({ start: start("music") }));
    expect(name()).toBe("nora");
    expect(site()).toMatchObject({ kind: "music", theme: { template: "music" }, page: { profile: { username: "nora", displayName: "Nora", locale: "de" } } });
  });
});

describe("with the choices of the browser that typed the code", () => {
  it("takes the newer address, template, name and language", async () => {
    await ensureFirstSite(db, user({ start: start("music") }), { locale: "en", username: " Nora-Lind ", start: start("beauty", "Nora L.") });
    expect(state.profiles[0]).toMatchObject({ username: "nora-lind", locale: "en" });
    expect(site()).toMatchObject({ kind: "beauty", theme: { template: "beauty" }, page: { profile: { username: "nora-lind", displayName: "Nora L.", locale: "en" } } });
  });

  it("changes nothing when they are the same", async () => {
    await ensureFirstSite(db, user({ start: start("music") }), { locale: "de", username: "nora", start: start("music") });
    expect(state.profiles[0]).toEqual({ id: "u1", username: "nora", locale: "de", referral_code: "nnnnnnnn" });
    expect(site()).toMatchObject({ kind: "music", page: { profile: { username: "nora" } } });
  });

  it("keeps the first template when none was named the second time", async () => {
    await ensureFirstSite(db, user({ start: start("music") }), { username: "nora-lind" });
    expect(site()).toMatchObject({ kind: "music", page: { profile: { username: "nora-lind", displayName: "Nora Lind" } } });
  });

  it.each([
    ["somebody has it", "tom"],
    ["somebody was faster", "raced"],
    ["it is reserved", "mail"],
    ["it is no address", "n!"],
    ["it waits for its creator", PREPARED.username],
    ["nobody chose it: the form's own random one", "page-k3x9q2"],
  ])("keeps the first address when %s, and makes the page all the same", async (_why, wanted) => {
    state.raced = ["raced"];
    await ensureFirstSite(db, user(), { username: wanted, start: start("beauty") });
    expect(name()).toBe("nora");
    expect(site()).toMatchObject({ kind: "beauty", page: { profile: { username: "nora", displayName: "Nora" } } });
  });

  it("keeps the first address when nobody could say whether the newer one is free", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.checkFails = true;
    await ensureFirstSite(db, user(), { username: "nora-lind" });
    expect(name()).toBe("nora");
    expect(site()?.page.profile.username).toBe("nora");
  });

  it("leaves a page the team prepared, and its address, to its owner's e-mail address", async () => {
    state.profiles[0] = { id: "u1", username: PREPARED.username, locale: "de", referral_code: "nnnnnnnn" };
    await ensureFirstSite(db, user({}, PREPARED.email), { username: "something-else", start: start("beauty") });
    expect(name()).toBe(PREPARED.username);
    expect(site()).toMatchObject({ kind: null, theme: { template: "marquee" }, page: { profile: { username: PREPARED.username, displayName: "Mila Berg" } } });
  });

  it("never touches an account that has a page", async () => {
    const page = { profile_id: "u1", kind: "music", theme: {}, page: { profile: { username: "nora", displayName: "Nora", locale: "de" } } };
    state.sites = [page];
    await ensureFirstSite(db, user(), { locale: "en", username: "nora-lind", start: start("beauty"), ref: "tttttttt" });
    expect(state.sites).toEqual([page]);
    expect(state.profiles[0]).toMatchObject({ username: "nora", locale: "de" });
    expect(state.referrals).toEqual([]);
  });
});

describe("a friend's code that came with the newer choices", () => {
  const invite = (inviter: string, now = "pending") => ({ inviter_id: inviter, invitee_id: "u1", state: now });

  it("waits to be counted, as at a first sign-up", async () => {
    await ensureFirstSite(db, user(), { username: "nora", ref: "tttttttt" });
    expect(state.referrals).toEqual([invite("u2")]);
  });

  it("takes the place of the code from before", async () => {
    state.referrals = [invite("u3")];
    await ensureFirstSite(db, user(), { username: "nora", ref: "tttttttt" });
    expect(state.referrals).toEqual([invite("u2")]);
  });

  it("changes nothing that is decided, and names neither nobody nor oneself", async () => {
    state.referrals = [invite("u3", "rejected")];
    await ensureFirstSite(db, user(), { username: "nora", ref: "tttttttt" });
    expect(state.referrals).toEqual([invite("u3", "rejected")]);
    for (const ref of ["zzzzzzzz", "nnnnnnnn", "not a code"]) {
      state.referrals = [];
      state.sites = [];
      await ensureFirstSite(db, user(), { username: "nora", ref });
      expect(state.referrals, ref).toEqual([]);
    }
  });
});
