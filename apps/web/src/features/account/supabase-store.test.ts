import type { Block, Page } from "@linkyo/blocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasUnpublished, releaseCopy } from "@/features/publishing/release";
import type * as Flags from "@/lib/flags";

import type { Site } from "./types";
import { QUIET } from "./visitor-news";

/**
 * The save guard (ADR 0088): the store writes the page only while the row still has the
 * version it read or last saved. Against an in-memory stand-in for the `sites` row that behaves as
 * Postgres does: every write gets a new `updated_at`, `sites_guard` writes the account's address and
 * badge into the page, and a filter on `updated_at` that no longer matches changes nothing.
 */

/** The way to Storage: each picture that set out, and whose folder it was for. */
const storage = vi.hoisted(() => ({ sent: [] as { owner: string | null; picture: string }[], answer: (): Promise<string> => Promise.reject(new Error("no uploads in this test")) }));
vi.mock("@/features/app/media-upload", () => ({
  mediaDepsFor: (owner: string) => ({ userId: () => Promise.resolve(owner) }),
  uploadDataUrl: async (picture: string, deps?: { userId: () => Promise<string> }) => {
    // Without an owner the folder is that of whoever is signed in by the time the session can be read.
    storage.sent.push({ owner: deps ? await deps.userId() : null, picture });
    return storage.answer();
  },
}));

/** Manual publishing (ADR 0098) and bookings (ADR 0110) in this build; one case imports the store again without the first. */
const flags = vi.hoisted(() => ({ manualPublishing: true, bookings: false }));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get manualPublishingEnabled() {
    return flags.manualPublishing;
  },
  get bookingsEnabled() {
    return flags.bookings;
  },
}));

/** The bookings' part of the data export (features/app/bookings/account-export.ts): how often it was loaded, and for which language. */
const bookings = vi.hoisted(() => ({ loaded: 0, langs: [] as string[], answer: (): Promise<unknown> => Promise.resolve({ services: [{ title: "Beratung" }] }) }));
vi.mock("@/features/app/bookings/account-export", () => {
  bookings.loaded += 1;
  return {
    accountBookings: (lang: string) => {
      bookings.langs.push(lang);
      return bookings.answer();
    },
  };
});

/** Every word to the server about the public page (./visitor-news.ts), and what it answers: `fetch` in here is the page's own save. */
const server = vi.hoisted(() => ({ told: [] as { token: string; late?: boolean }[], answer: (): Promise<{ ok: boolean; again?: number }> => Promise.resolve({ ok: true }) }));
vi.mock("@/features/creator/refresh", () => ({
  tellServer: (token: string, body: { late?: boolean }) => {
    server.told.push({ token, ...body });
    return server.answer();
  },
}));

const { HIDDEN_WAIT, NEWS_LIMIT, READ_BACK_LIMIT, RELEASE_REFRESH, STORED_LIMIT, SupabaseAccountStore, fromRow } = await import("./supabase-store");
const { registerPendingEdits } = await import("./pending-edits");

type Row = Record<string, unknown> & { profile_id: string; page: Record<string, unknown>; updated_at: string };
/** A row of site_releases as the embed answers it. */
interface ReleaseRow {
  page: Record<string, unknown>;
  theme: Record<string, unknown>;
  published_at: string;
}
/** A request to POST /api/account/publish. */
interface PublishRequest {
  action: string;
  expected?: string;
}

const ID = "0f4c5a3e-1111-4222-8333-444455556666";
const link = (id: string, title = id): Block => ({ id, type: "link", title, url: `https://example.com/${id}`, visible: true, highlight: false });
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

class FakeDb {
  profile = { id: ID, username: "mira", locale: "de", status: "active", created_at: "2026-11-01T00:00:00+00:00", verified: false };
  clock = 0;
  row: Row;
  /** Row-level security turns writes down (a suspended account): 0 rows, nothing changes. */
  refuseWrites = false;
  /** The server answers writes with an error (offline, a timeout). */
  failWrites = false;
  /** The HTTP status of a failed write: 0 (no answer, as PostgREST's client reports it), 5xx, or 4xx (PostgREST refused it). */
  failStatus = 0;
  /** The write reaches the database, but its answer is an error (the connection dropped on the way back). */
  loseAnswers = false;
  /** The status of that lost answer: 0 (no answer at all) or a server error (5xx) whose write landed. */
  lostStatus = 0;
  /**
   * Reads fail (the connection is gone): `true` for all, or a function asked before each attempt. As
   * postgrest-js 2.119 does, a failed read is tried again after 1, 2 and 4 s (7 s in all) unless the
   * query asked `.retry(false)`.
   */
  failReads: boolean | (() => boolean) = false;
  /** The account's own row cannot be read: the status of that answer (0: none came at all). */
  failProfile: number | null = null;
  /** The account has no page row yet; what is then inserted, and whether the database turns it down. */
  noRow = false;
  refuseInsert = false;
  inserts: Record<string, unknown>[] = [];
  signOuts = 0;
  /** Reads never answer (a connection that hangs, also for a retried attempt) until the query's abort signal ends them. */
  hangReads = false;
  /** Reads answer this many ms late, with the row as it is then (a slow connection). */
  readDelay = 0;
  /** The session ended (signed out): row-level security lets no write through any more. */
  signedOut = false;
  /** Holds writes: "answer" applies them at once but holds the answer, "apply" holds both until `release()`. */
  hold: "answer" | "apply" | null = null;
  private held: { land: () => unknown; resolve: (answer: unknown) => void }[] = [];
  release() {
    this.hold = null;
    for (const write of this.held.splice(0)) write.resolve(write.land());
  }
  /** The tab is gone: the held writes reach the database, but no code is left to read their answers. */
  land() {
    for (const write of this.held.splice(0)) write.land();
  }
  writes: { filters: Record<string, unknown>; values: Record<string, unknown> }[] = [];
  authListener: ((event: string, session: unknown) => void) | null = null;
  /** The account's published copy (site_releases, ADR 0098): null while manual publishing is off. */
  published: ReleaseRow | null = null;
  /** The database has site_releases (this migration is applied); without it an embed answers PGRST200. */
  releaseTable = true;
  /** The columns each read of the row asked for. */
  selects: string[] = [];
  private publishes = 0;

  constructor(blocks: Block[] = [link("a"), link("b")]) {
    this.row = {
      profile_id: ID,
      kind: null,
      onboarded: true,
      theme: { template: "nocturne" },
      page: { profile: { username: "mira", displayName: "Mira", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks },
      legal: { name: "", address: "", email: "", phone: "" },
      prepared: null,
      updated_at: this.stamp(),
    };
  }

  stamp(): string {
    this.clock += 1;
    return `2026-11-26T10:00:00.${String(this.clock).padStart(6, "0")}+00:00`;
  }

  /** What sites_guard does on every write: the account's address and badge, and a new version. */
  write(values: Record<string, unknown>) {
    const next = { ...this.row, ...clone(values) } as Row;
    const profile = next.page.profile as Record<string, unknown>;
    next.page = { ...next.page, profile: { ...profile, username: this.profile.username, verified: this.profile.verified } };
    next.updated_at = this.stamp();
    this.row = next;
  }

  /** Someone else changes the page (another tab, the iPhone app). */
  elsewhere(blocks: Block[]) {
    this.write({ page: { ...this.row.page, blocks } });
  }

  blocks(): string[] {
    return (this.row.page.blocks as Block[]).map((block) => block.id);
  }

  /** What release_copy stores: the row's page without the live settings, and its theme, stamped now. */
  copy(): ReleaseRow {
    this.publishes += 1;
    return {
      page: releaseCopy(clone(this.row.page) as unknown as Page),
      theme: clone(this.row.theme) as Record<string, unknown>,
      published_at: `2026-11-26T12:00:00.${String(this.publishes).padStart(6, "0")}+00:00`,
    };
  }

  /** A read of the row as PostgREST answers `columns`: the published copy embedded when asked for (PGRST200 without the table). */
  readAnswer(columns: string) {
    if (this.noRow) return { data: null, error: null };
    if (!columns.includes("site_releases")) return { data: clone(this.row), error: null };
    if (!this.releaseTable) {
      return { data: null, error: { code: "PGRST200", message: "Could not find a relationship between 'sites' and 'site_releases' in the schema cache" }, status: 400 };
    }
    const release = clone(this.published);
    return { data: columns.startsWith("release:") ? { release } : { ...clone(this.row), release }, error: null };
  }

  /** POST /api/account/publish as the route and its SQL functions answer it (start, publish_my_page, stop). */
  publishing(request: PublishRequest): { status: number; body: Record<string, unknown> } {
    const refused = (error: string, extra: Record<string, unknown> = {}) => ({ status: 409, body: { ok: false, error, ...extra } });
    if (!this.releaseTable) return refused("unavailable");
    if (request.action === "start") {
      if (this.row.onboarded !== true) return refused("notReady");
      this.published ??= this.copy();
      return { status: 200, body: { ok: true, publishedAt: this.published.published_at } };
    }
    if (request.expected !== this.row.updated_at) return refused("stale", { updatedAt: this.row.updated_at });
    if (!this.published) return refused("notManual");
    if (request.action === "publish") {
      this.published = this.copy();
      return { status: 200, body: { ok: true, publishedAt: this.published.published_at } };
    }
    this.published = null;
    return { status: 200, body: { ok: true, publishedAt: null } };
  }

  client() {
    const query = (table: string) => {
      const filters: Record<string, unknown> = {};
      let values: Record<string, unknown> | null = null;
      let inserted: Record<string, unknown> | null = null;
      let columns = "*";
      let retry = true;
      let signal: AbortSignal | null = null;
      const failingNow = () => (typeof this.failReads === "function" ? this.failReads() : this.failReads);
      const hangingNow = () => this.hangReads;
      /** `failing`: whether this read attempt fails (asked once per attempt by `read`). */
      const run = (failing = !values && failingNow()) => {
        if (table === "profiles") return this.failProfile === null ? { data: this.profile, error: null } : { data: null, error: { message: "TypeError: fetch failed" }, status: this.failProfile };
        if (inserted) {
          this.inserts.push(inserted);
          if (this.refuseInsert) return { data: null, error: { message: "TypeError: fetch failed" }, status: 0 };
          this.noRow = false;
          this.write(inserted);
          return { data: clone(this.row), error: null };
        }
        if (values) {
          if (this.failWrites) return { data: null, error: { message: "TypeError: fetch failed" }, status: this.failStatus };
          this.writes.push({ filters: { ...filters }, values });
          const matches = filters.profile_id === this.row.profile_id && (!("updated_at" in filters) || filters.updated_at === this.row.updated_at);
          if (!matches || this.refuseWrites || this.signedOut) return { data: null, error: null };
          this.write(values);
          if (this.loseAnswers) return { data: null, error: { message: "TypeError: Load failed" }, status: this.lostStatus };
          return { data: { page: clone(this.row.page), updated_at: this.row.updated_at }, error: null };
        }
        if (failing) return { data: null, error: { message: "TypeError: fetch failed" }, status: 0 };
        return this.readAnswer(columns);
      };
      /** Waits `ms` (null: for ever) unless the query's signal aborts first. */
      const wait = (ms: number | null) =>
        new Promise<"time" | "aborted">((resolve) => {
          if (signal?.aborted) {
            resolve("aborted");
            return;
          }
          const timer = ms === null ? null : setTimeout(() => resolve("time"), ms);
          signal?.addEventListener("abort", () => {
            if (timer !== null) clearTimeout(timer);
            resolve("aborted");
          });
        });
      const aborted = { data: null, error: { message: "AbortError: signal is aborted without reason" }, status: 0 };
      /** A read as postgrest-js runs it: tried again after 1, 2 and 4 s when it fails, unless `.retry(false)`. */
      const read = async () => {
        if (table === "sites") this.selects.push(columns);
        if (this.hangReads) {
          await wait(null);
          return aborted;
        }
        if (this.readDelay > 0 && (await wait(this.readDelay)) === "aborted") return aborted;
        if (table === "profiles") return run(false);
        for (let attempt = 0; ; attempt += 1) {
          const failing = failingNow();
          if (!failing || !retry || attempt === 3) return run(failing);
          if ((await wait(1_000 * 2 ** attempt)) === "aborted") return aborted;
          // Each attempt is a request of its own: a connection that hangs by now never answers it.
          if (hangingNow()) {
            await wait(null);
            return aborted;
          }
        }
      };
      const chain = {
        select: (asked?: string) => {
          if (!values) columns = asked ?? "*";
          return chain;
        },
        insert: (row: Record<string, unknown>) => {
          inserted = row;
          return chain;
        },
        update: (next: Record<string, unknown>) => {
          values = next;
          return chain;
        },
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return chain;
        },
        retry: (enabled: boolean) => {
          retry = enabled;
          return chain;
        },
        abortSignal: (value: AbortSignal) => {
          signal = value;
          return chain;
        },
        maybeSingle: () => {
          if (!values) return read();
          if (!this.hold) return Promise.resolve(run());
          if (this.hold === "answer") {
            const answer = run();
            return new Promise((resolve) => this.held.push({ land: () => answer, resolve }));
          }
          let landed: { answer: unknown } | null = null;
          const land = () => (landed ??= { answer: run() }).answer;
          return new Promise((resolve) => this.held.push({ land, resolve }));
        },
        single: () => Promise.resolve(run()),
      };
      return chain;
    };
    return {
      from: query,
      rpc: (name: string, args: { candidate?: string } = {}) => {
        if (name !== "change_username" || !args.candidate) return Promise.resolve({ data: null, error: null });
        // As the database function does: the account's address, then the page row (a new version).
        this.profile.username = args.candidate;
        this.write({});
        return Promise.resolve({ data: "ok", error: null });
      },
      auth: {
        onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
          this.authListener = listener;
          return { data: { subscription: { unsubscribe: () => undefined } } };
        },
        signOut: () => {
          this.signOuts += 1;
          this.signedOut = true;
          this.authListener?.("SIGNED_OUT", null);
          return Promise.resolve({ error: null });
        },
        getSession: () => Promise.resolve({ data: { session: this.signedOut ? null : { access_token: "token", user: { id: ID, email: "mira@example.com" } } } }),
      },
    };
  }
}

const listeners = new Map<string, () => void>();
const page = { focused: true };
/** The tab as the store finds it: on screen or not, and whether its window has the focus. */
const showing = (visibilityState: "visible" | "hidden") => vi.stubGlobal("document", { visibilityState, hasFocus: () => page.focused });

