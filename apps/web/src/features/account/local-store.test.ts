import { NO_IMAGE } from "@linkyo/blocks";
import { afterEach, describe, expect, it, vi } from "vitest";

import { demoTeamCustomer, demoTeamQueue } from "@/features/referrals/demo-team";
import type * as Flags from "@/lib/flags";

import { LocalAccountStore, sixDigits, STORAGE_KEY, type StorageLike } from "./local-store";
import { registerPendingEdits } from "./pending-edits";
import type { CodeRequest } from "./types";

/** Bookings in this build (ADR 0110), and how often their part of the export was loaded. */
const bookings = vi.hoisted(() => ({ on: false, loaded: 0 }));
vi.mock("@/lib/flags", async (importOriginal) => ({
  ...(await importOriginal<typeof Flags>()),
  get bookingsEnabled() {
    return bookings.on;
  },
}));
vi.mock("@/features/app/bookings/account-export", () => {
  bookings.loaded += 1;
  return { accountBookings: (lang: string) => Promise.resolve({ lang, bookings: [] }) };
});

function memory(): StorageLike & { data: Map<string, string>; full: boolean } {
  const data = new Map<string, string>();
  return {
    data,
    full: false,
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) {
      if (this.full) throw new DOMException("full", "QuotaExceededError");
      data.set(key, value);
    },
    removeItem: (key) => void data.delete(key),
  };
}

const fresh = () => {
  const storage = memory();
  return new LocalAccountStore(() => storage);
};

const signUp: CodeRequest = { email: "Mila@Example.com", locale: "de", signUp: { username: "mila" } };
const logIn: CodeRequest = { email: " MILA@example.com ", locale: "de" };

/** Asks for a code and enters it, as the screens do. */
async function withCode(store: LocalAccountStore, request: CodeRequest) {
  const sent = await store.requestCode(request);
  if (!sent.ok || !sent.demoCode) return sent;
  return store.verifyCode({ ...request, code: sent.demoCode });
}

