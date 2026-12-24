import type { User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  /** Calls the database does not answer: "<table> read by <column>", "<table> insert", "<table> update <column>", or "username_status". */
  down: string[];
  /** Another request of the same account (its e-mail's link beside the code) runs just before this one makes the page. */
  meanwhile: (() => void) | null;
}
const state = vi.hoisted((): State => ({ profiles: [], sites: [], referrals: [], raced: [], down: [], meanwhile: null }));

const PREPARED = vi.hoisted(() => ({ slug: "mila-page", username: "mila-berg", email: "mila@example.com", verified: false }));
vi.mock("@/features/previews/claim", () => ({
  findPrepared: ({ email, username, invite }: { email: string; username: string; invite?: string }) => {
    if (invite === PREPARED.slug && email !== PREPARED.email) return { kind: "mismatch" };
    if (email === PREPARED.email) {
      const page = { profile: { username: PREPARED.username, displayName: "Mila Berg", bio: "", avatar: { src: "none:", alt: "" }, verified: PREPARED.verified, locale: "de" }, blocks: [] };
      return { kind: "match", slug: PREPARED.slug, username: PREPARED.username, theme: { template: "marquee" }, page };
    }
    return { kind: username === PREPARED.username ? "reserved" : "none" };
  },
}));

type Row = Record<string, unknown>;
/** A statement past its time limit, as PostgREST answers it. */
const LATE = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
const DUPLICATE = { data: null, error: { code: "23505", message: "duplicate key value" } };
/** The address and the badge on a page always come from the profile, whoever writes the page (`sites_guard`). */
const guarded = (row: Row): Row => {
  const page = row.page as State["sites"][number]["page"];
  const owner = state.profiles.find(({ id }) => id === row.profile_id);
  return { ...row, page: { ...page, profile: { ...page.profile, username: owner?.username ?? "", verified: owner?.verified ?? false } } };
};
/** The few calls the code makes, over the rows above; a name, a page or an invited account can be there only once. */
const db = {
  rpc: (name: string, { candidate }: { candidate: string }) => {
    expect(name).toBe("username_status");
    if (state.down.includes(name)) return Promise.resolve(LATE);
    if (candidate === "mail") return Promise.resolve({ data: "reservedUsername", error: null });
    return Promise.resolve({ data: state.profiles.some(({ username }) => username === candidate) ? "usernameTaken" : "ok", error: null });
  },
  from: (table: "profiles" | "sites" | "referrals") => {
    const rows = state[table] as unknown as Row[];
    const where = (tests: ((row: Row) => boolean)[], change?: Row, by = "") => {
      const found = () => rows.filter((row) => tests.every((test) => test(row)));
      const run = () => {
        if (change && Object.keys(change).some((column) => state.down.includes(`${table} update ${column}`))) return LATE;
        if (change && typeof change.username === "string" && state.raced.includes(change.username)) return DUPLICATE;
        if (change) for (const row of found()) Object.assign(row, table === "sites" ? guarded({ ...row, ...change }) : change);
        return { data: null, error: null };
      };
      return {
        eq: (column: string, value: unknown) => where([...tests, (row) => row[column] === value], change, column),
        maybeSingle: () => Promise.resolve(state.down.includes(`${table} read by ${by}`) ? LATE : { data: found()[0] ?? null, error: null }),
        then: (done: (value: unknown) => unknown) => Promise.resolve(run()).then(done),
      };
    };
    return {
      select: () => where([]),
      update: (change: Row) => where([], change),
      insert: (row: Row) => {
        state.meanwhile?.();
        if (state.down.includes(`${table} insert`)) return Promise.resolve(LATE);
        if (rows.some((other) => other.profile_id === row.profile_id)) return Promise.resolve(DUPLICATE);
        rows.push(guarded(row));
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
  state.down = [];
  state.meanwhile = null;
  PREPARED.verified = false;
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** What the log says of a call that failed: a line of our own and the database's code, never its words. */
const listen = () => vi.spyOn(console, "error").mockImplementation(() => undefined);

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

  // Also nobody else's: whoever asked first for this mailbox may have been a stranger, with a name of their own for the page.
  it.each([["an address", "nora-lind", "nora-lind", "Nora Lind"], ["none either", "page-k3x9q2", "nora", "Nora"]])("a sign-up without a template is a choice as well: nothing of the first one's stays (with %s)", async (_what, wanted, username, displayName) => {
    await ensureFirstSite(db, user({ start: start("music", "Rude Words") }), { username: wanted });
    expect(site()).toMatchObject({ kind: null, theme: { template: "nocturne" }, page: { profile: { username, displayName } } });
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

  it.each([["whether the newer one is free", "username_status", "latest address not checked"], ["to give it", "profiles update username", "latest address not taken"]])("keeps the first address when the database did not answer %s", async (_what, call, line) => {
    const log = listen();
    state.down = [call];
    await ensureFirstSite(db, user(), { username: "nora-lind" });
    expect(name()).toBe("nora");
    expect(site()?.page.profile).toMatchObject({ username: "nora", displayName: "Nora" });
    expect(log.mock.calls).toEqual([[line, "57014"]]);
  });

  it("keeps the first language, on the account and on the page, when the newer one could not be kept", async () => {
    const log = listen();
    state.down = ["profiles update locale"];
    await ensureFirstSite(db, user(), { locale: "en", username: "nora-lind" });
    expect(state.profiles[0]).toMatchObject({ username: "nora-lind", locale: "de" });
    expect(site()?.page.profile).toMatchObject({ username: "nora-lind", locale: "de" });
    expect(log.mock.calls).toEqual([["latest language not kept", "57014"]]);
  });

  it("leaves a page the team prepared, and its address, to its owner's e-mail address", async () => {
    state.profiles[0] = { id: "u1", username: PREPARED.username, locale: "de", referral_code: "nnnnnnnn" };
    await ensureFirstSite(db, user({}, PREPARED.email), { username: "something-else", start: start("beauty") });
    expect(name()).toBe(PREPARED.username);
    expect(site()).toMatchObject({ kind: null, theme: { template: "marquee" }, page: { profile: { username: PREPARED.username, displayName: "Mila Berg" } } });
  });

  it("shows the badge of a creator the team has verified on the prepared page from the start", async () => {
    PREPARED.verified = true;
    state.profiles[0] = { id: "u1", username: PREPARED.username, locale: "de", referral_code: "nnnnnnnn" };
    await ensureFirstSite(db, user({}, PREPARED.email));
    expect(state.profiles[0].verified).toBe(true);
    expect(site()?.page.profile).toMatchObject({ verified: true });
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

describe("only the request that makes the page changes the account", () => {
  const newer = { locale: "en", username: "nora-lind", start: start("beauty"), ref: "tttttttt" } as const;
  const theirs = () => ({ profile_id: "u1", kind: "music", theme: {}, page: { profile: { username: "nora", displayName: "Nora", locale: "de" } } });
  const untouched = () => {
    expect(state.profiles[0]).toMatchObject({ username: "nora", locale: "de" });
    expect(state.referrals).toEqual([]);
  };

  // No answer is not "no page": a finished account lost its address, its language and an invite to one slow read.
  it("changes nothing when nobody could say whether there is a page", async () => {
    const log = listen();
    state.sites = [theirs()];
    state.down = ["sites read by profile_id"];
    await ensureFirstSite(db, user(), newer);
    expect(state.sites).toEqual([theirs()]);
    untouched();
    expect(log.mock.calls).toEqual([["first site not looked for", "57014"]]);
  });

  it("changes nothing when another request was faster: the link of an e-mail beside its code", async () => {
    const log = listen();
    state.meanwhile = () => state.sites.push(theirs());
    await ensureFirstSite(db, user(), newer);
    expect(state.sites).toEqual([theirs()]);
    untouched();
    expect(log).not.toHaveBeenCalled();
  });

  it.each([["the account could not be read", "profiles read by id", "first site without its account"], ["the page could not be written", "sites insert", "first site failed"]])("changes nothing when %s, and says so", async (_what, call, line) => {
    const log = listen();
    state.down = [call];
    await ensureFirstSite(db, user(), newer);
    expect(state.sites).toEqual([]);
    untouched();
    expect(log.mock.calls).toEqual([[line, "57014"]]);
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

  // It carries the friend's code of the request it answers, and proves the mailbox as the code does.
  it("counts with the one-click link too, which knows nothing else of the newer choices", async () => {
    state.referrals = [invite("u3")];
    await ensureFirstSite(db, user({ start: start("music", "Nora L.") }), { ref: "tttttttt" });
    expect(state.referrals).toEqual([invite("u2")]);
    expect(site()).toMatchObject({ kind: "music", page: { profile: { username: "nora", displayName: "Nora L.", locale: "de" } } });
  });

  it("says so when nobody could look the friend up", async () => {
    const log = listen();
    state.down = ["profiles read by referral_code"];
    await ensureFirstSite(db, user(), { username: "nora", ref: "tttttttt" });
    expect(site()?.page.profile.username).toBe("nora");
    expect(state.referrals).toEqual([]);
    expect(log.mock.calls).toEqual([["invite not noted", "57014"]]);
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