beforeEach(() => {
  vi.useFakeTimers();
  server.told = [];
  server.answer = () => Promise.resolve({ ok: true });
  storage.sent = [];
  storage.answer = () => Promise.reject(new Error("no uploads in this test"));
  listeners.clear();
  vi.stubGlobal("window", {
    setTimeout: (handler: () => void, delay: number) => setTimeout(handler, delay),
    clearTimeout: (timer: number) => {
      clearTimeout(timer);
    },
    addEventListener: (name: string, handler: () => void) => listeners.set(name, handler),
    location: { origin: "http://localhost" },
  });
  page.focused = true;
  showing("visible");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function signedIn(db: FakeDb) {
  const store = new SupabaseAccountStore(() => db.client() as never, () => Promise.resolve({ device: { type: "desktop", os: "", browser: "" }, deviceId: "dev_000000000000" }));
  store.subscribe(() => undefined);
  db.authListener?.("SIGNED_IN", { user: { id: ID, email: "mira@example.com" }, access_token: "token" });
  await vi.advanceTimersByTimeAsync(0);
  const snapshot = store.getSnapshot();
  if (snapshot.status !== "signedIn") throw new Error("not signed in");
  return store;
}

const site = (store: InstanceType<typeof SupabaseAccountStore>): Site => {
  const snapshot = store.getSnapshot();
  if (snapshot.status !== "signedIn") throw new Error("not signed in");
  return snapshot.site;
};
const ids = (store: InstanceType<typeof SupabaseAccountStore>) => site(store).page.blocks.map((block) => block.id);
const addLink = (store: InstanceType<typeof SupabaseAccountStore>, id: string) =>
  store.updateSite((current) => ({ ...current, page: { ...current.page, blocks: [...current.page.blocks, link(id)] } }));
const snapshotOf = (store: InstanceType<typeof SupabaseAccountStore>) => {
  const snapshot = store.getSnapshot();
  if (snapshot.status !== "signedIn") throw new Error("not signed in");
  return snapshot;
};

describe("an account that cannot be read", () => {
  /** A tab that opens with a session, whatever its first reads bring. */
  async function opened(db: FakeDb) {
    const store = new SupabaseAccountStore(() => db.client() as never, () => Promise.resolve({ device: { type: "desktop", os: "", browser: "" }, deviceId: "dev_000000000000" }));
    store.subscribe(() => undefined);
    db.authListener?.("SIGNED_IN", { user: { id: ID, email: "mira@example.com" }, access_token: "token" });
    // The site's read tries again for 7 s before it gives up.
    await vi.advanceTimersByTimeAsync(8_000);
    return store;
  }
  const UNREAD = { status: "loading", failed: true };

  it.each([0, 500, 503])("its own row (status %i): stays signed in, says so, and is there after reading again", async (status) => {
    const db = new FakeDb();
    db.failProfile = status;
    const store = await opened(db);
    expect(store.getSnapshot()).toEqual(UNREAD);
    expect([db.signOuts, db.inserts]).toEqual([0, []]);
    // Still not there: the same answer, and nothing is drawn anew.
    const before = store.getSnapshot();
    await store.reload();
    expect(store.getSnapshot()).toBe(before);
    db.failProfile = null;
    await store.reload();
    expect(ids(store)).toEqual(["a", "b"]);
    expect(db.signOuts).toBe(0);
  });

  it("its page: says so, and never writes a blank page over the one it could not see", async () => {
    const db = new FakeDb();
    db.failReads = true;
    const store = await opened(db);
    expect(store.getSnapshot()).toEqual(UNREAD);
    expect([db.signOuts, db.inserts]).toEqual([0, []]);
    db.failReads = false;
    await store.reload();
    expect(ids(store)).toEqual(["a", "b"]);
  });

  it("a session the database does not accept is over, and so is that of an account that is gone or suspended", async () => {
    for (const end of [(db: FakeDb) => (db.failProfile = 401), (db: FakeDb) => (db.profile.status = "suspended"), (db: FakeDb) => (db.profile = null as never)]) {
      const db = new FakeDb();
      end(db);
      const store = await opened(db);
      expect(db.signOuts).toBe(1);
      expect(store.getSnapshot()).toEqual({ status: "signedOut" });
      expect(db.inserts).toEqual([]);
    }
  });

  it("an account without a page still gets its first one; when that fails, it is asked for again", async () => {
    const db = new FakeDb();
    Object.assign(db, { noRow: true, refuseInsert: true });
    const store = await opened(db);
    expect(store.getSnapshot()).toEqual(UNREAD);
    db.refuseInsert = false;
    await store.reload();
    expect(store.getSnapshot()).toMatchObject({ status: "signedIn", account: { username: "mira" } });
    expect(db.inserts).toHaveLength(2);
  });
});

describe("the save guard", () => {
  it("writes only over the version it read, and builds the next save on the version it saved", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const read = db.row.updated_at;
    expect(snapshotOf(store).baseUpdatedAt).toBe(read);
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.writes[0]?.filters).toEqual({ profile_id: ID, updated_at: read });
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.writes[1]?.filters.updated_at).not.toBe(read);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(snapshotOf(store).baseUpdatedAt).toBe(db.row.updated_at);
  });

  it("never refuses its own rapid edits (one tab, a save still on its way)", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    for (const id of ["c", "d", "e", "f", "g", "h"]) {
      addLink(store, id);
      await vi.advanceTimersByTimeAsync(150 + Math.floor(Math.random() * 400));
    }
    await store.flush();
    expect(db.blocks()).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(snapshotOf(store).conflicts).toBe(0);
    expect(snapshotOf(store).revision).toBe(0);
    expect(snapshotOf(store).sync).toBe("saved");
  });

  it("refuses a save over a newer version: the newer page loads, the change here is dropped and counted", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    // Tab A (or the iPhone app) saves first; this tab still has the old version.
    db.elsewhere([link("a"), link("b"), link("from-elsewhere")]);
    addLink(store, "stale");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "from-elsewhere"]);
    expect(ids(store)).toEqual(["a", "b", "from-elsewhere"]);
    const snapshot = snapshotOf(store);
    expect(snapshot.conflicts).toBe(1);
    expect(snapshot.revision).toBe(1);
    expect(snapshot.sync).toBe("saved");
    expect(snapshot.baseUpdatedAt).toBe(db.row.updated_at);
    // No retry loop: nothing more is sent, and the next change saves over the newer version.
    const sent = db.writes.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.writes).toHaveLength(sent);
    addLink(store, "next");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "from-elsewhere", "next"]);
    expect(snapshotOf(store).conflicts).toBe(1);
  });

  it("keeps a change when only what the server owns changed meanwhile (a new address, the badge)", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    // change_username and the team's badge rewrite the row: a new version, the same page otherwise.
    db.profile.username = "mira-okafor";
    db.profile.verified = true;
    db.write({});
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    await store.flush();
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    expect((db.row.page.profile as Record<string, unknown>).username).toBe("mira-okafor");
    expect(snapshotOf(store).conflicts).toBe(0);
    expect(snapshotOf(store).revision).toBe(0);
  });

  it("retries a write the database turned down without a newer version (a suspended account), never as a conflict", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.refuseWrites = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    expect(snapshotOf(store).sync).toBe("error");
    expect(snapshotOf(store).conflicts).toBe(0);
    expect(ids(store)).toEqual(["a", "b", "c"]);
    db.refuseWrites = false;
    await vi.advanceTimersByTimeAsync(2_500);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    expect(snapshotOf(store).sync).toBe("saved");
  });

  it("the keepalive save on leaving carries the guard, and its answer is the next version", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const read = db.row.updated_at;
    const fetches: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      fetches.push({ url, init });
      db.write(JSON.parse(init.body as string) as Record<string, unknown>);
      return Promise.resolve(new Response(JSON.stringify([{ updated_at: db.row.updated_at }]), { status: 200 }));
    });
    addLink(store, "c");
    listeners.get("pagehide")?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetches).toHaveLength(1);
    expect(fetches[0]?.url).toContain(`updated_at=eq.${encodeURIComponent(read)}`);
    expect(fetches[0]?.init.keepalive).toBe(true);
    expect(new Headers(fetches[0]?.init.headers).get("Prefer")).toBe("return=representation");
    // The tab came back (a phone switching apps): the next change builds on the keepalive's version.
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(snapshotOf(store).conflicts).toBe(0);
  });
});

describe("closing the tab: the keepalive save is the last code that runs", () => {
  /**
   * The keepalive PATCH against the stand-in row, as PostgREST applies it: `updated_at=eq.` or `gte.`
   * (the stand-in's versions sort as text). A closed tab never reads the answer, so none comes back.
   */
  const keepalive = (db: FakeDb) => {
    const sent: string[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push(url);
      const guard = new URL(url, "http://localhost").searchParams.get("updated_at") ?? "";
      const [operator, version = ""] = guard.split(/\.(.*)/s);
      const matches = guard === "" || (operator === "eq" ? db.row.updated_at === version : operator === "gte" && db.row.updated_at >= version);
      if (matches) db.write(JSON.parse(init.body as string) as Record<string, unknown>);
      return new Promise<Response>(() => undefined);
    });
    return sent;
  };
  /** The tab is closed: its last events run, and nothing of it after that (no timers, no answers). */
  const close = () => {
    showing("hidden");
    listeners.get("visibilitychange")?.();
    listeners.get("pagehide")?.();
  };

  it("a save on its way lands first, then the keepalive with the change made meanwhile: both are kept", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const read = db.row.updated_at;
    const sent = keepalive(db);
    db.hold = "answer";
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    addLink(store, "d");
    close();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(`updated_at=gte.${encodeURIComponent(read)}`);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
  });

  it("the keepalive lands first, then the save that was on its way: the save changes nothing", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    keepalive(db);
    db.hold = "apply";
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    addLink(store, "d");
    close();
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    db.land();
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
  });

  it("a save landed but its answer was lost; the change made after it is kept on closing", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepalive(db);
    // The connection dropped right after the write landed: its answer and the read-back are lost.
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    expect(snapshotOf(store).sync).toBe("error");
    addLink(store, "d");
    close();
    expect(sent[0]).toContain("updated_at=gte.");
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
  });

  it("after an address change, a change made just before closing is kept (the base follows the address)", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepalive(db);
    await expect(store.changeUsername("mira-okafor")).resolves.toEqual({ ok: true });
    await vi.advanceTimersByTimeAsync(0);
    const renamed = db.row.updated_at;
    expect(snapshotOf(store).baseUpdatedAt).toBe(renamed);
    addLink(store, "c");
    close();
    expect(sent[0]).toContain(`updated_at=eq.${encodeURIComponent(renamed)}`);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    expect((db.row.page.profile as Record<string, unknown>).username).toBe("mira-okafor");
  });

  it("with nothing on its way, the keepalive keeps the exact guard: a newer page from elsewhere is not overwritten", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepalive(db);
    db.elsewhere([link("a"), link("from-elsewhere")]);
    addLink(store, "stale");
    close();
    expect(sent[0]).toContain("updated_at=eq.");
    expect(db.blocks()).toEqual(["a", "from-elsewhere"]);
  });
});

describe("hidden, not closed (a tab switch, a phone switching apps): never the loose guard", () => {
  /**
   * The keepalive PATCH as PostgREST runs it, `eq.` or `gte.`, answered to a tab that is still there:
   * the new version, or no row when the guard refused it. `guards` records each guard's operator.
   */
  const alive = (db: FakeDb) => {
    const guards: string[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      const guard = new URL(url, "http://localhost").searchParams.get("updated_at") ?? "";
      const [operator = "", version = ""] = guard.split(/\.(.*)/s);
      guards.push(operator);
      const matches = guard === "" || (operator === "eq" ? db.row.updated_at === version : operator === "gte" && db.row.updated_at >= version);
      if (matches) db.write(JSON.parse(init.body as string) as Record<string, unknown>);
      return Promise.resolve(new Response(JSON.stringify(matches ? [{ updated_at: db.row.updated_at }] : []), { status: 200 }));
    });
    return guards;
  };
  /** Hidden, and it stays hidden until `show()`. */
  const hide = () => {
    showing("hidden");
    listeners.get("visibilitychange")?.();
  };
  const show = () => {
    showing("visible");
    listeners.get("visibilitychange")?.();
  };

  it("hidden while a save is on its way: nothing goes until its answer, then the rest with the exact guard on the version it answered", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = alive(db);
    db.hold = "answer";
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    addLink(store, "d");
    hide();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(guards).toEqual([]);
    const landed = db.row.updated_at;
    db.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(guards).toEqual(["eq"]);
    expect(db.writes).toHaveLength(1);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(snapshotOf(store).baseUpdatedAt).toBe(db.row.updated_at);
    expect(db.row.updated_at > landed).toBe(true);
    show();
    addLink(store, "e");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "c", "d", "e"]);
    expect(snapshotOf(store).conflicts).toBe(0);
  });

  it("two tabs: B (stale) is hidden while its save is on its way; A's change is kept and B shows the newer page with the toast", async () => {
    // The reviewer's "window" (N12): before, B's hidden tab sent `updated_at >= base` at once, which
    // overwrote A's newer page when B's own save was refused.
    const db = new FakeDb();
    const tabA = await signedIn(db);
    const tabB = await signedIn(db);
    const guards = alive(db);
    addLink(tabA, "fromA");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "fromA"]);
    db.hold = "apply";
    addLink(tabB, "fromB1");
    await vi.advanceTimersByTimeAsync(450);
    addLink(tabB, "fromB2");
    hide();
    await vi.advanceTimersByTimeAsync(1_000);
    db.release();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(guards).not.toContain("gte");
    expect(db.blocks()).toEqual(["a", "b", "fromA"]);
    expect(ids(tabA)).toEqual(["a", "b", "fromA"]);
    // Back on screen, B shows the newest page and has counted the conflict (its toast).
    show();
    expect(ids(tabB)).toEqual(["a", "b", "fromA"]);
    expect(snapshotOf(tabB).conflicts).toBe(1);
    expect(snapshotOf(tabA).conflicts).toBe(0);
  });

  it("hidden while a lost answer is read back: it waits for the read-back, then the exact guard on the version it found", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = alive(db);
    db.loseAnswers = true;
    db.readDelay = 1_000;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(450);
    db.loseAnswers = false;
    addLink(store, "d");
    hide();
    await vi.advanceTimersByTimeAsync(900);
    expect(guards).toEqual([]);
    db.readDelay = 0;
    await vi.advanceTimersByTimeAsync(200);
    expect(guards).toEqual(["eq"]);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(snapshotOf(store).sync).toBe("saved");
    expect(snapshotOf(store).conflicts).toBe(0);
  });

  it(`a slow answer: after ${String(HIDDEN_WAIT)} ms the rest goes with the exact guard; refused as this tab's own, it goes again after that answer`, async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = alive(db);
    db.hold = "answer";
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    addLink(store, "d");
    hide();
    await vi.advanceTimersByTimeAsync(HIDDEN_WAIT - 10);
    expect(guards).toEqual([]);
    await vi.advanceTimersByTimeAsync(10);
    // Exact: c (this tab's own, still without an answer) is in the row, so it is refused, never a conflict.
    expect(guards).toEqual(["eq"]);
    await vi.advanceTimersByTimeAsync(100);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    expect(snapshotOf(store).conflicts).toBe(0);
    // c's answer comes at last: d goes as a normal save on its version.
    db.release();
    await vi.advanceTimersByTimeAsync(100);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(snapshotOf(store).baseUpdatedAt).toBe(db.row.updated_at);
    show();
    addLink(store, "e");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "c", "d", "e"]);
    expect(snapshotOf(store).conflicts).toBe(0);
    expect(snapshotOf(store).revision).toBe(0);
  });

  it("closed while it waits (pagehide right after hidden, as a closing tab does): the keepalive goes at once, with the loose guard", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = alive(db);
    db.hold = "answer";
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    addLink(store, "d");
    hide();
    listeners.get("pagehide")?.();
    expect(guards).toEqual(["gte"]);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    // Nothing more is sent when the wait ends.
    await vi.advanceTimersByTimeAsync(HIDDEN_WAIT + 100);
    expect(guards).toEqual(["gte"]);
  });

  it("back on screen before the answer: the rest goes as a normal save once that answer comes", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = alive(db);
    db.hold = "answer";
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    addLink(store, "d");
    hide();
    await vi.advanceTimersByTimeAsync(300);
    show();
    db.release();
    await vi.advanceTimersByTimeAsync(100);
    expect(guards).toEqual([]);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(snapshotOf(store).sync).toBe("saved");
  });
});

describe("hidden, then ended by the phone with no other event (iOS ends a suspended app's web view)", () => {
  /**
   * The keepalive PATCH as PostgREST applies it (`eq.` or `gte.`); the page is gone by its answer, so
   * nothing reads it. `guards` records each guard's operator.
   */
  const killed = (db: FakeDb) => {
    const guards: string[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      const guard = new URL(url, "http://localhost").searchParams.get("updated_at") ?? "";
      const [operator = "", version = ""] = guard.split(/\.(.*)/s);
      guards.push(operator);
      const matches = guard === "" || (operator === "eq" ? db.row.updated_at === version : operator === "gte" && db.row.updated_at >= version);
      if (matches) db.write(JSON.parse(init.body as string) as Record<string, unknown>);
      return new Promise<Response>(() => undefined);
    });
    return guards;
  };
  const hide = () => {
    showing("hidden");
    listeners.get("visibilitychange")?.();
  };

  it("a save landed but its answer was lost and reads fail; a change, hidden, ended 200 ms later: the change is kept", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = killed(db);
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(450);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    db.loseAnswers = false;
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(50);
    hide();
    await vi.advanceTimersByTimeAsync(200);
    // The page is ended here: only what reached the database counts.
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(guards).toEqual(["gte"]);
  });

  it("a 503 whose write landed and reads fail; a change, hidden, ended 200 ms later: the change is kept", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = killed(db);
    db.loseAnswers = true;
    db.lostStatus = 503;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(450);
    db.loseAnswers = false;
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(50);
    hide();
    await vi.advanceTimersByTimeAsync(200);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(guards).toEqual(["gte"]);
  });

  it("reads work again by the time it is hidden: the row shows its own write, so the keepalive builds on it with the exact guard", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = killed(db);
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(450);
    db.loseAnswers = false;
    db.failReads = false;
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(50);
    hide();
    await vi.advanceTimersByTimeAsync(200);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(guards).toEqual(["eq"]);
  });

  it("reads work again and the row holds a page changed elsewhere: the exact guard, so that page is not overwritten", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = killed(db);
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(450);
    db.loseAnswers = false;
    db.failReads = false;
    db.elsewhere([link("a"), link("b"), link("c"), link("from-elsewhere")]);
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(50);
    hide();
    await vi.advanceTimersByTimeAsync(200);
    expect(guards).toEqual(["eq"]);
    expect(db.blocks()).toEqual(["a", "b", "c", "from-elsewhere"]);
  });

  it("hidden while a save is on its way that fails without an answer, and the page was changed elsewhere: the read-back resolves it, so the exact guard keeps that page", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = killed(db);
    db.hold = "apply";
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(450);
    addLink(store, "d");
    hide();
    db.elsewhere([link("a"), link("b"), link("from-elsewhere")]);
    db.failWrites = true;
    db.failStatus = 0;
    db.release();
    await vi.advanceTimersByTimeAsync(10);
    db.failWrites = false;
    await vi.advanceTimersByTimeAsync(HIDDEN_WAIT);
    expect(guards).toEqual(["eq"]);
    expect(db.blocks()).toEqual(["a", "b", "from-elsewhere"]);
  });

  it(`the read never answers: it is given up after ${String(READ_BACK_LIMIT)} ms, and the keepalive goes then with the closing tab's guard`, async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const guards = killed(db);
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(450);
    db.loseAnswers = false;
    db.failReads = false;
    db.hangReads = true;
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(50);
    hide();
    await vi.advanceTimersByTimeAsync(READ_BACK_LIMIT - 10);
    expect(guards).toEqual([]);
    await vi.advanceTimersByTimeAsync(10);
    expect(guards).toEqual(["gte"]);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(READ_BACK_LIMIT).toBeLessThan(HIDDEN_WAIT);
  });

  for (const endedAt of [0, 1_000]) {
    it(`a save landed but its answer was lost, then reads fail; hidden later; ended ${String(endedAt)} ms after hiding: the change is kept`, async () => {
      // postgrest-js tries a failed read again after 1, 2 and 4 s: the read-backs that waited for that
      // held the hidden tab's keepalive until its 3 s wait was over, and a page ended before lost it.
      const db = new FakeDb();
      const store = await signedIn(db);
      const guards = killed(db);
      db.loseAnswers = true;
      db.failReads = true;
      addLink(store, "c");
      await vi.advanceTimersByTimeAsync(450);
      db.loseAnswers = false;
      await vi.advanceTimersByTimeAsync(1_500);
      addLink(store, "d");
      await vi.advanceTimersByTimeAsync(50);
      hide();
      await vi.advanceTimersByTimeAsync(endedAt);
      // The page is ended here: only what reached the database counts.
      expect(guards).toEqual(["gte"]);
      expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    });
  }
});