describe("LocalAccountStore", () => {
  it("signs up with a code, starts a session and creates a starter page", async () => {
    const storage = memory();
    const store = new LocalAccountStore(() => storage);
    expect(store.getSnapshot().status).toBe("signedOut");
    const sent = await store.requestCode(signUp);
    expect(sent).toMatchObject({ ok: true, pending: "code" });
    expect(sent.ok && sent.demoCode).toMatch(/^\d{6}$/);
    expect(store.getSnapshot().status).toBe("signedOut");
    expect(await store.verifyCode({ ...signUp, code: sent.ok ? (sent.demoCode ?? "") : "" })).toEqual({ ok: true });
    const snapshot = store.getSnapshot();
    expect(snapshot.status).toBe("signedIn");
    if (snapshot.status !== "signedIn") return;
    expect(snapshot.account.email).toBe("mila@example.com");
    // The first name is made from the address ("mila" → "Mila"); the welcome flow asks for the real one.
    expect(snapshot.site.page.profile).toMatchObject({ username: "mila", displayName: "Mila", locale: "de" });
    expect(snapshot.site.page.profile.avatar.src).toBe(NO_IMAGE);
    expect(snapshot.site.onboarded).toBe(false);
    // Codes live only in memory, never in storage.
    expect(storage.data.get(STORAGE_KEY)).not.toMatch(/"code"/);
  });

  it("refuses wrong codes, then expires the code after five tries", async () => {
    const store = fresh();
    const sent = await store.requestCode(signUp);
    const right = sent.ok ? (sent.demoCode ?? "") : "";
    const wrong = right === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i += 1) expect(await store.verifyCode({ ...signUp, code: wrong })).toEqual({ ok: false, error: "invalidCode" });
    expect(await store.verifyCode({ ...signUp, code: wrong })).toEqual({ ok: false, error: "codeExpired" });
    expect(await store.verifyCode({ ...signUp, code: right })).toEqual({ ok: false, error: "codeExpired" });
    expect(store.getSnapshot().status).toBe("signedOut");
    // A new code works.
    expect(await withCode(store, signUp)).toEqual({ ok: true });
  });

  it("only the newest code counts", async () => {
    const store = fresh();
    const first = await store.requestCode(signUp);
    const second = await store.requestCode(signUp);
    const old = first.ok ? (first.demoCode ?? "") : "";
    const now = second.ok ? (second.demoCode ?? "") : "";
    if (old !== now) expect(await store.verifyCode({ ...signUp, code: old })).toEqual({ ok: false, error: "invalidCode" });
    expect(await store.verifyCode({ ...signUp, code: now })).toEqual({ ok: true });
  });

  it("keeps the snapshot reference stable until something changes", async () => {
    const store = fresh();
    expect(store.getSnapshot()).toBe(store.getSnapshot());
    const shared = memory();
    const a = new LocalAccountStore(() => shared);
    await withCode(a, signUp);
    const first = a.getSnapshot();
    expect(a.getSnapshot()).toBe(first);
    a.updateSite((site) => ({ ...site, onboarded: true }));
    expect(a.getSnapshot()).not.toBe(first);
  });

  it("checks the page address and email before sending a code", async () => {
    const store = fresh();
    await withCode(store, signUp);
    store.logOut();
    const other = (email: string, username: string) => store.requestCode({ email, locale: "de", signUp: { username } });
    expect(await other("other@example.com", "mila")).toEqual({ ok: false, error: "usernameTaken" });
    expect(await other("x@example.com", "login")).toEqual({ ok: false, error: "reservedUsername" });
    expect(await other("x@example.com", "Mila Aurel!")).toEqual({ ok: false, error: "invalidUsername" });
    expect(await other("not-an-email", "mila3")).toEqual({ ok: false, error: "invalidEmail" });
  });

  it("logOut() keeps the editor's change from the last moment (its autosave delay)", async () => {
    const store = fresh();
    await withCode(store, signUp);
    const unregister = registerPendingEdits(() => store.updateSite((site) => ({ ...site, page: { ...site.page, profile: { ...site.page.profile, bio: "Just typed" } } })));
    store.logOut();
    unregister();
    expect(store.getSnapshot().status).toBe("signedOut");
    await withCode(store, logIn);
    const snapshot = store.getSnapshot();
    expect(snapshot.status === "signedIn" && snapshot.site.page.profile.bio).toBe("Just typed");
  });

  it("signs in with a code, with the same answer for unknown emails", async () => {
    const store = fresh();
    await withCode(store, signUp);
    store.logOut();
    expect(store.getSnapshot().status).toBe("signedOut");
    // No account: the same "code is on its way", but there is no code.
    expect(await store.requestCode({ email: "nobody@example.com", locale: "de" })).toEqual({ ok: true, pending: "code" });
    expect(await store.verifyCode({ email: "nobody@example.com", locale: "de", code: "123456" })).toEqual({ ok: false, error: "codeExpired" });
    expect(await withCode(store, logIn)).toEqual({ ok: true });
    expect(store.getSnapshot().status).toBe("signedIn");
  });

  it("signs an existing account in when someone signs up again with its email", async () => {
    const store = fresh();
    await withCode(store, signUp);
    store.logOut();
    expect(await withCode(store, { ...signUp, signUp: { username: "mila-new" } })).toEqual({ ok: true });
    const snapshot = store.getSnapshot();
    expect(snapshot.status === "signedIn" && snapshot.account.username).toBe("mila");
  });

  it("renames the address everywhere and exports, then deletes everything", async () => {
    const store = fresh();
    await withCode(store, signUp);
    expect(await store.changeUsername("mila-aurel")).toEqual({ ok: true });
    const snapshot = store.getSnapshot();
    expect(snapshot.status === "signedIn" && snapshot.site.page.profile.username).toBe("mila-aurel");
    const exported = JSON.parse(await store.exportData()) as { account: { username: string } };
    expect(exported.account.username).toBe("mila-aurel");
    await store.deleteAccount();
    expect(store.getSnapshot().status).toBe("signedOut");
    expect(await store.requestCode(logIn)).toEqual({ ok: true, pending: "code" });
  });

  it("reports a full storage instead of losing data silently", async () => {
    const storage = memory();
    const store = new LocalAccountStore(() => storage);
    await withCode(store, signUp);
    storage.full = true;
    expect(store.updateSite((site) => ({ ...site, onboarded: true }))).toEqual({ ok: false, error: "storageFull" });
  });

  it("logs sign-ins and wrong codes with their context, exports and deletes them with the account", async () => {
    const storage = memory();
    const context = () => Promise.resolve({ ip: "192.0.2.4", country: "DE", city: "Berlin", device: { type: "desktop" as const, os: "macOS", browser: "Safari" }, deviceId: "dev_test" });
    const store = new LocalAccountStore(() => storage, context);
    await withCode(store, signUp);
    await new Promise((resolve) => setTimeout(resolve, 0));
    store.logOut();
    const sent = await store.requestCode(logIn);
    const right = sent.ok ? (sent.demoCode ?? "") : "";
    expect((await store.verifyCode({ ...logIn, code: right === "000000" ? "111111" : "000000" })).ok).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await store.verifyCode({ ...logIn, code: right });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const log = await store.signIns();
    expect(log.map((entry) => entry.result)).toEqual(["success", "failed", "success"]);
    expect(log[0]).toMatchObject({ ip: "192.0.2.4", city: "Berlin", deviceId: "dev_test" });
    expect((JSON.parse(await store.exportData()) as { signIns: unknown[] }).signIns).toHaveLength(3);
    await store.deleteAccount();
    expect((JSON.parse(storage.data.get(STORAGE_KEY) ?? "{}") as { logins: unknown }).logins).toEqual({});
  });
});