describe("asking for a code while signing up", () => {
  it("gives the form the server's word for the sign-up it made, and takes it back with the next request", async () => {
    const store = await signedIn(new FakeDb());
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(init.body as string));
      return Promise.resolve(Response.json({ ok: true, pending: "code", held: "word" }));
    });
    const earlier = { email: "mria@example.com", held: "word" };
    expect(await store.requestCode({ email: "mira@example.com", locale: "de", signUp: { username: "mira", earlier } })).toEqual({ ok: true, pending: "code", held: "word" });
    expect(sent).toMatchObject([{ email: "mira@example.com", signUp: { username: "mira", earlier } }]);
  });
});

describe("leaving the account", () => {
  it("logOut() sends a refused save of its own again before the session ends", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    // The team's badge: a new version with the same content, so the next save is refused as this tab's own.
    db.profile.verified = true;
    db.write({});
    addLink(store, "c");
    store.logOut();
    await vi.advanceTimersByTimeAsync(10);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    expect(store.getSnapshot().status).toBe("signedOut");
  });
});

describe("leaving the account on a bad line", () => {
  /** What `storedInTime()` has answered after so many milliseconds (undefined: nothing yet). */
  const asked = (store: InstanceType<typeof SupabaseAccountStore>) => {
    const seen: { said?: boolean } = {};
    void store.storedInTime().then((stored) => (seen.said = stored));
    return seen;
  };
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const ended = (db: FakeDb, store: InstanceType<typeof SupabaseAccountStore>) => [store.getSnapshot().status, db.signOuts];

  it("nothing waits: that is known at once, and nothing is written", async () => {
    const db = new FakeDb();
    const answer = asked(await signedIn(db));
    await wait(0);
    expect([answer.said, db.writes]).toEqual([true, []]);
  });

  it("a change waits and the line is there: it is saved, and that is the answer", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    addLink(store, "c");
    const answer = asked(store);
    await wait(0);
    expect([answer.said, db.blocks()]).toEqual([true, ["a", "b", "c"]]);
  });

  it("a write that never answers: said after five seconds, and the session stays until somebody decides", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.hold = "apply";
    addLink(store, "c");
    const answer = asked(store);
    await wait(4_999);
    expect(answer.said).toBeUndefined();
    await wait(1);
    expect(answer.said).toBe(false);
    await wait(60_000);
    expect(ended(db, store)).toEqual(["signedIn", 0]);
  });

  it("log out anyway: the session ends at once, without another wait for the same change", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.hold = "apply";
    addLink(store, "c");
    asked(store);
    await wait(STORED_LIMIT);
    store.logOut({ giveUp: true });
    await wait(10);
    expect(ended(db, store)).toEqual(["signedOut", 1]);
  });

  it("log out without a question before it (the team area, the iPhone app) ends within seconds as well", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.hold = "apply";
    addLink(store, "c");
    store.logOut();
    await wait(STORED_LIMIT + 10);
    expect(ended(db, store)).toEqual(["signedOut", 1]);
  });

  it("the line is back while the question stands: the change is saved, and the snapshot says so", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.hold = "apply";
    addLink(store, "c");
    asked(store);
    await wait(STORED_LIMIT);
    expect(snapshotOf(store).sync).toBe("saving");
    db.release();
    await wait(0);
    expect([snapshotOf(store).sync, db.blocks()]).toEqual(["saved", ["a", "b", "c"]]);
  });

  it("offline: said at once; asked again with the line back, the change is saved without waiting for the next try", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    vi.stubGlobal("navigator", { onLine: false });
    db.failWrites = db.failReads = true;
    addLink(store, "c");
    const offline = asked(store);
    await wait(0);
    expect([offline.said, snapshotOf(store).sync]).toEqual([false, "error"]);
    vi.stubGlobal("navigator", { onLine: true });
    db.failWrites = db.failReads = false;
    const online = asked(store);
    await wait(0);
    expect([online.said, db.blocks()]).toEqual([true, ["a", "b", "c"]]);
  });

  it("a save the database refuses is not saved, whatever the reason", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.refuseWrites = true;
    addLink(store, "c");
    const answer = asked(store);
    await wait(0);
    expect([answer.said, db.blocks()]).toEqual([false, ["a", "b"]]);
  });

  it("every save finds a newer version of its own page: no save failed, and the change still waits", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const answers = db.readAnswer.bind(db);
    // Each read of the row is out of date by the time the next save arrives (the server writes the row as well).
    db.write({});
    db.readAnswer = (columns) => {
      const answer = answers(columns);
      db.write({});
      return answer;
    };
    addLink(store, "c");
    const answer = asked(store);
    await wait(STORED_LIMIT);
    expect([answer.said, db.blocks()]).toEqual([false, ["a", "b"]]);
  });

  it("changed elsewhere meanwhile: the newer page wins, and the change it cost is not called saved", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    addLink(store, "c");
    db.elsewhere([link("theirs")]);
    const answer = asked(store);
    await wait(0);
    expect([answer.said, ids(store), snapshotOf(store).conflicts]).toEqual([false, ["theirs"], 1]);
  });

  it("the editor's change from the last moment counts as waiting", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.failWrites = true;
    const unregister = registerPendingEdits(() => void addLink(store, "just-typed"));
    const answer = asked(store);
    await wait(0);
    unregister();
    expect(answer.said).toBe(false);
  });

  it("pressed again, or decided while the first press still waits: one end, and never that of the next session", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.hold = "apply";
    addLink(store, "c");
    store.logOut();
    store.logOut();
    await wait(1_000);
    store.logOut({ giveUp: true });
    await wait(10);
    expect(ended(db, store)).toEqual(["signedOut", 1]);
    // Signed in again in this tab before the first press would have given up.
    db.signedOut = false;
    db.authListener?.("SIGNED_IN", { user: { id: ID, email: "mira@example.com" }, access_token: "next" });
    await wait(60_000);
    expect(ended(db, store)).toEqual(["signedIn", 1]);
  });

  it("a write given up holds up nobody's next save, and its late answer decides nothing", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.hold = "apply";
    addLink(store, "given-up");
    asked(store);
    await wait(STORED_LIMIT);
    store.logOut({ giveUp: true });
    await wait(10);
    const late = db.release.bind(db);
    db.hold = null;
    db.signedOut = false;
    db.authListener?.("SIGNED_IN", { user: { id: ID, email: "mira@example.com" }, access_token: "next" });
    await wait(10);
    addLink(store, "next");
    await wait(1_000);
    expect(db.blocks()).toEqual(["a", "b", "next"]);
    const { baseUpdatedAt } = snapshotOf(store);
    late();
    await wait(1_000);
    expect([db.blocks(), snapshotOf(store).baseUpdatedAt, snapshotOf(store).sync]).toEqual([["a", "b", "next"], baseUpdatedAt, "saved"]);
  });

  it("a write given up lands late, with the same person back in this tab: their next change is saved, not taken for one from elsewhere", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.hold = "apply";
    addLink(store, "given-up");
    asked(store);
    await wait(STORED_LIMIT);
    store.logOut({ giveUp: true });
    await wait(10);
    db.signedOut = false;
    db.authListener?.("SIGNED_IN", { user: { id: ID, email: "mira@example.com" }, access_token: "next" });
    await wait(10);
    db.release();
    await wait(1_000);
    addLink(store, "next");
    await wait(3_000);
    expect([db.blocks(), snapshotOf(store).conflicts, snapshotOf(store).sync]).toEqual([["a", "b", "next"], 0, "saved"]);
  });

  it("the server for visitors does not answer either: nobody waits for it after a change that was given up", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    server.answer = () => new Promise(() => undefined);
    // Saved, and not told yet; the next change is stuck.
    store.updateSite((current) => ({ ...current, page: { ...current.page, profile: { ...current.page.profile, bio: "new" } } }));
    await wait(1_000);
    db.hold = "apply";
    addLink(store, "c");
    asked(store);
    await wait(STORED_LIMIT);
    store.logOut({ giveUp: true });
    await wait(10);
    expect(ended(db, store)).toEqual(["signedOut", 1]);
    expect(server.told.length).toBeGreaterThan(0);
  });

  it("log out anyway beside a save without an answer: it may land all the same, so the visitors' server hears of it before the session ends", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    let toldBefore: typeof server.told | undefined;
    store.subscribe(() => {
      if (store.getSnapshot().status === "signedOut") toldBefore ??= [...server.told];
    });
    db.hold = "apply";
    addLink(store, "c");
    asked(store);
    await wait(STORED_LIMIT);
    expect(server.told).toEqual([]);
    store.logOut({ giveUp: true });
    await wait(10);
    expect(ended(db, store)).toEqual(["signedOut", 1]);
    expect([toldBefore, server.told]).toEqual([[{ token: "token", late: true }], [{ token: "token", late: true }]]);
  });

  it("a failed save says whether it may have arrived: the question before the log-out calls a change lost only where it is", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    vi.stubGlobal("navigator", { onLine: false });
    db.failWrites = db.failReads = true;
    addLink(store, "c");
    asked(store);
    await wait(0);
    expect(snapshotOf(store)).toMatchObject({ sync: "error", mayHaveArrived: false });
    // Tried again with a line that lets the save out and no answer back.
    vi.stubGlobal("navigator", { onLine: true });
    asked(store);
    await wait(0);
    expect(snapshotOf(store)).toMatchObject({ sync: "error", mayHaveArrived: true });
  });

  it("the same where the answer got lost, and nothing is said where no save can have arrived", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    // It lands, its answer does not, and the row cannot be read back either.
    db.loseAnswers = db.failReads = true;
    addLink(store, "c");
    asked(store);
    await wait(STORED_LIMIT);
    store.logOut({ giveUp: true });
    await wait(10);
    expect([ended(db, store), db.blocks(), server.told]).toEqual([["signedOut", 1], ["a", "b", "c"], [{ token: "token", late: true }]]);

    server.told = [];
    const other = new FakeDb();
    const offline = await signedIn(other);
    vi.stubGlobal("navigator", { onLine: false });
    other.failWrites = other.failReads = true;
    addLink(offline, "c");
    asked(offline);
    await wait(0);
    offline.logOut({ giveUp: true });
    await wait(10);
    expect([ended(other, offline), server.told]).toEqual([["signedOut", 1], []]);
  });
});

describe("flush() and reload() for the iPhone app", () => {
  it("flush() saves what is waiting and answers the new version", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    addLink(store, "c");
    const flushed = store.flush();
    await vi.advanceTimersByTimeAsync(0);
    await expect(flushed).resolves.toEqual({ updatedAt: db.row.updated_at });
    expect(db.blocks()).toEqual(["a", "b", "c"]);
  });

  it("flush() rejects when the change could not be saved", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.failWrites = true;
    addLink(store, "c");
    const refused = expect(store.flush()).rejects.toThrow("saveFailed");
    await vi.advanceTimersByTimeAsync(0);
    await refused;
  });

  it("flush() after a refused save answers the newer version it loaded", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.elsewhere([link("x")]);
    addLink(store, "stale");
    const flushed = store.flush();
    await vi.advanceTimersByTimeAsync(0);
    await expect(flushed).resolves.toEqual({ updatedAt: db.row.updated_at });
    expect(ids(store)).toEqual(["x"]);
  });

  it("reload() reads the row again and starts the editor over, without counting a conflict", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.elsewhere([link("a"), link("added-natively")]);
    await store.reload();
    expect(ids(store)).toEqual(["a", "added-natively"]);
    expect(snapshotOf(store).revision).toBe(1);
    expect(snapshotOf(store).conflicts).toBe(0);
    expect(snapshotOf(store).baseUpdatedAt).toBe(db.row.updated_at);
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "added-natively", "c"]);
  });

  it("reload() with nothing new keeps the editor as it is", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    await store.reload();
    expect(snapshotOf(store).revision).toBe(0);
  });

  it("reload() saves a waiting change first: unchanged elsewhere, it is kept", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    addLink(store, "c");
    const reloaded = store.reload();
    await vi.advanceTimersByTimeAsync(0);
    await reloaded;
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    expect(ids(store)).toEqual(["a", "b", "c"]);
  });
});

/** The tab is closed: hidden, then `pagehide` (the page is going away; nothing of it runs after this). */
const closeTab = () => {
  showing("hidden");
  listeners.get("visibilitychange")?.();
  listeners.get("pagehide")?.();
};

describe("a bad network: one tab never loses a change and never sees the toast", () => {
  /** The keepalive PATCH as PostgREST applies it (`eq.` or `gte.`); the closed tab reads no answer. */
  const keepalive = (db: FakeDb) => {
    const sent: { url: string; body: string }[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, body: init.body as string });
      const guard = new URL(url, "http://localhost").searchParams.get("updated_at") ?? "";
      const [operator, version = ""] = guard.split(/\.(.*)/s);
      const matches = guard === "" || (operator === "eq" ? db.row.updated_at === version : operator === "gte" && db.row.updated_at >= version);
      if (matches) db.write(JSON.parse(init.body as string) as Record<string, unknown>);
      return new Promise<Response>(() => undefined);
    });
    return sent;
  };

  it("a save lands but its answer is lost, then three more attempts fail without an answer, then the network is back: every change is stored", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    // The write lands; the connection drops before its answer (and the read-back) comes.
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    db.loseAnswers = false;
    db.failWrites = true;
    const attempts = db.writes.length;
    for (const id of ["d", "e", "f"]) {
      addLink(store, id);
      await vi.advanceTimersByTimeAsync(600);
    }
    expect(snapshotOf(store).sync).toBe("error");
    db.failWrites = false;
    db.failReads = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.writes.length - attempts).toBeGreaterThan(0);
    expect(db.blocks()).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(ids(store)).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(snapshotOf(store).conflicts).toBe(0);
    expect(snapshotOf(store).revision).toBe(0);
    expect(snapshotOf(store).sync).toBe("saved");
  });

  it("the same change tried again and again by the retries alone (2 s, 5 s, 15 s) never pushes the landed save out", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    db.loseAnswers = false;
    db.failWrites = true;
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(25_000);
    db.failWrites = false;
    db.failReads = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(snapshotOf(store).conflicts).toBe(0);
  });

  it("answers lost on every save: past the rebase limit the change waits like a failed save, is never dropped, and is stored once answers come back", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    // Every write lands without an answer; its read-back fails too, the next refusal's read works.
    let reads = 0;
    db.failReads = () => reads++ % 2 === 0;
    db.loseAnswers = true;
    for (const id of ["c", "d", "e", "f", "g", "h"]) {
      addLink(store, id);
      await vi.advanceTimersByTimeAsync(450);
    }
    addLink(store, "late");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ids(store)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "late"]);
    expect(snapshotOf(store).sync).toBe("error");
    expect(snapshotOf(store).conflicts).toBe(0);
    db.loseAnswers = false;
    db.failReads = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.blocks()).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "late"]);
    expect(snapshotOf(store).conflicts).toBe(0);
    expect(snapshotOf(store).revision).toBe(0);
    expect(snapshotOf(store).sync).toBe("saved");
  });

  it("past the rebase limit no save is sent at once again: the next waits for the retry delay", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    let reads = 0;
    db.failReads = () => reads++ % 2 === 0;
    db.loseAnswers = true;
    addLink(store, "c");
    // Each round: the save lands, its answer is lost; the retry is refused, finds its own page, sends again.
    await vi.advanceTimersByTimeAsync(400 + 2_000 * 4);
    const sent = db.writes.length;
    await vi.advanceTimersByTimeAsync(1_500);
    expect(db.writes.length - sent).toBeLessThanOrEqual(1);
    expect(snapshotOf(store).conflicts).toBe(0);
  });

  it("every write's answer is lost but reads get through (a connection that drops on the way back): every change is stored, no toast", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.loseAnswers = true;
    for (const id of ["c", "d", "e", "f", "g", "h", "i", "j"]) {
      addLink(store, id);
      await vi.advanceTimersByTimeAsync(650);
    }
    await vi.advanceTimersByTimeAsync(4_000);
    expect(db.blocks()).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]);
    expect(snapshotOf(store).conflicts).toBe(0);
    // The read-back showed each save landed: nothing waits, nothing is in doubt.
    expect(snapshotOf(store).sync).toBe("saved");
    expect(snapshotOf(store).baseUpdatedAt).toBe(db.row.updated_at);
  });

  it("the read-back after a lost answer never holds up the next save (a read that takes seconds)", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.loseAnswers = true;
    db.hangReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    db.loseAnswers = false;
    db.hangReads = false;
    const before = db.writes.length;
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(450);
    expect(db.writes.length).toBeGreaterThan(before);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(snapshotOf(store).conflicts).toBe(0);
  });

  it("a lost answer whose read-back shows the save landed: the keepalive guard is exact again", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepalive(db);
    db.loseAnswers = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    db.loseAnswers = false;
    expect(snapshotOf(store).sync).toBe("saved");
    // Another tab writes now; this tab then closes with a change: the newer page is not overwritten.
    db.elsewhere([link("a"), link("b"), link("c"), link("from-elsewhere")]);
    addLink(store, "stale");
    showing("hidden");
    listeners.get("visibilitychange")?.();
    expect(sent[0]?.url).toContain("updated_at=eq.");
    expect(db.blocks()).toEqual(["a", "b", "c", "from-elsewhere"]);
  });

  it.each([
    { label: "no answer at all (status 0)", status: 0, online: true, operator: "gte" },
    { label: "a server error (503)", status: 503, online: true, operator: "gte" },
    { label: "PostgREST refused it (401): nothing written", status: 401, online: true, operator: "eq" },
    { label: "the browser was offline when it was tried", status: 0, online: false, operator: "eq" },
  ])("a failed save whose read-back fails too, then the tab closes: $label → the keepalive guard is updated_at=$operator", async ({ status, online, operator }) => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepalive(db);
    vi.stubGlobal("navigator", { onLine: online });
    db.failWrites = true;
    db.failStatus = status;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    expect(snapshotOf(store).sync).toBe("error");
    db.failWrites = false;
    closeTab();
    expect(sent[0]?.url).toContain(`updated_at=${operator}.`);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
  });

  it("a 503 that wrote nothing, resolved by its read-back (the row still at the base); another tab writes; closed before the retry: exact, so that page is kept", async () => {
    // Before, any write ever remembered as lost made the closing tab's guard loose until a later save
    // was confirmed, also one a read had shown never landed: this tab's close overwrote the other's page.
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepalive(db);
    db.failWrites = true;
    db.failStatus = 503;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(450);
    expect(snapshotOf(store).sync).toBe("error");
    db.failWrites = false;
    db.elsewhere([link("a"), link("b"), link("theirs")]);
    await vi.advanceTimersByTimeAsync(500);
    closeTab();
    expect(sent.map((request) => new URL(request.url, "http://localhost").searchParams.get("updated_at")?.split(".")[0])).toEqual(["eq"]);
    expect(db.blocks()).toEqual(["a", "b", "theirs"]);
  });

  it.each([
    { label: "no answer at all (status 0)", status: 0 },
    { label: "a server error (503)", status: 503 },
  ])("a failed save, then the tab is only hidden: $label → it waits for the read-back, then the exact guard", async ({ status }) => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepalive(db);
    db.failWrites = true;
    db.failStatus = status;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    db.failWrites = false;
    // The read-back (nothing landed) ends, and the page is still there: never the loose guard.
    showing("hidden");
    listeners.get("visibilitychange")?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((request) => new URL(request.url, "http://localhost").searchParams.get("updated_at")?.split(".")[0])).toEqual(["eq"]);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
  });

  it("a save tried while the browser is offline is not taken for this tab's own: the page written elsewhere meanwhile is not overwritten on closing", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    keepalive(db);
    vi.stubGlobal("navigator", { onLine: false });
    db.failWrites = true;
    addLink(store, "fromB");
    await vi.advanceTimersByTimeAsync(500);
    db.failWrites = false;
    db.elsewhere([link("a"), link("b"), link("fromA")]);
    closeTab();
    expect(db.blocks()).toEqual(["a", "b", "fromA"]);
  });
});

describe("a lost answer, then signing out or flush()", () => {
  it("lost answer, a change, then logOut() before the store's delay: the change is stored before the session ends", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    expect(snapshotOf(store).sync).toBe("error");
    db.loseAnswers = false;
    db.failReads = false;
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(100);
    store.logOut();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(store.getSnapshot().status).toBe("signedOut");
  });

  it("lost answer, a change, then flush(): it resolves with the stored version", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    expect(snapshotOf(store).sync).toBe("error");
    db.loseAnswers = false;
    db.failReads = false;
    addLink(store, "d");
    const flushed = store.flush();
    await vi.advanceTimersByTimeAsync(10);
    await expect(flushed).resolves.toEqual({ updatedAt: db.row.updated_at });
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
  });

  it("lost answer, a change, logOut() while the next save is on its way: kept", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.loseAnswers = true;
    db.failReads = true;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    db.loseAnswers = false;
    db.failReads = false;
    db.hold = "apply";
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(450);
    store.logOut();
    db.release();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
  });
});

/**
 * The keepalive PATCH as PostgREST applies it (`eq.` or `gte.`), answered to a tab that is still there:
 * the new version, or no row when the guard refused it. `hold`: the answer waits for `release()`, then
 * fails without an answer (the connection dropped). `guards` records each guard's operator.
 */
function keepaliveAnswered(db: FakeDb) {
  const guards: string[] = [];
  const held: (() => void)[] = [];
  const state = { hold: false };
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const guard = new URL(url, "http://localhost").searchParams.get("updated_at") ?? "";
    const [operator = "", version = ""] = guard.split(/\.(.*)/s);
    guards.push(operator);
    if (state.hold) return new Promise<Response>((_, reject) => held.push(() => reject(new TypeError("Load failed"))));
    const owner = new URL(url, "http://localhost").searchParams.get("profile_id") === `eq.${db.row.profile_id}`;
    const matches = owner && (guard === "" || (operator === "eq" ? db.row.updated_at === version : operator === "gte" && db.row.updated_at >= version));
    if (matches) db.write(JSON.parse(init.body as string) as Record<string, unknown>);
    return Promise.resolve(new Response(JSON.stringify(matches ? [{ updated_at: db.row.updated_at }] : []), { status: 200 }));
  });
  return {
    guards,
    hold: () => {
      state.hold = true;
    },
    failHeld: () => {
      state.hold = false;
      for (const fail of held.splice(0)) fail();
    },
  };
}
/** Which of the row's blocks are shown, as 1 and 0. */
const visible = (db: FakeDb) => (db.row.page.blocks as Block[]).map((block) => (block.visible ? "1" : "0")).join("");
const hideTab = () => {
  showing("hidden");
  listeners.get("visibilitychange")?.();
};
const toggle = (store: InstanceType<typeof SupabaseAccountStore>, id: string) =>
  store.updateSite((current) => ({ ...current, page: { ...current.page, blocks: current.page.blocks.map((block) => (block.id === id ? { ...block, visible: !block.visible } : block)) } }));

describe("one document, two accounts (signed out in Settings, then another account signs in in the same tab)", () => {
  const ID2 = "9a8b7c6d-2222-4333-8444-555566667777";
  /** Account B's page in the same database: the tab signs in as B next. */
  const becomeB = (db: FakeDb) => {
    db.profile = { ...db.profile, id: ID2, username: "nora" };
    db.row = { ...db.row, profile_id: ID2, page: { profile: { username: "nora", displayName: "Nora", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [link("n1"), link("n2")] }, updated_at: db.stamp() };
    db.signedOut = false;
  };
  const signInB = async (db: FakeDb, store: InstanceType<typeof SupabaseAccountStore>) => {
    becomeB(db);
    db.authListener?.("SIGNED_IN", { user: { id: ID2, email: "nora@example.com" }, access_token: "token-b" });
    await vi.advanceTimersByTimeAsync(10);
    expect(snapshotOf(store).account.id).toBe(ID2);
    expect(snapshotOf(store).sync).toBe("saved");
  };
  /** A's save lands without an answer and its read-back fails; A then goes offline and signs out. */
  const aLeavesWithALostWrite = async (db: FakeDb, store: InstanceType<typeof SupabaseAccountStore>) => {
    db.loseAnswers = true;
    db.failReads = true;
    toggle(store, "a");
    await vi.advanceTimersByTimeAsync(450);
    db.loseAnswers = false;
    db.failWrites = true;
    store.logOut();
    await vi.advanceTimersByTimeAsync(100);
    expect(store.getSnapshot().status).toBe("signedOut");
    // A's retry timers would have run out meanwhile, while signed out.
    await vi.advanceTimersByTimeAsync(60_000);
    db.failWrites = false;
    db.failReads = false;
  };

  it("B closes the tab without a change: nothing is sent, and the write B's app made stays", async () => {
    // Before, A's `dirty` and lost writes carried over: B's close sent B's own unchanged page with
    // `updated_at >= base` and overwrote what B's app had written since B's page loaded.
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepaliveAnswered(db);
    await aLeavesWithALostWrite(db, store);
    await signInB(db, store);
    db.elsewhere([link("n1"), link("n2"), link("from-noras-app")]);
    await vi.advanceTimersByTimeAsync(1_000);
    closeTab();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent.guards).toEqual([]);
    expect(db.blocks()).toEqual(["n1", "n2", "from-noras-app"]);
  });

  it("B's tab is hidden instead: no conflict toast for a change B never made, and the app's write stays", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepaliveAnswered(db);
    await aLeavesWithALostWrite(db, store);
    await signInB(db, store);
    db.elsewhere([link("n1"), link("n2"), link("from-noras-app")]);
    await vi.advanceTimersByTimeAsync(1_000);
    hideTab();
    await vi.advanceTimersByTimeAsync(HIDDEN_WAIT + 1_000);
    expect(sent.guards).toEqual([]);
    expect(snapshotOf(store).conflicts).toBe(0);
    expect(db.blocks()).toEqual(["n1", "n2", "from-noras-app"]);
  });

  it("A's pictures are still on their way to Storage when A logs out anyway: none of them goes into B's folder, and no other sets out", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    let fail: () => void = () => undefined;
    const line = new Promise<string>((_, reject) => (fail = () => reject(new Error("Failed to fetch"))));
    storage.answer = () => line;
    const images = ["one", "two2", "3333", "four", "five"].map((name) => ({ src: `data:image/png;base64,${name}`, alt: "" }));
    store.updateSite((current) => ({ ...current, page: { ...current.page, blocks: [...current.page.blocks, { id: "g", type: "gallery", visible: true, images } as unknown as Block] } }));
    await vi.advanceTimersByTimeAsync(STORED_LIMIT);
    store.logOut({ giveUp: true });
    await vi.advanceTimersByTimeAsync(100);
    await signInB(db, store);
    const written = db.writes.length;
    fail();
    await vi.advanceTimersByTimeAsync(60_000);
    // Three at a time (media-migrate.ts): the first three were on their way.
    expect(storage.sent.map(({ owner }) => owner)).toEqual([ID, ID, ID]);
    expect(db.writes.length).toBe(written);
    expect(db.blocks()).toEqual(["n1", "n2"]);
  });

  it("A's keepalive is on its way when A's session ends, and fails after B signed in: nothing of it is B's", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepaliveAnswered(db);
    sent.hold();
    toggle(store, "a");
    hideTab();
    expect(sent.guards).toEqual(["eq"]);
    // A's session ends elsewhere (another tab signed out); B signs in here.
    db.authListener?.("SIGNED_OUT", null);
    await vi.advanceTimersByTimeAsync(10);
    showing("visible");
    await signInB(db, store);
    sent.failHeld();
    await vi.advanceTimersByTimeAsync(100);
    db.elsewhere([link("n1"), link("n2"), link("from-noras-app")]);
    closeTab();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent.guards).toEqual(["eq"]);
    expect(snapshotOf(store).sync).toBe("saved");
    expect(db.blocks()).toEqual(["n1", "n2", "from-noras-app"]);
  });

  it("B signs in over A without a sign-out in between: A's waiting change and failures are not B's", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent = keepaliveAnswered(db);
    db.loseAnswers = true;
    db.failReads = true;
    toggle(store, "a");
    await vi.advanceTimersByTimeAsync(450);
    db.loseAnswers = false;
    db.failWrites = true;
    toggle(store, "b");
    await vi.advanceTimersByTimeAsync(450);
    expect(snapshotOf(store).sync).toBe("error");
    db.failWrites = false;
    db.failReads = false;
    await signInB(db, store);
    const writes = db.writes.length;
    db.elsewhere([link("n1"), link("n2"), link("from-noras-app")]);
    // A's retry timer would have fired here, saving B's unchanged page and showing B the conflict toast.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(db.writes.length).toBe(writes);
    expect(snapshotOf(store).conflicts).toBe(0);
    closeTab();
    await vi.advanceTimersByTimeAsync(100);
    expect(sent.guards).toEqual([]);
    expect(db.blocks()).toEqual(["n1", "n2", "from-noras-app"]);
  });
});

describe("flush() while a hidden tab's wait ends (the app's web view is hidden behind a native screen)", () => {
  it("a lost answer, reads failing: flush() never answers the version before the tab's own landed write", async () => {
    // Before, the hidden wait sent the change in a loose keepalive during flush()'s save, so flush saw
    // nothing waiting and answered the base from before the landed write: a version the row no longer had.
    const db = new FakeDb();
    const store = await signedIn(db);
    keepaliveAnswered(db);
    const before = db.row.updated_at;
    db.loseAnswers = true;
    db.failReads = true;
    toggle(store, "a");
    await vi.advanceTimersByTimeAsync(450);
    db.loseAnswers = false;
    toggle(store, "b");
    await vi.advanceTimersByTimeAsync(50);
    hideTab();
    let flushed = "pending";
    store.flush().then(
      (answer) => {
        flushed = `ok ${String(answer.updatedAt)}`;
      },
      (error: unknown) => {
        flushed = `rejected ${error instanceof Error ? error.message : String(error)}`;
      },
    );
    await vi.advanceTimersByTimeAsync(HIDDEN_WAIT + 500);
    expect(flushed).not.toBe(`ok ${before}`);
    // Either the keepalive's answer (the version now in the row) or a rejection: never a stale version.
    expect([`ok ${db.row.updated_at}`, "rejected saveFailed"]).toContain(flushed);
    expect(visible(db)).toBe("00");
  });
});

describe("the editor's change from the last moment (its autosave delay)", () => {
  let unregister: () => void = () => undefined;
  afterEach(() => unregister());

  it("logOut() asks the editor for it first and saves it before the session ends", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    let waiting = true;
    unregister = registerPendingEdits(() => {
      if (waiting) addLink(store, "just-typed");
      waiting = false;
    });
    store.logOut();
    await vi.advanceTimersByTimeAsync(10);
    expect(db.blocks()).toEqual(["a", "b", "just-typed"]);
    expect(store.getSnapshot().status).toBe("signedOut");
  });

  it("logOut() waits for an editor that saves by itself: the session ends once its change is stored, or after its time", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    let stored: () => void = () => undefined;
    unregister = registerPendingEdits(() => new Promise<void>((resolve) => (stored = resolve)));
    store.logOut();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(db.signOuts).toBe(0);
    stored();
    await vi.advanceTimersByTimeAsync(10);
    expect(db.signOuts).toBe(1);

    const again = await signedIn(db);
    again.logOut();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(db.signOuts).toBe(2);
  });

  it("the store's pagehide asks the editor itself, whatever order the listeners run in", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const bodies: string[] = [];
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      bodies.push(init.body as string);
      db.write(JSON.parse(init.body as string) as Record<string, unknown>);
      return new Promise<Response>(() => undefined);
    });
    let waiting = true;
    unregister = registerPendingEdits(() => {
      if (waiting) addLink(store, "just-typed");
      waiting = false;
    });
    // The store's listener first (it was added before the editor's), as in a closing tab.
    listeners.get("pagehide")?.();
    expect(bodies).toHaveLength(1);
    expect(db.blocks()).toEqual(["a", "b", "just-typed"]);
  });
});