describe("LocalAccountStore: flush and reload, as real accounts have them", () => {
  it("flush answers the stored version: the demo saves every change at once", async () => {
    const store = fresh();
    expect(await store.flush()).toEqual({ updatedAt: null });
    await withCode(store, signUp);
    store.updateSite((site) => ({ ...site, page: { ...site.page, profile: { ...site.page.profile, bio: "Neu" } } }));
    const snapshot = store.getSnapshot();
    expect(await store.flush()).toEqual({ updatedAt: snapshot.status === "signedIn" ? snapshot.site.updatedAt : "" });
  });

  it("a change is told to nobody: the demo has no public page and sends no request", async () => {
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    vi.useFakeTimers();
    try {
      const store = fresh();
      await withCode(store, signUp);
      store.updateSite((site) => ({ ...site, onboarded: true, page: { ...site.page, profile: { ...site.page.profile, avatar: { src: "data:image/png;base64,AA", alt: "" }, mediaKit: { on: true } } } }));
      await store.refreshPublic();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(send).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("reload reads this browser's storage again and counts a new revision, so the editor starts over", async () => {
    const storage = memory();
    const store = new LocalAccountStore(() => storage);
    await withCode(store, signUp);
    const before = store.getSnapshot();
    expect(before.status === "signedIn" && before.revision).toBeFalsy();
    let told = 0;
    store.subscribe(() => (told += 1));
    await store.reload();
    const after = store.getSnapshot();
    expect(told).toBe(1);
    expect(after).not.toBe(before);
    expect(after.status === "signedIn" && after.revision).toBe(1);
    expect(after.status === "signedIn" && before.status === "signedIn" && after.site).toEqual(before.status === "signedIn" && before.site);
  });
});

describe("LocalAccountStore: manual publishing (ADR 0098), kept with the site in this browser", () => {
  /** A demo account past the welcome flow, with a paused page (a live setting) and one link. */
  async function onboarded() {
    const storage = memory();
    const store = new LocalAccountStore(() => storage);
    await withCode(store, signUp);
    store.updateSite((site) => ({
      ...site,
      onboarded: true,
      page: {
        ...site.page,
        profile: { ...site.page.profile, visibility: { paused: true } },
        blocks: [{ id: "first", type: "link", title: "Erster Link", url: "https://example.com/1", visible: true, highlight: false }],
      },
    }));
    return { storage, store };
  }
  const siteOf = (store: LocalAccountStore) => {
    const snapshot = store.getSnapshot();
    if (snapshot.status !== "signedIn") throw new Error("not signed in");
    return snapshot.site;
  };
  const addLink = (store: LocalAccountStore, id: string) =>
    store.updateSite((site) => ({ ...site, page: { ...site.page, blocks: [...site.page.blocks, { id, type: "link", title: id, url: `https://example.com/${id}`, visible: true, highlight: false }] } }));
  const releaseIds = (store: LocalAccountStore) => siteOf(store).release?.page.blocks.map((block) => block.id);

  it("is not ready before the welcome flow is finished", async () => {
    const store = fresh();
    // Signed out: nothing to switch.
    expect(await store.setManualPublishing(true)).toEqual({ ok: false, error: "serverError" });
    await withCode(store, signUp);
    expect(await store.setManualPublishing(true)).toEqual({ ok: false, error: "notReady" });
    expect(siteOf(store).release).toBeUndefined();
  });

  it("on: visitors keep the page as it is, without its live settings; on again keeps that copy; the page's version stays", async () => {
    const { storage, store } = await onboarded();
    const version = siteOf(store).updatedAt;
    const on = await store.setManualPublishing(true);
    expect(on.ok).toBe(true);
    const release = siteOf(store).release;
    expect(release?.page.blocks.map((block) => block.id)).toEqual(["first"]);
    expect(release?.page.profile.visibility).toBeUndefined();
    expect(release?.theme).toEqual(siteOf(store).theme);
    expect(on).toEqual({ ok: true, publishedAt: release?.publishedAt });
    expect(siteOf(store).updatedAt).toBe(version);
    // Stored with the site, under the demo's one key.
    const stored = JSON.parse(storage.data.get(STORAGE_KEY) ?? "{}") as { sites: Record<string, { release?: unknown }> };
    expect(Object.values(stored.sites).map((site) => site.release)).toEqual([release]);
    addLink(store, "second");
    expect(await store.setManualPublishing(true)).toEqual({ ok: true, publishedAt: release?.publishedAt });
    expect(releaseIds(store)).toEqual(["first"]);
  });

  it("publish: notManual while off; on, the copy becomes the page as it is now", async () => {
    const { store } = await onboarded();
    expect(await store.publish()).toEqual({ ok: false, error: "notManual" });
    await store.setManualPublishing(true);
    addLink(store, "second");
    expect(releaseIds(store)).toEqual(["first"]);
    const published = await store.publish();
    expect(published.ok).toBe(true);
    expect(releaseIds(store)).toEqual(["first", "second"]);
    expect(published).toEqual({ ok: true, publishedAt: siteOf(store).release?.publishedAt });
    expect(siteOf(store).release?.page.profile.visibility).toBeUndefined();
  });

  it("off: the copy goes and the saved page is public again; off while off is fine", async () => {
    const { store } = await onboarded();
    expect(await store.setManualPublishing(false)).toEqual({ ok: true, publishedAt: null });
    await store.setManualPublishing(true);
    expect(await store.setManualPublishing(false)).toEqual({ ok: true, publishedAt: null });
    expect(siteOf(store).release).toBeUndefined();
    expect("release" in siteOf(store)).toBe(false);
  });

  it("updateSite keeps the copy whatever the callback does, and a callback that changes nothing writes nothing", async () => {
    const { storage, store } = await onboarded();
    await store.setManualPublishing(true);
    const release = siteOf(store).release;
    const before = storage.data.get(STORAGE_KEY);
    const snapshot = store.getSnapshot();
    expect(store.updateSite((site) => site)).toEqual({ ok: true });
    expect(storage.data.get(STORAGE_KEY)).toBe(before);
    expect(store.getSnapshot()).toBe(snapshot);
    store.updateSite(({ release: _dropped, ...site }) => ({ ...site, page: { ...site.page, blocks: [] } }));
    expect(siteOf(store).release).toEqual(release);
    store.updateSite((site) => ({ ...site, release: { page: site.page, theme: site.theme, publishedAt: "2030-01-01T00:00:00.000Z" } }));
    expect(siteOf(store).release).toEqual(release);
    expect(siteOf(store).page.blocks).toEqual([]);
  });

  it("the export contains the published copy", async () => {
    const { store } = await onboarded();
    await store.setManualPublishing(true);
    const exported = JSON.parse(await store.exportData()) as { site: { release?: { page: { blocks: { id: string }[] }; publishedAt: string } } };
    expect(exported.site.release?.page.blocks.map((block) => block.id)).toEqual(["first"]);
    expect(exported.site.release?.publishedAt).toBe(siteOf(store).release?.publishedAt);
  });

  it("the export contains the bookings while they are on, and loads nothing of them while they are off", async () => {
    const { store } = await onboarded();
    expect(JSON.parse(await store.exportData())).not.toHaveProperty("bookings");
    expect(bookings.loaded).toBe(0);
    bookings.on = true;
    try {
      expect(JSON.parse(await store.exportData())).toMatchObject({ account: { username: siteOf(store).page.profile.username }, bookings: { lang: "de", bookings: [] } });
    } finally {
      bookings.on = false;
    }
  });

  it("a full storage answers serverError (the toast can offer to try again) and keeps what was there", async () => {
    const { storage, store } = await onboarded();
    storage.full = true;
    expect(await store.setManualPublishing(true)).toEqual({ ok: false, error: "serverError" });
    expect(siteOf(store).release).toBeUndefined();
    storage.full = false;
    await store.setManualPublishing(true);
    store.updateSite((site) => ({ ...site, page: { ...site.page, blocks: [] } }));
    storage.full = true;
    expect(await store.publish()).toEqual({ ok: false, error: "serverError" });
    expect(await store.setManualPublishing(false)).toEqual({ ok: false, error: "serverError" });
    expect(releaseIds(store)).toEqual(["first"]);
  });

  it("refreshRelease has nothing to read: the copy is already in every snapshot", async () => {
    const { store } = await onboarded();
    const snapshot = store.getSnapshot();
    await store.refreshRelease({ force: true });
    expect(store.getSnapshot()).toBe(snapshot);
  });
});

describe("LocalAccountStore: the invite program (demo)", () => {
  interface Stored {
    referralCodes?: Record<string, string>;
    referrals?: { inviterId: string; inviteeId: string | null; state: string; reason?: string }[];
    rewards?: Record<string, Record<string, { at: string; revokedAt?: string }>>;
  }
  const stored = (storage: ReturnType<typeof memory>) => JSON.parse(storage.data.get(STORAGE_KEY) ?? "{}") as Stored;

  /** Signs a new account up (optionally through an invite link) and answers its id; it stays signed in. */
  async function join(store: LocalAccountStore, email: string, username: string, ref?: string) {
    store.logOut();
    expect(await withCode(store, { email, locale: "en", signUp: { username, ...(ref ? { ref } : {}) } })).toEqual({ ok: true });
    const snapshot = store.getSnapshot();
    return snapshot.status === "signedIn" ? snapshot.account.id : "";
  }
  async function signInAs(store: LocalAccountStore, email: string) {
    store.logOut();
    expect(await withCode(store, { email, locale: "en" })).toEqual({ ok: true });
  }
  const setUp = () => {
    const storage = memory();
    return { storage, store: new LocalAccountStore(() => storage) };
  };

  it("gives every new account a code and records an invite made with it", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    const code = stored(storage).referralCodes?.[ana] ?? "";
    expect(code).toMatch(/^[2-9a-hjkmnp-z]{8}$/);
    const ben = await join(store, "ben@example.com", "ben-ott", code);
    expect(stored(storage).referrals).toEqual([expect.objectContaining({ inviterId: ana, inviteeId: ben, state: "qualified" })]);
    // The invited person sees who invited them; the inviter sees one counted.
    expect((await store.referrals())?.invitedBy).toEqual({ name: "Ana Lund" });
    await signInAs(store, "ana@example.com");
    const overview = await store.referrals();
    expect(overview).toMatchObject({ code, counted: 1, rewards: {}, verification: null, invitedBy: null });
    expect(overview?.invited).toEqual([expect.objectContaining({ status: "counted", deleted: false, name: null })]);
  });

  it("ignores codes nobody has, and makes a code for accounts from before the program", async () => {
    const { storage, store } = setUp();
    await join(store, "ana@example.com", "ana-lund", "zzzzzzzz");
    expect(stored(storage).referrals ?? []).toEqual([]);
    const db = JSON.parse(storage.data.get(STORAGE_KEY) ?? "{}") as Stored;
    delete db.referralCodes;
    storage.data.set(STORAGE_KEY, JSON.stringify(db));
    const overview = await store.referrals();
    expect(overview?.code).toMatch(/^[2-9a-hjkmnp-z]{8}$/);
    expect((await store.referrals())?.code).toBe(overview?.code);
  });

  it("does not count the inviter's own mailbox (a +alias)", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "a@example.com", "ana-lund");
    await join(store, "a+1@example.com", "ana-two", stored(storage).referralCodes?.[ana]);
    expect(stored(storage).referrals).toEqual([expect.objectContaining({ state: "rejected", reason: "self" })]);
    await signInAs(store, "a@example.com");
    expect(await store.referrals()).toMatchObject({ counted: 0, invited: [expect.objectContaining({ status: "notCounted" })] });
  });

  it("writes the verification review at 3 counted invites and Pro for life at 10, once", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    const code = stored(storage).referralCodes?.[ana];
    for (let n = 1; n <= 2; n += 1) await join(store, `f${String(n)}@example.com`, `friend-${String(n)}`, code);
    expect(stored(storage).rewards?.[ana]).toBeUndefined();
    await join(store, "f3@example.com", "friend-3", code);
    expect(Object.keys(stored(storage).rewards?.[ana] ?? {})).toEqual(["verification_review"]);
    for (let n = 4; n <= 9; n += 1) await join(store, `f${String(n)}@example.com`, `friend-${String(n)}`, code);
    expect(Object.keys(stored(storage).rewards?.[ana] ?? {})).toEqual(["verification_review"]);
    await join(store, "f10@example.com", "friend-10", code);
    const first = stored(storage).rewards?.[ana];
    expect(Object.keys(first ?? {}).sort()).toEqual(["pro_for_life", "verification_review"]);
    await join(store, "f11@example.com", "friend-11", code);
    expect(stored(storage).rewards?.[ana]).toEqual(first);
    await signInAs(store, "ana@example.com");
    expect(await store.referrals()).toMatchObject({ counted: 11, rewards: { verification_review: { revoked: false }, pro_for_life: { revoked: false } } });
  });

  it("keeps counting a friend who deletes their account; deleting the inviter removes their invites", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    await join(store, "ben@example.com", "ben-ott", stored(storage).referralCodes?.[ana]);
    expect(await store.deleteAccount()).toEqual({ ok: true });
    await signInAs(store, "ana@example.com");
    expect(await store.referrals()).toMatchObject({ counted: 1, invited: [{ deleted: true, name: null, status: "counted" }] });
    expect(await store.deleteAccount()).toEqual({ ok: true });
    expect(stored(storage).referrals).toEqual([]);
    expect(stored(storage).referralCodes).toEqual({});
  });

  it("exports the program without the names of the people invited", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    await join(store, "ben@example.com", "ben-ott", stored(storage).referralCodes?.[ana]);
    store.updateSite((site) => ({ ...site, onboarded: true, page: { ...site.page, profile: { ...site.page.profile, displayName: "Bea Friend" } } }));
    await signInAs(store, "ana@example.com");
    // The inviter's screen shows the friend's page name once the page is set up …
    expect((await store.referrals())?.invited[0]?.name).toBe("Bea Friend");
    // … the export never does.
    const exported = await store.exportData();
    expect(exported).not.toContain("Bea Friend");
    expect(exported).not.toContain("ben@example.com");
    const { referrals } = JSON.parse(exported) as { referrals: { counted: number; invited: object[] } };
    expect(referrals.counted).toBe(1);
    expect(referrals.invited).toEqual([{ status: "counted", at: expect.any(String) as string }]);
  });

  it("answers a verification request as the database does: notUnlocked, ok, alreadyOpen, then tooSoon after a decline", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    const links = ["https://instagram.com/ana"];
    expect(await store.requestVerification({ links })).toEqual({ ok: false, error: "notUnlocked" });
    for (let n = 1; n <= 3; n += 1) await join(store, `f${String(n)}@example.com`, `friend-${String(n)}`, stored(storage).referralCodes?.[ana]);
    await signInAs(store, "ana@example.com");
    expect(await store.requestVerification({ links: ["http://instagram.com/ana"] })).toEqual({ ok: false, error: "invalidLinks" });
    expect(await store.requestVerification({ links: ["https://a.example/1", "https://a.example/2", "https://a.example/3", "https://a.example/4"] })).toEqual({ ok: false, error: "invalidLinks" });
    expect(await store.requestVerification({ links, note: "My only account" })).toEqual({ ok: true });
    expect(await store.requestVerification({ links })).toEqual({ ok: false, error: "alreadyOpen" });
    const request = demoTeamQueue(storage.getItem(STORAGE_KEY)).verifications[0];
    expect(request).toMatchObject({ customerId: ana, username: "ana-lund", links, note: "My only account", state: "requested", invites: 3 });
    // Someone else on the team decides (here a friend's account stands in for a team member).
    await signInAs(store, "f1@example.com");
    expect(store.teamReview(request?.id ?? "", "decline")).toBe(false);
    expect(store.teamReview(request?.id ?? "", "decline", "identityUnclear")).toBe(true);
    await signInAs(store, "ana@example.com");
    expect(await store.requestVerification({ links })).toEqual({ ok: false, error: "tooSoon" });
    const verification = (await store.referrals())?.verification;
    expect(verification).toMatchObject({ state: "declined", declineReason: "identityUnclear" });
    expect(Date.parse(verification?.retryAt ?? "") - Date.parse(verification?.decidedAt ?? "")).toBe(7 * 86_400_000);
  });

  it("approving a request in the demo team console gives the page the blue check", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    for (let n = 1; n <= 3; n += 1) await join(store, `f${String(n)}@example.com`, `friend-${String(n)}`, stored(storage).referralCodes?.[ana]);
    await signInAs(store, "ana@example.com");
    expect(await store.requestVerification({ links: ["https://instagram.com/ana"] })).toEqual({ ok: true });
    const request = demoTeamQueue(storage.getItem(STORAGE_KEY)).verifications[0];
    await signInAs(store, "f1@example.com");
    expect(store.teamReview(request?.id ?? "", "approve")).toBe(true);
    await signInAs(store, "ana@example.com");
    const snapshot = store.getSnapshot();
    expect(snapshot.status === "signedIn" && snapshot.site.page.profile.verified).toBe(true);
    expect(store.teamReview(request?.id ?? "", "approve")).toBe(false);
    expect(await store.requestVerification({ links: ["https://instagram.com/ana"] })).toEqual({ ok: false, error: "alreadyVerified" });
    expect(demoTeamCustomer(storage.getItem(STORAGE_KEY), ana)?.verifications).toEqual([expect.objectContaining({ state: "approved" })]);
  });

  it("never lets the signed-in account review its own request (as SQL's linkyo:notYourself)", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    for (let n = 1; n <= 3; n += 1) await join(store, `f${String(n)}@example.com`, `friend-${String(n)}`, stored(storage).referralCodes?.[ana]);
    await signInAs(store, "ana@example.com");
    expect(await store.requestVerification({ links: ["https://instagram.com/ana"] })).toEqual({ ok: true });
    const request = demoTeamQueue(storage.getItem(STORAGE_KEY)).verifications[0]?.id ?? "";
    expect(store.teamReview(request, "approve")).toBe(false);
    expect(store.teamReview(request, "decline", "other")).toBe(false);
    expect(demoTeamQueue(storage.getItem(STORAGE_KEY)).verifications).toEqual([expect.objectContaining({ id: request, state: "requested" })]);
    const snapshot = store.getSnapshot();
    expect(snapshot.status === "signedIn" && snapshot.site.page.profile.verified).toBe(false);
    // Another account can.
    await signInAs(store, "f1@example.com");
    expect(store.teamReview(request, "approve")).toBe(true);
  });

  it("counts one mailbox once per inviter, also after its account was deleted (repeat)", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    const code = stored(storage).referralCodes?.[ana];
    await join(store, "Bea.Friend@gmail.com", "bea-one", code);
    expect(await store.deleteAccount()).toEqual({ ok: true });
    // The same Gmail mailbox (dots and a +tag don't make it another one), through the same link.
    await join(store, "beafriend+again@googlemail.com", "bea-two", code);
    expect(stored(storage).referrals).toEqual([
      expect.objectContaining({ inviteeId: null, state: "qualified" }),
      expect.objectContaining({ inviterId: ana, state: "rejected", reason: "repeat" }),
    ]);
    expect(demoTeamCustomer(storage.getItem(STORAGE_KEY), ana)?.counted).toBe(1);
    expect(demoTeamCustomer(storage.getItem(STORAGE_KEY), ana)?.invited).toEqual(
      expect.arrayContaining([expect.objectContaining({ state: "rejected", reason: "repeat" }), expect.objectContaining({ state: "qualified", inviteeId: null })]),
    );
    // While an earlier account of that mailbox still exists, another alias is a repeat as well.
    await join(store, "bea.friend+third@gmail.com", "bea-three", code);
    expect(demoTeamCustomer(storage.getItem(STORAGE_KEY), ana)?.counted).toBe(1);
    // Per inviter: someone else's link still counts that mailbox.
    const cid = await join(store, "cid@example.com", "cid-lund");
    await join(store, "b.e.a.friend@gmail.com", "bea-four", stored(storage).referralCodes?.[cid]);
    expect(demoTeamCustomer(storage.getItem(STORAGE_KEY), cid)).toMatchObject({ counted: 1, invited: [{ state: "qualified", reason: null }] });
  });

  it("lets the demo team remove and restore an invite or a reward; a removed reward is not given again", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    const code = stored(storage).referralCodes?.[ana];
    for (let n = 1; n <= 3; n += 1) await join(store, `f${String(n)}@example.com`, `friend-${String(n)}`, code);
    const invite = demoTeamCustomer(storage.getItem(STORAGE_KEY), ana)?.invited[0]?.id ?? "";
    expect(store.teamSetReferral(invite, "revoked")).toBe("qualified");
    expect(demoTeamCustomer(storage.getItem(STORAGE_KEY), ana)).toMatchObject({ counted: 2, rewards: { verification_review: { source: "referrals", revokedAt: null } } });
    expect(store.teamSetReferral(invite, "qualified")).toBe("revoked");
    expect(store.teamSetReward(ana, "verification_review", false, "abuse")).toBe(true);
    expect(store.teamSetReward(ana, "verification_review", false)).toBe(false);
    await join(store, "f4@example.com", "friend-4", code);
    expect(demoTeamCustomer(storage.getItem(STORAGE_KEY), ana)?.rewards.verification_review).toMatchObject({ reason: "abuse", revokedAt: expect.any(String) as string });
    expect(demoTeamQueue(storage.getItem(STORAGE_KEY)).rewards).toEqual([expect.objectContaining({ customerId: ana, kind: "verification_review", counted: 4 })]);
    expect(store.teamSetReward(ana, "verification_review", true)).toBe(true);
    expect(demoTeamCustomer(storage.getItem(STORAGE_KEY), ana)?.rewards.verification_review?.revokedAt).toBeNull();
    expect(demoTeamCustomer(storage.getItem(STORAGE_KEY), "nobody")).toBeNull();
  });

  it("tells the sign-up page who invited: the page name once it is set up, nothing for an unknown code", async () => {
    const { storage, store } = setUp();
    const ana = await join(store, "ana@example.com", "ana-lund");
    const code = stored(storage).referralCodes?.[ana] ?? "";
    expect(await store.referralInviter("zzzzzzzz")).toBeNull();
    expect(await store.referralInviter(code)).toEqual({ name: null });
    store.updateSite((site) => ({ ...site, onboarded: true }));
    expect(await store.referralInviter(code.toUpperCase())).toEqual({ name: "Ana Lund" });
  });
});

describe("LocalAccountStore: connected artists (tour dates, ADR 0104)", () => {
  const feed = { provider: "ticketmaster" as const, id: "sample-nachtfalter", name: "Nachtfalter", url: "https://example.com/artists/nachtfalter", connectedAt: "2026-12-03T10:00:00.000Z" };

  it("keeps them with the account under the one storage key, lists them in the export and deletes them with it", async () => {
    const storage = memory();
    const store = new LocalAccountStore(() => storage);
    expect(store.eventFeeds()).toEqual([]);
    await withCode(store, signUp);
    expect(store.eventFeeds()).toEqual([]);
    store.setEventFeeds([feed]);
    expect(store.eventFeeds()).toEqual([feed]);
    // No second key: the store's own storage handling covers them.
    expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
    expect((JSON.parse(await store.exportData()) as { eventFeeds: unknown }).eventFeeds).toEqual([feed]);
    await store.deleteAccount();
    expect((JSON.parse(storage.data.get(STORAGE_KEY) ?? "{}") as { eventFeeds: unknown }).eventFeeds).toEqual({});
    expect(store.eventFeeds()).toEqual([]);
  });

  it("keeps each account's own: another account in the same browser sees none of them", async () => {
    const storage = memory();
    const store = new LocalAccountStore(() => storage);
    await withCode(store, signUp);
    store.setEventFeeds([feed]);
    store.logOut();
    expect(store.eventFeeds()).toEqual([]);
    store.setEventFeeds([feed]);
    await withCode(store, { email: "ana@example.com", locale: "de", signUp: { username: "ana-lund" } });
    expect(store.eventFeeds()).toEqual([]);
    expect((JSON.parse(await store.exportData()) as { eventFeeds: unknown }).eventFeeds).toEqual([]);
  });

  it("leaves a storage that throws to the store's own handling: nothing thrown, nothing claimed", async () => {
    const storage = memory();
    const store = new LocalAccountStore(() => storage);
    await withCode(store, signUp);
    storage.full = true;
    expect(() => store.setEventFeeds([feed])).not.toThrow();
    expect(store.eventFeeds()).toEqual([]);
    const broken = new LocalAccountStore(() => ({
      getItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
      removeItem: () => undefined,
    }));
    expect(broken.eventFeeds()).toEqual([]);
    expect(() => broken.setEventFeeds([feed])).not.toThrow();
    expect(new LocalAccountStore(() => null).eventFeeds()).toEqual([]);
  });
});