describe(`a slow network: every read of the row takes 1.8 s, longer than READ_BACK_LIMIT (ADR 0088 §3)`, () => {
  // Before, every read-back of the guard was one attempt given up after READ_BACK_LIMIT, also in a tab
  // on screen. On a network this slow a refused save was never read back: the tab sent the same refused
  // save again and again (sync "error" for good, flush() rejected, no toast, the newer page never shown),
  // and a lost answer was never resolved. Only a hidden tab reads that quickly now.
  const SLOW = 1_800;
  const flushOf = (store: InstanceType<typeof SupabaseAccountStore>) => {
    const outcome = { value: "pending" };
    store.flush().then(
      (answer) => {
        outcome.value = `ok ${String(answer.updatedAt)}`;
      },
      (error: unknown) => {
        outcome.value = `rejected ${error instanceof Error ? error.message : String(error)}`;
      },
    );
    return outcome;
  };

  it("S1 another tab wrote, then a change here: the newer page shows with the toast, nothing is overwritten", async () => {
    const db = new FakeDb([link("a"), link("b"), link("c")]);
    const store = await signedIn(db);
    keepaliveAnswered(db);
    db.readDelay = SLOW;
    db.elsewhere([link("a"), link("b"), link("c"), link("theirs")]);
    toggle(store, "a");
    await vi.advanceTimersByTimeAsync(120_000);
    const snapshot = snapshotOf(store);
    expect(snapshot.conflicts).toBe(1);
    expect(ids(store)).toEqual(["a", "b", "c", "theirs"]);
    expect(snapshot.sync).toBe("saved");
    expect(db.blocks()).toEqual(["a", "b", "c", "theirs"]);
    // One save, refused, then read back: never sent again while it was certain to be refused.
    expect(db.writes).toHaveLength(1);
  });

  it("S2 a save lands but its answer is lost, then two more changes: every change is stored, and the tab says saved", async () => {
    const db = new FakeDb([link("a"), link("b"), link("c")]);
    const store = await signedIn(db);
    keepaliveAnswered(db);
    db.readDelay = SLOW;
    db.loseAnswers = true;
    toggle(store, "a");
    await vi.advanceTimersByTimeAsync(450);
    db.loseAnswers = false;
    toggle(store, "b");
    await vi.advanceTimersByTimeAsync(3_000);
    toggle(store, "c");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(visible(db)).toBe("000");
    expect(snapshotOf(store).sync).toBe("saved");
    expect(snapshotOf(store).conflicts).toBe(0);
  });

  it("S3 the iPhone app: a write the web view did not see, a change, then flush() answers the version on the server", async () => {
    const db = new FakeDb([link("a"), link("b")]);
    const store = await signedIn(db);
    keepaliveAnswered(db);
    db.readDelay = SLOW;
    db.elsewhere([link("a"), link("b"), link("shared")]);
    toggle(store, "a");
    await vi.advanceTimersByTimeAsync(120_000);
    const flushed = flushOf(store);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(flushed.value).toBe(`ok ${db.row.updated_at}`);
    expect(db.blocks()).toEqual(["a", "b", "shared"]);
  });

  it("flush() right after the change waits for the slow read-back and answers the newer version, with the toast", async () => {
    const db = new FakeDb([link("a"), link("b")]);
    const store = await signedIn(db);
    keepaliveAnswered(db);
    db.readDelay = SLOW;
    db.elsewhere([link("a"), link("b"), link("shared")]);
    toggle(store, "a");
    const flushed = flushOf(store);
    await vi.advanceTimersByTimeAsync(SLOW + 500);
    expect(flushed.value).toBe(`ok ${db.row.updated_at}`);
    expect(snapshotOf(store).conflicts).toBe(1);
    expect(db.writes).toHaveLength(1);
  });

  it("a refused save's read-back that fails on screen is read again; the refused save is never sent again", async () => {
    const db = new FakeDb([link("a"), link("b")]);
    const store = await signedIn(db);
    keepaliveAnswered(db);
    db.elsewhere([link("a"), link("b"), link("theirs")]);
    db.failReads = true;
    toggle(store, "a");
    // postgrest-js's own retries (1, 2 and 4 s), then the store's (2, 5, 15 and 30 s): reads only.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(snapshotOf(store).sync).toBe("error");
    const flushed = flushOf(store);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(flushed.value).toBe("rejected saveFailed");
    expect(db.writes).toHaveLength(1);
    db.failReads = false;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(snapshotOf(store).conflicts).toBe(1);
    expect(ids(store)).toEqual(["a", "b", "theirs"]);
    expect(snapshotOf(store).sync).toBe("saved");
    expect(db.writes).toHaveLength(1);
  });

  it(`hidden while a refused save's slow read-back runs: its own quick read decides, and the keepalive goes within ${String(READ_BACK_LIMIT)} ms on the version it found`, async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const sent: string[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      const guard = new URL(url, "http://localhost").searchParams.get("updated_at") ?? "";
      sent.push(guard);
      const matches = guard === `eq.${db.row.updated_at}`;
      if (matches) db.write(JSON.parse(init.body as string) as Record<string, unknown>);
      return Promise.resolve(new Response(JSON.stringify(matches ? [{ updated_at: db.row.updated_at }] : []), { status: 200 }));
    });
    // The team gave the badge meanwhile: a new version of the same content (sites_guard).
    db.profile.verified = true;
    db.write({});
    const badge = db.row.updated_at;
    db.readDelay = SLOW;
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(450);
    expect(db.writes).toHaveLength(1);
    // The phone switches apps while that read-back is on its way; the hidden tab's own read gets through.
    db.readDelay = 100;
    hideTab();
    await vi.advanceTimersByTimeAsync(READ_BACK_LIMIT);
    // One keepalive, with the exact guard on the version the hidden read found: no keepalive certain to be refused.
    expect(sent).toEqual([`eq.${badge}`]);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
  });
});

// ── Manual publishing (ADR 0098, spec §5.4) ─────────────────────────────────────────────────────────

/** The columns of a read that asks for the published copy alone (`refreshRelease`). */
const RELEASE_ONLY = "release:site_releases(page, theme, published_at)";

/** The Authorization header of each request `publishRoute` answered. */
let publishTokens: (string | null)[] = [];

/**
 * POST /api/account/publish, answered by the stand-in's functions. `onArrival` runs as a request reaches the server
 * (what happens elsewhere meanwhile); with `delay` the answer is decided only when it is sent, `delay` ms later (a
 * request still on its way while this tab goes on).
 */
function publishRoute(db: FakeDb, options: { delay?: number; onArrival?: (request: PublishRequest, index: number) => void } = {}) {
  const requests: PublishRequest[] = [];
  publishTokens = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (url !== "/api/account/publish") return Promise.reject(new Error(`unexpected request to ${url}`));
    const request = JSON.parse(init.body as string) as PublishRequest;
    requests.push(request);
    publishTokens.push(new Headers(init.headers).get("Authorization"));
    options.onArrival?.(request, requests.length - 1);
    const respond = () => {
      const { status, body } = db.publishing(request);
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    };
    if (!options.delay) return Promise.resolve(respond());
    return new Promise<Response>((resolve) => setTimeout(() => resolve(respond()), options.delay));
  });
  return requests;
}

/** The answer of `promise` once it is there (the timers are fake: the test advances them). */
function settle<T>(promise: Promise<T>) {
  const box: { value?: T } = {};
  void promise.then((value) => {
    box.value = value;
  });
  return box;
}

/** An account with manual publishing on: the published copy is the row as it is now. */
async function manual(blocks?: Block[]) {
  const db = new FakeDb(blocks);
  db.published = db.copy();
  const store = await signedIn(db);
  return { db, store };
}

const releaseIds = (store: InstanceType<typeof SupabaseAccountStore>) => site(store).release?.page.blocks.map((block) => block.id);
const pageOf = (blocks: Block[]) => ({ profile: { username: "mira", displayName: "Mira", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks });
const rowOf = (extra: Record<string, unknown>) => ({
  profile_id: ID,
  kind: null,
  onboarded: true,
  theme: { template: "nocturne" },
  page: pageOf([link("a")]),
  legal: { name: "", address: "", email: "", phone: "" },
  prepared: null,
  updated_at: "2026-11-26T10:00:00.000001+00:00",
  ...extra,
});

describe("fromRow: the published copy a read of the row carries", () => {
  const previous = { page: pageOf([link("old")]) as unknown as Page, theme: { template: "daylight" } as Site["theme"], publishedAt: "2026-11-20T09:00:00+00:00" };

  it("a release object becomes the site's release", () => {
    const release = { page: pageOf([link("p")]), theme: { template: "marquee" }, published_at: "2026-11-25T08:00:00.000001+00:00" };
    const read = fromRow(rowOf({ release }), previous);
    expect(read.release).toEqual({ page: release.page, theme: release.theme, publishedAt: release.published_at });
    // PostgREST answers a one-to-one embed as an object; an array is read the same way.
    expect(fromRow(rowOf({ release: [release] })).release?.publishedAt).toBe(release.published_at);
  });

  it("null means there is none, whatever was known before", () => {
    const read = fromRow(rowOf({ release: null }), previous);
    expect(read.release).toBeUndefined();
    expect("release" in read).toBe(false);
  });

  it("a read without the key (the insert, a database without site_releases) keeps the previous one", () => {
    expect(fromRow(rowOf({}), previous).release).toBe(previous);
    expect("release" in fromRow(rowOf({}))).toBe(false);
  });
});

describe("the published copy in the store", () => {
  it("is read with the row, and every read of the row asks for it", async () => {
    const { db, store } = await manual();
    expect(db.selects).toEqual(["*, release:site_releases(page, theme, published_at)"]);
    expect(site(store).release).toEqual({ page: db.published?.page, theme: db.published?.theme, publishedAt: db.published?.published_at });
    expect(snapshotOf(store).publishing).toBeUndefined();
    db.elsewhere([link("a"), link("b"), link("c")]);
    await store.reload();
    expect(db.selects.every((columns) => columns.includes("site_releases"))).toBe(true);
  });

  it("PGRST200 (the database has no site_releases): read again without it, publishing unavailable for the session", async () => {
    const db = new FakeDb();
    db.releaseTable = false;
    const requests = publishRoute(db);
    const store = await signedIn(db);
    expect(db.selects).toEqual(["*, release:site_releases(page, theme, published_at)", "*"]);
    expect(ids(store)).toEqual(["a", "b"]);
    expect(site(store).release).toBeUndefined();
    expect(snapshotOf(store).publishing).toBe("unavailable");
    // From now on the row is read without the embed, and nothing about publishing is asked or sent.
    db.elsewhere([link("a"), link("b"), link("c")]);
    await store.reload();
    expect(db.selects.slice(2)).toEqual(["*"]);
    expect(await store.publish()).toEqual({ ok: false, error: "unavailable" });
    expect(await store.setManualPublishing(true)).toEqual({ ok: false, error: "unavailable" });
    await store.refreshRelease({ force: true });
    expect(requests).toHaveLength(0);
    expect(db.selects.slice(2)).toEqual(["*"]);
    // Editing goes on as before.
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
  });

  it("a row read without the embed later keeps the release known here (replace)", async () => {
    const { db, store } = await manual();
    const known = site(store).release;
    // Say the relationship went missing (a restore): the read falls back to "*", which has no `release` key.
    db.releaseTable = false;
    db.elsewhere([link("a"), link("b"), link("theirs")]);
    await store.reload();
    expect(ids(store)).toEqual(["a", "b", "theirs"]);
    expect(site(store).release).toBe(known);
    expect(snapshotOf(store).publishing).toBe("unavailable");
  });

  it("replace() after a refused save takes the release the row carries", async () => {
    const { db, store } = await manual();
    const known = site(store).release;
    db.elsewhere([link("a"), link("b"), link("theirs")]);
    addLink(store, "mine");
    await vi.advanceTimersByTimeAsync(500);
    expect(snapshotOf(store).conflicts).toBe(1);
    expect(ids(store)).toEqual(["a", "b", "theirs"]);
    expect(site(store).release).toEqual(known);
  });

  it("updateSite keeps the release whatever the callback does, and a no-op stays a no-op (no save scheduled)", async () => {
    const { db, store } = await manual();
    const known = site(store).release;
    expect(store.updateSite((current) => current)).toEqual({ ok: true });
    expect(snapshotOf(store).sync).toBe("saved");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(db.writes).toHaveLength(0);
    store.updateSite(({ release: _dropped, ...current }) => ({ ...current, page: { ...current.page, blocks: [...current.page.blocks, link("c")] } }));
    expect(site(store).release).toBe(known);
    store.updateSite((current) => ({ ...current, release: { page: current.page, theme: current.theme, publishedAt: "2030-01-01T00:00:00Z" } }));
    expect(site(store).release).toBe(known);
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "c"]);
    // The row is saved as always; the published copy is never written by a save.
    expect(Object.keys(db.writes[0]?.values ?? {})).not.toContain("release");
    expect(site(store).release).toBe(known);
  });
});

describe("publish(): never a version the creator has not seen", () => {
  it("saves what waits, then publishes exactly the version that save answered", async () => {
    const { db, store } = await manual();
    const requests = publishRoute(db);
    addLink(store, "c");
    expect(hasUnpublished(site(store))).toBe(true);
    const outcome = await store.publish();
    expect(db.writes).toHaveLength(1);
    expect(requests).toEqual([{ action: "publish", expected: db.row.updated_at }]);
    expect(publishTokens).toEqual(["Bearer token"]);
    expect(outcome).toEqual({ ok: true, publishedAt: db.published?.published_at });
    expect(releaseIds(store)).toEqual(["a", "b", "c"]);
    expect(site(store).release?.publishedAt).toBe(db.published?.published_at);
    expect(hasUnpublished(site(store))).toBe(false);
    expect(snapshotOf(store).revision).toBe(0);
  });

  it("a waiting change meets a newer version from elsewhere while saving: stale, nothing is posted, the release stays", async () => {
    const { db, store } = await manual();
    const requests = publishRoute(db);
    const known = site(store).release;
    addLink(store, "mine");
    db.elsewhere([link("a"), link("b"), link("theirs")]);
    expect(await store.publish()).toEqual({ ok: false, error: "stale" });
    expect(requests).toHaveLength(0);
    expect(ids(store)).toEqual(["a", "b", "theirs"]);
    expect(snapshotOf(store).revision).toBe(1);
    expect(site(store).release).toEqual(known);
    expect(db.published?.page.blocks).toEqual(known?.page.blocks);
  });

  it("self-race: this tab's own save lands after the flush; one retry on the new version, no reload, no new revision", async () => {
    const { db, store } = await manual();
    const requests = publishRoute(db, { delay: 1_000 });
    const reload = vi.spyOn(store, "reload");
    const flushed = db.row.updated_at;
    const outcome = settle(store.publish());
    await vi.advanceTimersByTimeAsync(0);
    expect(requests).toEqual([{ action: "publish", expected: flushed }]);
    // Link details arrive while the publish is on its way (enrich): saved 400 ms later, before the answer.
    addLink(store, "late");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "late"]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(requests).toEqual([
      { action: "publish", expected: flushed },
      { action: "publish", expected: db.row.updated_at },
    ]);
    expect(outcome.value).toEqual({ ok: true, publishedAt: db.published?.published_at });
    expect(reload).not.toHaveBeenCalled();
    expect(snapshotOf(store).revision).toBe(0);
    expect(snapshotOf(store).conflicts).toBe(0);
    expect(releaseIds(store)).toEqual(["a", "b", "late"]);
    expect(db.published?.page.blocks).toEqual(db.row.page.blocks);
  });

  it("a badge-only change after the flush: the server's version is adopted and one retry publishes; the editor's history stays", async () => {
    const { db, store } = await manual();
    addLink(store, "c");
    await vi.advanceTimersByTimeAsync(500);
    const requests = publishRoute(db, {
      onArrival: (_request, index) => {
        // The team gives the badge as the first request arrives: a new version of the same content (sites_guard).
        if (index > 0) return;
        db.profile.verified = true;
        db.write({});
      },
    });
    const flushed = db.row.updated_at;
    const outcome = await store.publish();
    expect(requests.map((request) => request.expected)).toEqual([flushed, db.row.updated_at]);
    expect(outcome.ok).toBe(true);
    expect(snapshotOf(store).revision).toBe(0);
    expect(snapshotOf(store).baseUpdatedAt).toBe(db.row.updated_at);
    expect(releaseIds(store)).toEqual(["a", "b", "c"]);
    // The next change saves over the adopted version: no conflict.
    addLink(store, "d");
    await vi.advanceTimersByTimeAsync(500);
    expect(db.blocks()).toEqual(["a", "b", "c", "d"]);
    expect(snapshotOf(store).conflicts).toBe(0);
  });

  it("a change from elsewhere after the flush: the newer page is loaded and nothing is published (stale)", async () => {
    const { db, store } = await manual();
    const known = site(store).release;
    const before = db.published;
    const requests = publishRoute(db, {
      onArrival: () => {
        db.elsewhere([link("a"), link("b"), link("theirs")]);
      },
    });
    expect(await store.publish()).toEqual({ ok: false, error: "stale" });
    expect(requests).toHaveLength(1);
    expect(ids(store)).toEqual(["a", "b", "theirs"]);
    expect(snapshotOf(store).revision).toBe(1);
    expect(db.published).toEqual(before);
    expect(site(store).release).toEqual(known);
  });

  it("notManual (switched off elsewhere): the published copy is read again at once, inside the 30 s", async () => {
    const { db, store } = await manual();
    publishRoute(db);
    db.published = null;
    expect(site(store).release).toBeDefined();
    expect(await store.publish()).toEqual({ ok: false, error: "notManual" });
    expect(db.selects.at(-1)).toBe(RELEASE_ONLY);
    expect(site(store).release).toBeUndefined();
  });

  it("the route answers unavailable: publishing hides for the session, and nothing more is sent", async () => {
    const { db, store } = await manual();
    const requests = publishRoute(db);
    db.releaseTable = false;
    expect(await store.publish()).toEqual({ ok: false, error: "unavailable" });
    expect(snapshotOf(store).publishing).toBe("unavailable");
    expect(await store.publish()).toEqual({ ok: false, error: "unavailable" });
    expect(requests).toHaveLength(1);
  });

  it("a change that cannot be saved: nothing is posted", async () => {
    const { db, store } = await manual();
    const requests = publishRoute(db);
    db.failWrites = true;
    addLink(store, "c");
    expect(await store.publish()).toEqual({ ok: false, error: "serverError" });
    expect(requests).toHaveLength(0);
  });
});

describe("setManualPublishing()", () => {
  it("on: the saved page becomes the published copy, without a version", async () => {
    const db = new FakeDb();
    const requests = publishRoute(db);
    const store = await signedIn(db);
    addLink(store, "c");
    const outcome = await store.setManualPublishing(true);
    expect(requests).toEqual([{ action: "start" }]);
    expect(outcome).toEqual({ ok: true, publishedAt: db.published?.published_at });
    expect(releaseIds(store)).toEqual(["a", "b", "c"]);
    expect(hasUnpublished(site(store))).toBe(false);
  });

  it("on while a release exists already (another tab switched on first, or a retried start): this tab takes the server's copy", async () => {
    const db = new FakeDb();
    const requests = publishRoute(db);
    const store = await signedIn(db);
    // Another tab or device switched on a moment ago, with the page as it was then; this tab has not read it yet.
    db.published = db.copy();
    addLink(store, "c");
    const outcome = await store.setManualPublishing(true);
    // The start is idempotent: the server kept the first release and answered its time.
    expect(requests).toEqual([{ action: "start" }]);
    expect(outcome).toEqual({ ok: true, publishedAt: db.published.published_at });
    expect(db.selects.at(-1)).toBe(RELEASE_ONLY);
    expect(releaseIds(store)).toEqual(["a", "b"]);
    // So "c" is a change visitors do not see yet: the Publish button shows.
    expect(hasUnpublished(site(store))).toBe(true);
  });

  it("on, and the read back fails: the saved page stays the copy until the next refresh, which corrects it", async () => {
    const db = new FakeDb();
    publishRoute(db);
    const store = await signedIn(db);
    db.published = db.copy();
    addLink(store, "c");
    db.failReads = () => db.selects.at(-1) === RELEASE_ONLY;
    const switching = store.setManualPublishing(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await switching).toEqual({ ok: true, publishedAt: db.published.published_at });
    expect(releaseIds(store)).toEqual(["a", "b", "c"]);
    db.failReads = false;
    // Same time, other content: the refresh replaces it (the time alone does not name the copy).
    await store.refreshRelease({ force: true });
    expect(releaseIds(store)).toEqual(["a", "b"]);
    expect(hasUnpublished(site(store))).toBe(true);
  });

  it("on before the welcome flow is finished: notReady, no release", async () => {
    const db = new FakeDb();
    db.row.onboarded = false;
    publishRoute(db);
    const store = await signedIn(db);
    expect(await store.setManualPublishing(true)).toEqual({ ok: false, error: "notReady" });
    expect(site(store).release).toBeUndefined();
  });

  it("off: the saved version is sent, and the release goes", async () => {
    const { db, store } = await manual();
    const requests = publishRoute(db);
    addLink(store, "c");
    expect(await store.setManualPublishing(false)).toEqual({ ok: true, publishedAt: null });
    expect(requests).toEqual([{ action: "stop", expected: db.row.updated_at }]);
    expect(db.published).toBeNull();
    expect(site(store).release).toBeUndefined();
  });

  it("off while already off elsewhere (notManual) counts as done", async () => {
    const { db, store } = await manual();
    publishRoute(db);
    db.published = null;
    expect(await store.setManualPublishing(false)).toEqual({ ok: true, publishedAt: null });
    expect(site(store).release).toBeUndefined();
  });

  it("off with a newer version from elsewhere met while saving: stale, and stop is never posted", async () => {
    const { db, store } = await manual();
    const requests = publishRoute(db);
    const known = site(store).release;
    addLink(store, "mine");
    db.elsewhere([link("a"), link("b"), link("theirs")]);
    expect(await store.setManualPublishing(false)).toEqual({ ok: false, error: "stale" });
    expect(requests).toHaveLength(0);
    expect(db.published).not.toBeNull();
    expect(site(store).release).toEqual(known);
  });

  it("off after a badge-only change: one retry on the adopted version", async () => {
    const { db, store } = await manual();
    const requests = publishRoute(db, {
      onArrival: (_request, index) => {
        if (index > 0) return;
        db.profile.verified = true;
        db.write({});
      },
    });
    expect(await store.setManualPublishing(false)).toEqual({ ok: true, publishedAt: null });
    expect(requests).toHaveLength(2);
    expect(db.published).toBeNull();
    expect(snapshotOf(store).revision).toBe(0);
  });
});

describe("refreshRelease(): a publish or switch in another tab or on another device shows here", () => {
  it("runs on focus and when the tab comes back, at most every 30 s unless forced", async () => {
    const { db, store } = await manual();
    const reads = () => db.selects.filter((columns) => columns === RELEASE_ONLY).length;
    // Another tab publishes a new block.
    db.elsewhere([link("a"), link("b"), link("theirs")]);
    db.published = db.copy();
    listeners.get("focus")?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads()).toBe(0);
    expect(releaseIds(store)).toEqual(["a", "b"]);
    await vi.advanceTimersByTimeAsync(RELEASE_REFRESH);
    listeners.get("focus")?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads()).toBe(1);
    expect(releaseIds(store)).toEqual(["a", "b", "theirs"]);
    // Back on screen right after: throttled.
    listeners.get("visibilitychange")?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads()).toBe(1);
    // Switched off in the other tab; forced, it reads at once.
    db.published = null;
    await store.refreshRelease({ force: true });
    expect(reads()).toBe(2);
    expect(site(store).release).toBeUndefined();
    // And the tab coming back after 30 s reads again.
    db.published = db.copy();
    await vi.advanceTimersByTimeAsync(RELEASE_REFRESH);
    listeners.get("visibilitychange")?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads()).toBe(3);
    expect(site(store).release?.publishedAt).toBe(db.published.published_at);
  });

  it("an unchanged release keeps the snapshot as it is; a failed read changes nothing", async () => {
    const { db, store } = await manual();
    const before = store.getSnapshot();
    await store.refreshRelease({ force: true });
    expect(store.getSnapshot()).toBe(before);
    db.failReads = true;
    db.published = null;
    const refreshing = store.refreshRelease({ force: true });
    await vi.advanceTimersByTimeAsync(10_000);
    await refreshing;
    expect(site(store).release).toBeDefined();
  });

  it("a refresh that started before this tab's own publish never puts the older copy back", async () => {
    const { db, store } = await manual();
    publishRoute(db);
    const older = db.published;
    db.readDelay = 1_000;
    const refreshing = store.refreshRelease({ force: true });
    await vi.advanceTimersByTimeAsync(100);
    db.readDelay = 0;
    addLink(store, "c");
    await store.publish();
    expect(releaseIds(store)).toEqual(["a", "b", "c"]);
    // That read saw the row before the publish reached the database: it answers the older copy.
    db.published = older;
    await vi.advanceTimersByTimeAsync(1_000);
    await refreshing;
    expect(db.selects.at(-1)).toBe(RELEASE_ONLY);
    expect(releaseIds(store)).toEqual(["a", "b", "c"]);
  });
});

describe("a read of the row never puts an older published copy back", () => {
  it("a reload that started before this tab's own publish keeps the release this tab published (replace)", async () => {
    const { db, store } = await manual();
    publishRoute(db);
    const older = db.published;
    db.readDelay = 1_000;
    const reloading = store.reload();
    await vi.advanceTimersByTimeAsync(100);
    db.readDelay = 0;
    addLink(store, "c");
    await store.publish();
    expect(releaseIds(store)).toEqual(["a", "b", "c"]);
    // The iPhone app changed the page meanwhile, and that read saw the release from before the publish.
    db.elsewhere([link("a"), link("b"), link("c"), link("app")]);
    db.published = older;
    await vi.advanceTimersByTimeAsync(1_000);
    await reloading;
    expect(ids(store)).toEqual(["a", "b", "c", "app"]);
    expect(releaseIds(store)).toEqual(["a", "b", "c"]);
  });

  it("a read that started after it takes the release it carries, also an older-looking one (switched elsewhere)", async () => {
    const { db, store } = await manual();
    publishRoute(db);
    addLink(store, "c");
    await store.publish();
    db.elsewhere([link("a"), link("app")]);
    db.published = null;
    await store.reload();
    expect(ids(store)).toEqual(["a", "app"]);
    expect(site(store).release).toBeUndefined();
  });
});

describe("a build without manual publishing (NEXT_PUBLIC_MANUAL_PUBLISHING not set with real accounts)", () => {
  it("reads the row without the embed, and never asks or sends anything about publishing", async () => {
    flags.manualPublishing = false;
    vi.resetModules();
    try {
      const { SupabaseAccountStore: Store } = await import("./supabase-store");
      const db = new FakeDb();
      const requests = publishRoute(db);
      const store = new Store(() => db.client() as never, () => Promise.resolve({ device: { type: "desktop", os: "", browser: "" }, deviceId: "dev_000000000000" }));
      store.subscribe(() => undefined);
      db.authListener?.("SIGNED_IN", { user: { id: ID, email: "mira@example.com" }, access_token: "token" });
      await vi.advanceTimersByTimeAsync(0);
      expect(db.selects).toEqual(["*"]);
      expect(await store.publish()).toEqual({ ok: false, error: "unavailable" });
      expect(await store.setManualPublishing(true)).toEqual({ ok: false, error: "unavailable" });
      await store.refreshRelease({ force: true });
      expect(requests).toHaveLength(0);
      expect(db.selects).toEqual(["*"]);
    } finally {
      flags.manualPublishing = true;
    }
  });
});