describe("LocalAccountStore: earlier versions of the page (ADR 0120), by the trigger's rule", () => {
  interface Stored {
    versions?: Record<string, { id: number; createdAt: string; savedAt: string; snapshot: { page: { profile: { bio: string } }; theme: unknown } }[]>;
  }
  const versionsIn = (storage: ReturnType<typeof memory>) => Object.values((JSON.parse(storage.data.get(STORAGE_KEY) ?? "{}") as Stored).versions ?? {})[0] ?? [];
  const bio = (store: LocalAccountStore, text: string) => store.updateSite((site) => ({ ...site, page: { ...site.page, profile: { ...site.page.profile, bio: text } } }));
  const MINUTE = 60_000;

  async function setUp(storage = memory()) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T10:00:00Z"));
    const store = new LocalAccountStore(() => storage);
    await withCode(store, signUp);
    return { storage, store };
  }
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the page as it was before a save, then nothing for ten minutes, then the next", async () => {
    const { storage, store } = await setUp();
    bio(store, "one");
    const first = versionsIn(storage);
    expect(first.map((version) => [version.createdAt, version.snapshot.page.profile.bio])).toEqual([["2026-12-11T10:00:00.000Z", ""]]);
    vi.setSystemTime(new Date(Date.now() + 9 * MINUTE));
    bio(store, "two");
    expect(versionsIn(storage)).toHaveLength(1);
    vi.setSystemTime(new Date(Date.now() + 2 * MINUTE));
    bio(store, "three");
    const kept = versionsIn(storage);
    expect(kept.map((version) => version.snapshot.page.profile.bio)).toEqual(["two", ""]);
    // Dated by when the kept state was saved.
    expect(kept[0]?.savedAt).toBe("2026-12-11T10:09:00.000Z");
    // Ids are unique, newest first.
    expect((kept[0]?.id ?? 0) > (kept[1]?.id ?? 0)).toBe(true);
  });

  it("keeps nothing for a change outside the page and its look, nor for a save that changes nothing", async () => {
    const { storage, store } = await setUp();
    store.updateSite((site) => ({ ...site, legal: { ...site.legal, name: "Mila Berg" } }));
    store.updateSite((site) => ({ ...site, onboarded: true }));
    store.updateSite((site) => ({ ...site, page: { ...site.page } }));
    expect(versionsIn(storage)).toEqual([]);
  });

  it("keeps the newest 30", async () => {
    const { storage, store } = await setUp();
    for (let n = 0; n < 32; n += 1) {
      vi.setSystemTime(new Date(Date.now() + 11 * MINUTE));
      bio(store, `bio ${String(n)}`);
    }
    const kept = versionsIn(storage);
    expect(kept).toHaveLength(30);
    expect(kept[0]?.snapshot.page.profile.bio).toBe("bio 30");
    expect(kept.at(-1)?.snapshot.page.profile.bio).toBe("bio 1");
  });

  it("lists them in the export and deletes them with the account", async () => {
    const { storage, store } = await setUp();
    bio(store, "one");
    expect((JSON.parse(await store.exportData()) as { versions: unknown[] }).versions).toHaveLength(1);
    await store.deleteAccount();
    expect((JSON.parse(storage.data.get(STORAGE_KEY) ?? "{}") as Stored).versions).toEqual({});
  });

  it("gives up the oldest versions when the storage is full, before the save itself fails", async () => {
    let limit = Infinity;
    const storage = memory();
    const set = storage.setItem.bind(storage);
    storage.setItem = (key, value) => {
      if (value.length > limit) throw new DOMException("full", "QuotaExceededError");
      set(key, value);
    };
    const { store } = await setUp(storage);
    for (let n = 0; n < 8; n += 1) {
      vi.setSystemTime(new Date(Date.now() + 11 * MINUTE));
      bio(store, `bio ${String(n)} ${"x".repeat(200)}`);
    }
    expect(versionsIn(storage)).toHaveLength(8);
    limit = (storage.data.get(STORAGE_KEY) ?? "").length;
    vi.setSystemTime(new Date(Date.now() + 11 * MINUTE));
    expect(bio(store, `bio 8 ${"x".repeat(200)}`)).toEqual({ ok: true });
    const kept = versionsIn(storage);
    expect(kept.length).toBeLessThan(8);
    expect(kept[0]?.snapshot.page.profile.bio).toMatch(/^bio 7 /);
    // With none left to give up, the save fails as before.
    limit = 10;
    expect(bio(store, "too much")).toEqual({ ok: false, error: "storageFull" });
  });
});

describe("sixDigits", () => {
  it("is always six digits", () => {
    for (let i = 0; i < 200; i += 1) expect(sixDigits()).toMatch(/^\d{6}$/);
  });
});