describe("exportData: the account's connected artists (tour dates, ADR 0104) and its bookings (ADR 0110 §17)", () => {
  interface Answer {
    data: unknown;
    error: { code: string; message: string } | null;
  }
  /**
   * A read of a table the export lists, as PostgREST answers it: chained, then awaited. `eq` keeps the rows it matches and
   * `select` only the columns it names, so rows of other accounts (which a team role reads) show what the query lets out.
   */
  interface ListQuery extends PromiseLike<Answer> {
    select: (columns: string) => ListQuery;
    eq: (column: string, value: unknown) => ListQuery;
    order: () => ListQuery;
    limit: () => ListQuery;
    range: (from: number, to: number) => ListQuery;
    maybeSingle: () => Promise<Answer>;
  }

  /** A select's top-level columns, an embedded table (`event_feeds!inner(provider, external_id)`) with its own. */
  function selected(columns: string): [string, string[] | null][] {
    const parts: string[] = [];
    let depth = 0;
    let part = "";
    for (const char of columns) {
      depth += char === "(" ? 1 : char === ")" ? -1 : 0;
      if (char === "," && depth === 0) {
        parts.push(part.trim());
        part = "";
      } else part += char;
    }
    if (part.trim() !== "") parts.push(part.trim());
    return parts.map((column) => {
      const embedded = /^(\w+)(?:!\w+)?\((.*)\)$/.exec(column);
      return embedded ? [embedded[1] ?? "", (embedded[2] ?? "").split(",").map((inner) => inner.trim())] : [column, null];
    });
  }
  /** A row's value at `column`, or at `table.column` inside an embedded table (a filter PostgREST takes on `!inner`). */
  const valueAt = (row: Record<string, unknown>, column: string): unknown =>
    column.split(".").reduce<unknown>((value, key) => (typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined), row);
  const pick = (row: Record<string, unknown>, columns: [string, string[] | null][]): Record<string, unknown> =>
    Object.fromEntries(columns.map(([column, inner]) => [column, inner ? pick((row[column] ?? {}) as Record<string, unknown>, inner.map((name) => [name, null])) : row[column]]));

  /** The store over `db`, with every table but the page's, and a function of the database, answered from `tables` (none: an empty list, null). */
  async function exporting(db: FakeDb, tables: Record<string, Answer>) {
    const asked: Record<string, string> = {};
    const scoped: Record<string, [string, unknown][]> = {};
    const ranges: [string, number, number][] = [];
    const list = (table: string): ListQuery => {
      const answer = tables[table] ?? { data: [], error: null };
      const filters: [string, unknown][] = [];
      scoped[table] = filters;
      const read = (): Answer => {
        if (!Array.isArray(answer.data)) return answer;
        const columns = selected(asked[table] ?? "*");
        const rows = (answer.data as Record<string, unknown>[]).filter((row) => filters.every(([column, value]) => valueAt(row, column) === value));
        return { ...answer, data: columns.some(([column]) => column === "*") ? rows : rows.map((row) => pick(row, columns)) };
      };
      const query: ListQuery = {
        select: (columns) => {
          asked[table] = columns;
          return query;
        },
        eq: (column, value) => {
          filters.push([column, value]);
          return query;
        },
        order: () => query,
        limit: () => query,
        range: (from, to) => {
          ranges.push([table, from, to]);
          return query;
        },
        maybeSingle: () => {
          const { data, error } = read();
          const first: unknown = Array.isArray(data) ? data[0] : data;
          return Promise.resolve({ data: first ?? null, error });
        },
        then: (fulfilled, rejected) => Promise.resolve(read()).then(fulfilled, rejected),
      };
      return query;
    };
    const client = () => {
      const base = db.client();
      return {
        ...base,
        from: (table: string) => (table === "sites" || table === "profiles" ? base.from(table) : list(table)),
        rpc: (name: string) => (tables[name] ? Promise.resolve(tables[name]) : base.rpc(name)),
      };
    };
    const store = new SupabaseAccountStore(() => client() as never, () => Promise.resolve({ device: { type: "desktop", os: "", browser: "" }, deviceId: "dev_000000000000" }));
    store.subscribe(() => undefined);
    db.authListener?.("SIGNED_IN", { user: { id: ID, email: "mira@example.com" }, access_token: "token" });
    await vi.advanceTimersByTimeAsync(0);
    const exported = store.exportData();
    exported.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    interface Exported {
      eventFeeds: { id: string; name: string; seenShows: unknown[] }[];
      fanList: unknown[];
      customDomain: unknown;
      site: unknown;
      invoices: unknown;
      subscription: unknown;
      signIns: { id: string }[];
      versions: { keptAt: string; savedAt: string | null; snapshot: unknown }[];
      bookings?: unknown;
      assistants: { connections: Record<string, unknown>[]; suggestions: Record<string, unknown>[] };
    }
    return { exported: JSON.parse(await exported) as Exported, asked, scoped, ranges };
  }

  it("lists the confirmed fan list (address, form, language, times) of this account only, read in pages (ADR 0122)", async () => {
    const OTHER = "7e1d2c3b-aaaa-4bbb-8ccc-ddddeeeeffff";
    const db = new FakeDb();
    const fan = (profile: string, email: string, status = "confirmed") => ({
      profile_id: profile,
      id: `f-${email}`,
      email,
      status,
      source_block: "news",
      locale: "de",
      consented_at: "2026-12-10T09:00:00+00:00",
      confirmed_at: status === "confirmed" ? "2026-12-10T09:05:00+00:00" : null,
      confirm_hash: "a".repeat(64),
    });
    const { exported, asked, scoped, ranges } = await exporting(db, {
      fan_subscribers: { data: [fan(ID, "lena@example.com"), fan(OTHER, "someone@example.com"), fan(ID, "late@example.com", "pending")], error: null },
    });
    expect(exported.fanList).toEqual([
      { email: "lena@example.com", source: "news", locale: "de", signedUpAt: "2026-12-10T09:00:00+00:00", confirmedAt: "2026-12-10T09:05:00+00:00" },
    ]);
    // Scoped in the query, confirmed only, never a link's hash; the first page of 1,000 rows.
    expect(scoped.fan_subscribers).toEqual([
      ["profile_id", ID],
      ["status", "confirmed"],
    ]);
    expect(asked.fan_subscribers).toBe("id, email, source_block, locale, consented_at, confirmed_at");
    expect(asked.fan_subscribers).not.toMatch(/hash/);
    expect(ranges).toEqual([["fan_subscribers", 0, 999]]);
  });

  it("lists no fans while the database has no fan list yet", async () => {
    const db = new FakeDb();
    const { exported } = await exporting(db, { fan_subscribers: { data: null, error: { code: "42P01", message: "relation does not exist" } } });
    expect(exported.fanList).toEqual([]);
  });

  it("lists the connection (provider, artist, name, address, times) and never the provider's shows", async () => {
    const db = new FakeDb();
    const row = { profile_id: ID, provider: "ticketmaster", external_id: "K8vZ917abc", name: "Nachtfalter", url: "https://www.ticketmaster.de/artist/123456", created_at: "2026-12-01T09:00:00+00:00", synced_at: "2026-12-03T04:17:00+00:00" };
    const { exported, asked } = await exporting(db, { event_feeds: { data: [row], error: null } });
    expect(exported.eventFeeds).toEqual([
      {
        provider: "ticketmaster",
        id: "K8vZ917abc",
        name: "Nachtfalter",
        url: "https://www.ticketmaster.de/artist/123456",
        createdAt: "2026-12-01T09:00:00+00:00",
        syncedAt: "2026-12-03T04:17:00+00:00",
        seenShows: [],
      },
    ]);
    expect(asked.event_feeds).toBe("provider, external_id, name, url, created_at, synced_at");
    expect(asked.event_feeds).not.toMatch(/items/);
    expect(exported.site).toBeTruthy();
  });

  it("exports only this account's sign-ins, subscription, invoices and artists, though a team role reads every customer's", async () => {
    // A team member's export: the security, billing and customer read policies let them read other accounts' rows too.
    const OTHER = "7e1d2c3b-aaaa-4bbb-8ccc-ddddeeeeffff";
    const db = new FakeDb();
    const signIn = (profile: string, id: string) => ({ profile_id: profile, id, at: "2026-12-02T08:00:00+00:00", result: "success", ip: "203.0.113.7", country: null, city: null, device: null, device_id: "dev_000000000000", signature: null });
    const invoice = (profile: string, id: string, cents: number) => ({ profile_id: profile, id, at: "2026-11-01T00:00:00+00:00", amount_cents: cents, status: "paid" });
    const feed = (profile: string, id: string, name: string) => ({ profile_id: profile, provider: "ticketmaster", external_id: id, name, url: `https://www.ticketmaster.de/artist/${id}`, created_at: "2026-12-01T09:00:00+00:00", synced_at: null });
    const { exported, scoped } = await exporting(db, {
      sign_ins: { data: [signIn(OTHER, "si_other"), signIn(ID, "si_own")], error: null },
      subscriptions: { data: [{ profile_id: OTHER, plan: "business", status: "active", started_at: "2026-01-01T00:00:00+00:00", renews_at: null, trial_ends_at: null, canceled_at: null }, { profile_id: ID, plan: "pro", status: "active", started_at: "2026-10-01T00:00:00+00:00", renews_at: null, trial_ends_at: null, canceled_at: null }], error: null },
      invoices: { data: [invoice(OTHER, "in_other", 4_900), invoice(ID, "in_own", 900)], error: null },
      event_feeds: { data: [feed(OTHER, "K8vZ917xyz", "Fremde Band"), feed(ID, "K8vZ917abc", "Nachtfalter")], error: null },
    });
    for (const table of ["sign_ins", "subscriptions", "invoices", "event_feeds", "custom_domains"]) expect(scoped[table], table).toEqual([["profile_id", ID]]);
    expect(scoped.event_feed_seen).toEqual([["event_feeds.profile_id", ID]]);
    expect(exported.signIns.map((event) => event.id)).toEqual(["si_own"]);
    expect(exported.subscription).toEqual({ plan: "pro", status: "active", started_at: "2026-10-01T00:00:00+00:00", renews_at: null, trial_ends_at: null, canceled_at: null });
    expect(exported.invoices).toEqual([{ id: "in_own", at: "2026-11-01T00:00:00+00:00", amount_cents: 900, status: "paid" }]);
    expect(exported.eventFeeds.map((artist) => artist.name)).toEqual(["Nachtfalter"]);
    expect(JSON.stringify(exported)).not.toMatch(/in_other|si_other|Fremde Band|business/);
  });

  it("lists the earlier versions of the page (ADR 0120), only this account's, with when each was kept and saved", async () => {
    const OTHER = "7e1d2c3b-aaaa-4bbb-8ccc-ddddeeeeffff";
    const version = (profile: string, bio: string, savedAt: string | null) => ({ id: 1, profile_id: profile, created_at: "2026-12-10T09:00:00+00:00", saved_at: savedAt, snapshot: { page: { profile: { bio } }, theme: {}, legal: {} } });
    const { exported, asked, scoped } = await exporting(new FakeDb(), {
      site_versions: { data: [version(OTHER, "Fremd", null), version(ID, "Früher", "2026-12-10T08:50:00+00:00")], error: null },
    });
    expect(scoped.site_versions).toEqual([["profile_id", ID]]);
    expect(asked.site_versions).toBe("created_at, saved_at, snapshot");
    expect(exported.versions).toEqual([{ keptAt: "2026-12-10T09:00:00+00:00", savedAt: "2026-12-10T08:50:00+00:00", snapshot: { page: { profile: { bio: "Früher" } }, theme: {}, legal: {} } }]);
    expect(JSON.stringify(exported)).not.toContain("Fremd");
    // No such table yet (the migration not applied) lists none, and the export goes through.
    const missing = await exporting(new FakeDb(), { site_versions: { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.site_versions' in the schema cache" } } });
    expect(missing.exported.versions).toEqual([]);
  });

  it("names the account's own domain with its check state (ADR 0125), only this account's, and none without the table", async () => {
    const OTHER = "7e1d2c3b-aaaa-4bbb-8ccc-ddddeeeeffff";
    const row = (profile: string, hostname: string) => ({
      id: `id-${hostname}`,
      profile_id: profile,
      hostname,
      status: "active",
      token: "0123456789abcdef0123456789abcdef",
      vercel_records: [],
      created_at: "2026-12-01T09:00:00+00:00",
      verified_at: "2026-12-01T09:05:00+00:00",
      active_at: "2026-12-01T09:30:00+00:00",
      last_checked_at: "2026-12-02T04:41:00+00:00",
      last_error: null,
      updated_at: "2026-12-02T04:41:00+00:00",
    });
    const { exported, asked } = await exporting(new FakeDb(), { custom_domains: { data: [row(OTHER, "fremd.example.test"), row(ID, "mira.example.test")], error: null } });
    expect(exported.customDomain).toEqual({
      hostname: "mira.example.test",
      status: "active",
      token: "0123456789abcdef0123456789abcdef",
      records: [],
      createdAt: "2026-12-01T09:00:00+00:00",
      verifiedAt: "2026-12-01T09:05:00+00:00",
      activeAt: "2026-12-01T09:30:00+00:00",
      lastCheckedAt: "2026-12-02T04:41:00+00:00",
      lastError: null,
    });
    expect(asked.custom_domains).toBe("hostname, status, token, vercel_records, created_at, verified_at, active_at, last_checked_at, last_error");
    expect(JSON.stringify(exported)).not.toMatch(/fremd\.example\.test/);

    expect((await exporting(new FakeDb(), {})).exported.customDomain).toBeNull();
    const missing = await exporting(new FakeDb(), { custom_domains: { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.custom_domains' in the schema cache" } } });
    expect(missing.exported.customDomain).toBeNull();
    expect(missing.exported.site).toBeTruthy();
  });

  it("lists the AI assistants connected and their waiting suggestions (ADR 0126), only this account's, never a token", async () => {
    const OTHER = "7e1d2c3b-aaaa-4bbb-8ccc-ddddeeeeffff";
    const grant = (profile: string, name: string, revoked: string | null) => ({
      id: `grant-${name}`,
      profile_id: profile,
      client_id: "lkc_00000000000000000000000000000000",
      client_name: name,
      redirect_host: "assistant.example",
      scopes: ["page:read", "page:suggest"],
      created_at: "2026-12-10T09:00:00+00:00",
      last_used_at: null,
      revoked_at: revoked,
    });
    const suggestion = (profile: string, name: string) => ({ id: `s-${name}`, profile_id: profile, grant_id: null, client_name: name, ops: [{ kind: "remove", id: "b1" }], revision: 2, created_at: "2026-12-10T09:05:00+00:00", updated_at: "2026-12-10T09:06:00+00:00" });
    const { exported, asked, scoped } = await exporting(new FakeDb(), {
      mcp_grants: { data: [grant(OTHER, "Fremder Assistent", null), grant(ID, "Mein Assistent", null), grant(ID, "Alter Assistent", "2026-12-11T10:00:00+00:00")], error: null },
      mcp_suggestions: { data: [suggestion(OTHER, "Fremder Assistent"), suggestion(ID, "Mein Assistent")], error: null },
    });
    expect(scoped.mcp_grants).toEqual([["profile_id", ID]]);
    expect(scoped.mcp_suggestions).toEqual([["profile_id", ID]]);
    expect(asked.mcp_grants).not.toMatch(/client_id|token/);
    expect(exported.assistants.connections).toEqual([
      { name: "Mein Assistent", returnsTo: "assistant.example", scopes: ["page:read", "page:suggest"], connectedAt: "2026-12-10T09:00:00+00:00", lastUsedAt: null, endedAt: null },
      { name: "Alter Assistent", returnsTo: "assistant.example", scopes: ["page:read", "page:suggest"], connectedAt: "2026-12-10T09:00:00+00:00", lastUsedAt: null, endedAt: "2026-12-11T10:00:00+00:00" },
    ]);
    expect(exported.assistants.suggestions).toEqual([{ from: "Mein Assistent", changes: [{ kind: "remove", id: "b1" }], createdAt: "2026-12-10T09:05:00+00:00", updatedAt: "2026-12-10T09:06:00+00:00" }]);
    expect(JSON.stringify(exported)).not.toContain("Fremder");
    // A database without the tables lists none, and the export goes through.
    const failed = await exporting(new FakeDb(), { mcp_grants: { data: null, error: { code: "PGRST205", message: "no table" } }, mcp_suggestions: { data: null, error: { code: "PGRST205", message: "no table" } } });
    expect(failed.exported.assistants).toEqual({ connections: [], suggestions: [] });
  });

  it("lists none while the hosted database has no such table yet, and the export still goes through", async () => {
    const db = new FakeDb();
    const { exported } = await exporting(db, { event_feeds: { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.event_feeds' in the schema cache" } } });
    expect(exported.eventFeeds).toEqual([]);
    expect(exported.site).toBeTruthy();
  });

  it("lists, per artist, which of its shows were read and when first (ADR 0104, new shows), only this account's", async () => {
    const OTHER = "7e1d2c3b-aaaa-4bbb-8ccc-ddddeeeeffff";
    const db = new FakeDb();
    const feed = (profile: string, id: string, name: string) => ({ profile_id: profile, provider: "ticketmaster", external_id: id, name, url: null, created_at: "2026-12-01T09:00:00+00:00", synced_at: null });
    const seen = (profile: string, artist: string, show: string, atConnect: boolean) => ({
      feed_id: `feed-${artist}`,
      show_id: show,
      show_date: "2027-02-14",
      first_seen_at: "2026-12-02T06:00:00+00:00",
      at_connect: atConnect,
      event_feeds: { profile_id: profile, provider: "ticketmaster", external_id: artist },
    });
    const tables = {
      event_feeds: { data: [feed(ID, "K8vZ917abc", "Nachtfalter"), feed(ID, "K8vZ917def", "Mira Sonnfeld"), feed(OTHER, "K8vZ917xyz", "Fremde Band")], error: null },
      event_feed_seen: { data: [seen(ID, "K8vZ917abc", "Z7a1", true), seen(OTHER, "K8vZ917xyz", "Z7other", false), seen(ID, "K8vZ917abc", "Z7a2", false)], error: null },
    };
    const { exported, asked } = await exporting(db, tables);
    expect(exported.eventFeeds.map(({ name, seenShows }) => [name, seenShows])).toEqual([
      [
        "Nachtfalter",
        [
          { id: "Z7a1", date: "2027-02-14", firstSeenAt: "2026-12-02T06:00:00+00:00", atConnect: true },
          { id: "Z7a2", date: "2027-02-14", firstSeenAt: "2026-12-02T06:00:00+00:00", atConnect: false },
        ],
      ],
      ["Mira Sonnfeld", []],
    ]);
    expect(asked.event_feed_seen).toBe("show_id, show_date, first_seen_at, at_connect, event_feeds!inner(provider, external_id)");
    expect(JSON.stringify(exported)).not.toMatch(/Z7other|feed-K8vZ917/);

    // No such table yet: every artist lists none, and the export goes through.
    const missing = await exporting(new FakeDb(), { ...tables, event_feed_seen: { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.event_feed_seen' in the schema cache" } } });
    expect(missing.exported.eventFeeds.map(({ seenShows }) => seenShows)).toEqual([[], []]);
  });

  it("makes no file when a part of it could not be read: it would say that there are no invoices", async () => {
    for (const part of [
      "sign_ins",
      "subscriptions",
      "invoices",
      "event_feeds",
      "event_feed_seen",
      "site_versions",
      "fan_subscribers",
      "custom_domains",
      "mcp_grants",
      "mcp_suggestions",
      "my_referrals",
      "my_verification_requests",
    ]) {
      await expect(exporting(new FakeDb(), { [part]: { data: null, error: { code: "", message: "TypeError: Failed to fetch" } } }), part).rejects.toThrow("export");
      const { exported } = await exporting(new FakeDb(), { [part]: { data: null, error: { code: "PGRST205", message: "not in the schema cache" } } });
      expect(exported.site, part).toBeTruthy();
    }
  });

  it("while bookings are off loads nothing of them, and the file has no such part", async () => {
    const { exported, asked } = await exporting(new FakeDb(), {});
    expect(exported).not.toHaveProperty("bookings");
    expect(bookings.loaded).toBe(0);
    expect(Object.keys(asked).filter((table) => table.startsWith("booking"))).toEqual([]);
  });

  it("carries the account's bookings while they are on, and makes no file without them when they cannot be read", async () => {
    flags.bookings = true;
    try {
      const { exported } = await exporting(new FakeDb(), {});
      expect(exported.bookings).toEqual({ services: [{ title: "Beratung" }] });
      expect(exported.site).toBeTruthy();
      expect(bookings.langs).toEqual(["de"]);
      bookings.answer = () => Promise.reject(new Error("offline"));
      await expect(exporting(new FakeDb(), {})).rejects.toThrow("offline");
    } finally {
      flags.bookings = false;
    }
  });
});

describe("the server hears of what visitors can see (./visitor-news.ts)", () => {
  type Store = InstanceType<typeof SupabaseAccountStore>;
  /** Longer than a change needs to be saved (the store's own delay), shorter than the quiet moment. */
  const SAVED = 500;
  const profile = (store: Store, patch: Partial<Page["profile"]>) => store.updateSite((current) => ({ ...current, page: { ...current.page, profile: { ...current.page.profile, ...patch } } }));
  const photo = (store: Store, file: string) => profile(store, { avatar: { src: file, alt: "" } });
  const blocks = (store: Store, change: (blocks: Block[]) => Block[]) => store.updateSite((current) => ({ ...current, page: { ...current.page, blocks: change(current.page.blocks) } }));
  const switchOff = (store: Store, id: string) => blocks(store, (all) => all.map((block) => (block.id === id ? { ...block, visible: false } : block)));
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const hide = () => {
    showing("hidden");
    listeners.get("visibilitychange")?.();
  };
  /** The page's own keepalive save, answered (`hold`: it never is). */
  const keepalive = (db: FakeDb, hold = false) =>
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      db.write(JSON.parse(init.body as string) as Record<string, unknown>);
      return hold ? new Promise(() => undefined) : Promise.resolve(new Response(JSON.stringify([{ updated_at: db.row.updated_at }]), { status: 200 }));
    });
  /** An account that publishes by hand, its page published as it is. */
  const byHand = async () => {
    const db = new FakeDb();
    db.published = db.copy();
    return { db, store: await signedIn(db) };
  };

  it("published automatically: a photo is told once it is saved and nothing followed it for a moment", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    photo(store, "https://x.test/1.jpg");
    await wait(SAVED);
    expect(db.row.page.profile).toMatchObject({ avatar: { src: "https://x.test/1.jpg" } });
    expect(server.told).toEqual([]);
    // Typing meanwhile: every save starts the moment again.
    for (const bio of ["N", "Ne", "Neu"]) {
      profile(store, { bio });
      await wait(SAVED);
    }
    expect(server.told).toEqual([]);
    await wait(QUIET);
    expect(server.told).toEqual([{ token: "token" }]);
    // Taken away again: told again.
    photo(store, "none:");
    await wait(SAVED + QUIET);
    expect(server.told).toHaveLength(2);
    await wait(60_000);
    expect(server.told).toHaveLength(2);
  });

  it("the look and the imprint count, what the page is for and the welcome of a prepared page do not", async () => {
    const store = await signedIn(new FakeDb());
    store.updateSite((current) => ({ ...current, kind: "music", prepared: { at: "2026-12-01", seen: true } }));
    await wait(SAVED + QUIET);
    expect(server.told).toHaveLength(0);
    store.updateSite((current) => ({ ...current, theme: { template: "daylight" } }));
    await wait(SAVED + QUIET);
    store.updateSite((current) => ({ ...current, legal: { ...current.legal, name: "Mira Lind" } }));
    await wait(SAVED + QUIET);
    expect(server.told).toHaveLength(2);
  });

  it("a block, the page or the kit switched off is told with its save", async () => {
    const store = await signedIn(new FakeDb());
    switchOff(store, "a");
    await wait(SAVED);
    expect(server.told).toHaveLength(1);
    profile(store, { visibility: { paused: true } });
    await wait(SAVED);
    profile(store, { visibility: undefined, mediaKit: { on: true } });
    await wait(SAVED);
    profile(store, { mediaKit: { on: false } });
    await wait(SAVED);
    expect(server.told).toHaveLength(4);
    // The words of a block nobody sees.
    blocks(store, (all) => all.map((block) => (block.id === "a" ? { ...block, title: "Neu" } : block) as Block));
    await wait(SAVED + QUIET);
    expect(server.told).toHaveLength(4);
  });

  it("published by hand: a saved change says nothing, a hide and the live settings do (ADR 0098)", async () => {
    const { db, store } = await byHand();
    photo(store, "https://x.test/1.jpg");
    blocks(store, (all) => [...all.slice(1), link("c")]);
    store.updateSite((current) => ({ ...current, theme: { template: "daylight" } }));
    await wait(SAVED);
    expect(db.blocks()).toEqual(["b", "c"]);
    hide();
    listeners.get("pagehide")?.();
    await wait(60_000);
    expect(server.told).toEqual([]);
    showing("visible");
    switchOff(store, "b");
    await wait(SAVED);
    expect(server.told).toHaveLength(1);
    profile(store, { visibility: { paused: true } });
    await wait(SAVED);
    expect(server.told).toHaveLength(2);
    // Published: the route itself drops the copies.
    await wait(RELEASE_REFRESH);
    publishRoute(db);
    expect(await store.publish()).toMatchObject({ ok: true });
    await wait(60_000);
    expect(server.told).toHaveLength(2);
  });

  it("switched off on another device: what this tab saved since went public untold, and is told once it knows", async () => {
    const { db, store } = await byHand();
    db.published = null;
    addLink(store, "c");
    await wait(RELEASE_REFRESH);
    expect(server.told).toEqual([]);
    listeners.get("focus")?.();
    await wait(0);
    expect(site(store).release).toBeUndefined();
    expect(server.told).toHaveLength(1);
    // With nothing saved here since, the other device's word was enough.
    const other = await byHand();
    other.db.published = null;
    await wait(RELEASE_REFRESH);
    listeners.get("focus")?.();
    await wait(60_000);
    expect(site(other.store).release).toBeUndefined();
    expect(server.told).toHaveLength(1);
  });

  it("switched back to automatic here: a save that lands before the slow answer is told, and nothing is told twice", async () => {
    const { db, store } = await byHand();
    photo(store, "https://x.test/private.jpg");
    await wait(SAVED);
    // The database acts and the route drops the copies at once; its answer needs five seconds.
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      const { status, body } = db.publishing(JSON.parse(init.body as string) as PublishRequest);
      return new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })), 5_000));
    });
    const stopped = store.setManualPublishing(false);
    await wait(100);
    expect(db.published).toBeNull();
    photo(store, "https://x.test/after.jpg");
    await wait(SAVED);
    expect(db.row.page.profile).toMatchObject({ avatar: { src: "https://x.test/after.jpg" } });
    expect(server.told).toEqual([]);
    await wait(5_000);
    expect(await stopped).toMatchObject({ ok: true });
    expect(server.told).toHaveLength(1);
    await wait(RELEASE_REFRESH);
    listeners.get("focus")?.();
    await wait(60_000);
    expect(server.told).toHaveLength(1);
  });

  it("switched off on another device after this tab looked: the saves from before were private, and that device told", async () => {
    const { db, store } = await byHand();
    photo(store, "https://x.test/1.jpg");
    await wait(RELEASE_REFRESH);
    listeners.get("focus")?.();
    await wait(0);
    db.published = null;
    await wait(RELEASE_REFRESH);
    listeners.get("focus")?.();
    await wait(60_000);
    expect(site(store).release).toBeUndefined();
    expect(server.told).toEqual([]);
  });

  it("published automatically: a change nobody can see says nothing, however often the window gets the focus", async () => {
    const store = await signedIn(new FakeDb());
    store.updateSite((current) => ({ ...current, kind: "music" }));
    await wait(SAVED);
    for (let looked = 0; looked < 3; looked += 1) {
      await wait(RELEASE_REFRESH);
      listeners.get("focus")?.();
    }
    await wait(60_000);
    expect(server.told).toEqual([]);
  });

  it("a version from another tab or device is not this tab's to tell, nor is a change it lost to one", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    db.elsewhere([link("theirs")]);
    await store.reload();
    db.elsewhere([link("theirs"), link("newer")]);
    switchOff(store, "theirs");
    await wait(SAVED + QUIET);
    expect(ids(store)).toEqual(["theirs", "newer"]);
    await store.changeUsername("mira-lind");
    await wait(60_000);
    expect(server.told).toEqual([]);
  });

  it("the tab is hidden: what waits goes at once, a change not saved yet as soon as it is", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    keepalive(db);
    photo(store, "https://x.test/1.jpg");
    await wait(SAVED);
    hide();
    expect(server.told).toEqual([{ token: "token" }]);
    showing("visible");
    await wait(60_000);
    expect(server.told).toHaveLength(1);
    // Not saved yet: said beside its save (a phone may freeze the page before the answer), and again once it is in.
    photo(store, "https://x.test/2.jpg");
    hide();
    expect(server.told.slice(1)).toEqual([{ token: "token", late: true }]);
    await wait(0);
    expect(server.told.slice(1)).toEqual([{ token: "token", late: true }, { token: "token" }]);
  });

  it("the phone freezes the page right after it is hidden: the word has left beside the save; a private save has none", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    keepalive(db, true);
    photo(store, "https://x.test/1.jpg");
    hide();
    expect(db.row.page.profile).toMatchObject({ avatar: { src: "https://x.test/1.jpg" } });
    expect(server.told).toEqual([{ token: "token", late: true }]);
    // Then the page is closed for good: the server knows already.
    listeners.get("pagehide")?.();
    expect(server.told).toHaveLength(1);

    server.told = [];
    showing("visible");
    const hand = await byHand();
    keepalive(hand.db, true);
    photo(hand.store, "https://x.test/2.jpg");
    hide();
    listeners.get("pagehide")?.();
    expect(hand.db.row.page.profile).toMatchObject({ avatar: { src: "https://x.test/2.jpg" } });
    expect(server.told).toEqual([]);
  });

  it("another window takes over (a chat, to paste the address): what waits goes at once, and so does what is saved then", async () => {
    const store = await signedIn(new FakeDb());
    photo(store, "https://x.test/1.jpg");
    await wait(SAVED);
    page.focused = false;
    listeners.get("blur")?.();
    expect(server.told).toHaveLength(1);
    await wait(0);
    photo(store, "https://x.test/2.jpg");
    listeners.get("blur")?.();
    expect(server.told).toHaveLength(1);
    await wait(SAVED);
    expect(server.told).toHaveLength(2);
  });

  it("the tab is closed: what waits leaves with it, and beside a save on its way as a word the server acts on twice", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    keepalive(db, true);
    photo(store, "https://x.test/1.jpg");
    await wait(SAVED);
    listeners.get("pagehide")?.();
    expect(server.told).toEqual([{ token: "token" }]);
    // The next page, closed before its change was saved.
    server.told = [];
    const next = await signedIn(db);
    photo(next, "https://x.test/2.jpg");
    listeners.get("pagehide")?.();
    hide();
    await wait(60_000);
    expect(db.row.page.profile).toMatchObject({ avatar: { src: "https://x.test/2.jpg" } });
    expect(server.told).toEqual([{ token: "token", late: true }]);
  });

  it("a word that got lost goes again when the line is back, and with the next save; nobody sees an error", async () => {
    const store = await signedIn(new FakeDb());
    server.answer = () => Promise.resolve({ ok: false });
    switchOff(store, "a");
    await wait(60_000);
    expect(server.told).toHaveLength(1);
    expect(snapshotOf(store).sync).toBe("saved");
    listeners.get("online")?.();
    await wait(0);
    expect(server.told).toHaveLength(2);
    server.answer = () => Promise.resolve({ ok: true });
    store.updateSite((current) => ({ ...current, kind: "music" }));
    photo(store, "https://x.test/1.jpg");
    await wait(SAVED + QUIET);
    expect(server.told).toHaveLength(3);
    listeners.get("online")?.();
    expect(server.told).toHaveLength(3);
  });

  it.each([
    ["the row is read back", false],
    ["a later save meets it", true],
  ])("a save whose answer was lost is told once %s", async (_when, failReads) => {
    const db = new FakeDb();
    const store = await signedIn(db);
    Object.assign(db, { loseAnswers: true, failReads });
    photo(store, "https://x.test/1.jpg");
    await wait(SAVED);
    const version = db.row.updated_at;
    db.loseAnswers = false;
    await wait(10_000);
    db.failReads = false;
    await wait(120_000);
    expect([db.row.updated_at, snapshotOf(store).sync]).toEqual([version, "saved"]);
    expect(server.told).toHaveLength(1);
  });

  it("switched on and off again while the first save's answer was lost: the kit was public for a moment", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    Object.assign(db, { loseAnswers: true, failReads: true });
    profile(store, { mediaKit: { on: true } });
    await wait(SAVED);
    expect(db.row.page.profile).toMatchObject({ mediaKit: { on: true } });
    profile(store, { mediaKit: undefined });
    keepalive(db, true);
    listeners.get("pagehide")?.();
    expect(db.row.page.profile).not.toHaveProperty("mediaKit");
    expect(server.told).toEqual([{ token: "token", late: true }]);
  });

  it("switched on and off again while the tab stays open: told for both, and no later save tells it again", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    Object.assign(db, { loseAnswers: true, failReads: true });
    profile(store, { mediaKit: { on: true } });
    await wait(SAVED);
    Object.assign(db, { loseAnswers: false, failReads: false });
    profile(store, { mediaKit: undefined });
    await wait(60_000);
    expect([snapshotOf(store).sync, "mediaKit" in (db.row.page.profile as object)]).toEqual(["saved", false]);
    expect(server.told).toHaveLength(2);
    store.updateSite((current) => ({ ...current, kind: "music" }));
    await wait(60_000);
    expect(server.told).toHaveLength(2);
  });

  it("switched on and off again in a hidden tab without a read in between: the keepalive that takes it back is told too", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    Object.assign(db, { loseAnswers: true, failReads: true });
    profile(store, { mediaKit: { on: true } });
    await wait(SAVED);
    Object.assign(db, { loseAnswers: false });
    keepalive(db);
    profile(store, { mediaKit: undefined });
    hide();
    expect(server.told).toEqual([{ token: "token", late: true }]);
    await wait(HIDDEN_WAIT);
    expect(db.row.page.profile).not.toHaveProperty("mediaKit");
    expect(server.told).toEqual([{ token: "token", late: true }, { token: "token" }]);
  });

  it("published by hand: a lost answer changes nothing about that", async () => {
    const { db, store } = await byHand();
    Object.assign(db, { loseAnswers: true, failReads: true });
    photo(store, "https://x.test/1.jpg");
    await wait(SAVED);
    Object.assign(db, { loseAnswers: false, failReads: false });
    await wait(60_000);
    expect(snapshotOf(store).sync).toBe("saved");
    listeners.get("pagehide")?.();
    expect(server.told).toEqual([]);
  });

  it("the welcome flow ends: refreshPublic() saves, tells at once and waits for the answer", async () => {
    const db = new FakeDb();
    db.row.onboarded = false;
    const store = await signedIn(db);
    // Nobody sees the page while it is made.
    photo(store, "https://x.test/1.jpg");
    await wait(SAVED + QUIET);
    expect(server.told).toEqual([]);
    let answer: (heard: { ok: boolean }) => void = () => undefined;
    server.answer = () => new Promise((resolve) => (answer = resolve));
    store.updateSite((current) => ({ ...current, onboarded: true }));
    // The editor still holds the last change (its autosave delay).
    const unregister = registerPendingEdits(() => void addLink(store, "last"));
    const offered = vi.fn();
    void store.refreshPublic().then(offered);
    unregister();
    await wait(0);
    expect(db.row).toMatchObject({ onboarded: true });
    expect(db.blocks()).toContain("last");
    expect(server.told).toEqual([{ token: "token" }]);
    expect(offered).not.toHaveBeenCalled();
    answer({ ok: true });
    await wait(0);
    expect(offered).toHaveBeenCalledTimes(1);
  });

  it("refreshPublic() keeps nobody waiting: not without a line, not for a server that never answers", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    const offered = vi.fn();
    server.answer = () => new Promise(() => undefined);
    switchOff(store, "a");
    void store.refreshPublic().then(offered);
    await wait(NEWS_LIMIT - 1);
    expect(offered).not.toHaveBeenCalled();
    await wait(1);
    expect(offered).toHaveBeenCalledTimes(1);

    const offline = new FakeDb();
    const second = await signedIn(offline);
    offline.failWrites = true;
    switchOff(second, "a");
    void second.refreshPublic().then(offered);
    await wait(0);
    expect(offered).toHaveBeenCalledTimes(2);
    expect(server.told).toHaveLength(1);
  });

  it("flush() (the iPhone app, a publish) takes the word along and does not wait for it", async () => {
    const store = await signedIn(new FakeDb());
    server.answer = () => new Promise(() => undefined);
    photo(store, "https://x.test/1.jpg");
    await store.flush();
    expect(server.told).toHaveLength(1);
  });

  it("signing out: saved, told, then the session ends, in this order and within a few seconds", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    photo(store, "https://x.test/1.jpg");
    server.answer = () => (expect(db.signOuts).toBe(0), Promise.resolve({ ok: true }));
    store.logOut();
    await wait(0);
    expect(server.told).toEqual([{ token: "token" }]);
    expect(db.signOuts).toBe(1);

    const stuck = new FakeDb();
    const second = await signedIn(stuck);
    server.answer = () => new Promise(() => undefined);
    photo(second, "https://x.test/2.jpg");
    second.logOut();
    await wait(NEWS_LIMIT - 1);
    expect(stuck.signOuts).toBe(0);
    await wait(1);
    expect(stuck.signOuts).toBe(1);
  });

  it("a session that ended elsewhere takes its word with it: the next account in this tab says nothing for it", async () => {
    const db = new FakeDb();
    const store = await signedIn(db);
    photo(store, "https://x.test/1.jpg");
    await wait(SAVED);
    db.authListener?.("SIGNED_OUT", null);
    await wait(0);
    db.authListener?.("SIGNED_IN", { user: { id: ID, email: "mira@example.com" }, access_token: "next" });
    await wait(60_000);
    expect(server.told).toEqual([]);
  });

  it.each([
    ["held back", async (db: FakeDb, store: Store) => {
      photo(store, "https://x.test/1.jpg");
      await wait(SAVED);
      db.published = null;
    }],
    ["whose answer was lost", async (db: FakeDb, store: Store) => {
      Object.assign(db, { loseAnswers: true, failReads: true });
      profile(store, { visibility: { paused: true } });
      await wait(SAVED);
      Object.assign(db, { loseAnswers: false, failReads: false });
    }],
  ])("a session ends with a save %s: the next one in this tab does not tell it", async (what, leave) => {
    const { db, store } = await byHand();
    await leave(db, store);
    db.authListener?.("SIGNED_OUT", null);
    await wait(0);
    db.authListener?.("SIGNED_IN", { user: { id: ID, email: "mira@example.com" }, access_token: "next" });
    await wait(0);
    // A lost answer would be told with the next save, a held back one with the next look at the published copy.
    if (what !== "held back") store.updateSite((current) => ({ ...current, kind: "music" }));
    await wait(RELEASE_REFRESH);
    listeners.get("focus")?.();
    await wait(60_000);
    expect(server.told).toEqual([]);
  });
});
