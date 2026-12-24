"use client";

import { useSyncExternalStore } from "react";

import { registerPendingEdits } from "@/features/account/pending-edits";
import { canonical } from "@/lib/canonical-json";
import { browserSupabase } from "@/lib/supabase/browser";
import { toJson } from "@/lib/supabase/json";
import { missingInDatabase } from "@/lib/supabase/missing";

import { liveStore, refreshLive, withTeam } from "../live";
import { mfaRefusal } from "../mfa/answers";
import { backToGate } from "../mfa/step-up";
import type { PreparedDraft } from "../types";
import { noteAbsent, wasAbsent } from "./absent";
import { rekey } from "./device";
import { inTime, READING } from "./patience";
import { createSaver, type Changes, type Saving, type Sent, type Stored } from "./saver";

/**
 * The team's prepared pages (H3.4, supabase/migrations/20261231110000_prepared_pages.sql): the list for the whole
 * console, the pages that were opened, whole, and the one queue that stores what is changed on them. The list holds every
 * page without its blocks; such a page is read whole before it opens (`readWhole`) and is never written back.
 *
 * It is loaded when a screen first shows prepared pages (pages.ts), and what it needs of the block rules with the first
 * answer (answers.ts).
 */
export type Prepared =
  | { status: "loading" }
  /** The database has no prepared pages yet: everything stays in this browser, as in the demo. */
  | { status: "missing" }
  | { status: "failed" }
  /** `old`: they are from before, and could not be read again. */
  | { status: "team"; pages: Record<string, PreparedDraft>; old?: true };

/** How the last change of a page stands, and whether it took the approval away (`status` went from "ready" to "draft"). */
export interface SaveState {
  state: Saving;
  draftAgain: boolean;
}

/** Before the first answer: what the database said the last time, when it had no prepared pages. */
const START: Prepared = { status: wasAbsent() ? "missing" : "loading" };
const QUIET: SaveState = { state: "saved", draftAgain: false };
/** How old the list may be when somebody comes back to it. */
const FRESH_FOR = 60_000;
const FIELDS = ["username", "name", "theme", "pages"] as const;

let pages: Record<string, PreparedDraft> = {};
let shown: Prepared = START;
const listeners = new Set<() => void>();
const saves = new Map<string, SaveState>();
/** The pages that are open, each with what hands over a change its editor still holds back. */
const opened = new Map<string, Set<() => void>>();
/** The pages on which something is being typed that is not part of them yet: an open sheet, a form. How many of each. */
const typing = new Map<string, number>();
/** What is newer in the database while somebody types here: read as soon as they are through. */
const behind = new Set<string>();
/** The drafts of this browser that were open when their link went to a page of the team, and the link they have since. */
const moved = new Map<string, string>();
/** Deleted here while open: they leave with their screen, which would otherwise say for a moment that they are not there. */
const leaving = new Set<string>();
/** Asked once: a database gets its migrations while nobody looks. */
let missing = false;
let lastRead = 0;
/** The list on the screen is from before: the newest read of it failed. */
let old = false;
/** Counts the reads of the list, so the answer of one that is not the newest is known. */
let turn = 0;
/** Counts the sign-outs: what was asked before one says nothing to whoever comes next. */
let session = 0;

const tell = () => {
  for (const listener of [...listeners]) listener();
};
function draw(): void {
  const status = list.get();
  shown = status === "team" ? { status, pages, ...(old ? { old } : {}) } : { status };
  tell();
}
function put(page: PreparedDraft): void {
  pages = { ...pages, [page.slug]: page };
  if (page.status === "ready") approved(page.slug);
  draw();
}
/** The page is not there any more. One that was deleted here waits for its screen, whoever says so. */
function remove(slug: string): void {
  saver.drop(slug);
  if (leaving.has(slug) && opened.has(slug)) return;
  saves.delete(slug);
  unheard.delete(slug);
  leaving.delete(slug);
  behind.delete(slug);
  if (!pages[slug]) return;
  const { [slug]: _gone, ...others } = pages;
  pages = others;
  draw();
}
const approved = (slug: string) => {
  const save = saves.get(slug);
  if (save?.draftAgain) saves.set(slug, { ...save, draftAgain: false });
};

// ── Saving ──────────────────────────────────────────────────────────────────────────────────

/** Changes whose answer never came, as they were sent. Each may be stored all the same. */
const unheard = new Map<string, { version: number; tries: Record<string, unknown>[] }>();

/** The answer to a change of the page in `version` was lost: a save, or the badge, which raises the version like one. */
export function lost(slug: string, version: number, change: Record<string, unknown>): void {
  const before = unheard.get(slug);
  unheard.set(slug, { version, tries: [...(before?.version === version ? before.tries : []), change] });
}

/**
 * Whether the page the database has is one of those: then nobody else was faster, and the next save goes on from it.
 * "unknown" when it could not be read: nobody is blamed for a bad line.
 */
async function landed(slug: string, version: number): Promise<"ours" | "other" | "unknown"> {
  const change = unheard.get(slug);
  if (change?.version !== version) return "other";
  const { data, error } = await inTime((signal) => browserSupabase().rpc("admin_prepared_page", { page_slug: slug }).abortSignal(signal), READING);
  if (error) return "unknown";
  const row = data as Record<string, unknown> | null;
  if (row?.version !== version + 1) return "other";
  return change.tries.some((tried) => Object.entries(toJson(tried)).every(([key, value]) => canonical(row[key]) === canonical(value))) ? "ours" : "other";
}

function readStored(data: unknown): Stored | null {
  const { version, status, updatedAt } = (data ?? {}) as Partial<Stored>;
  return typeof version === "number" && (status === "draft" || status === "ready") && typeof updatedAt === "string" ? { version, status, updatedAt } : null;
}

async function send(slug: string, version: number, changes: Changes): Promise<Sent> {
  const mine = session;
  try {
    const { data, error } = await inTime((signal) => browserSupabase().rpc("admin_prepared_save", { page_slug: slug, expected: version, changes: toJson(changes) }).abortSignal(signal));
    // Somebody signed out: nobody listens to this any more, and it says nothing about the pages of whoever comes next.
    if (mine !== session) return { ok: false, why: "failed" };
    const stored = error ? null : readStored(data);
    if (stored) {
      unheard.delete(slug);
      return { ok: true, stored };
    }
    const word = wordOf(error);
    if (word === "conflict") {
      const whose = await landed(slug, version).catch(() => "unknown" as const);
      if (whose !== "ours") return { ok: false, why: whose === "other" ? "conflict" : "failed" };
      unheard.delete(slug);
      const again = await send(slug, version + 1, changes);
      return again.ok ? again : { version: version + 1, ...again };
    }
    if (word === "invalid") return { ok: false, why: "tooLarge" };
    if (word === "notFound") {
      remove(slug);
      return { ok: false, why: "gone" };
    }
    // Another role since this console was opened: read anew, it shows the page to look at.
    if (word === "forbidden") {
      void refreshLive();
      return { ok: false, why: "forbidden" };
    }
    if (mfaRefusal(error) === "mfaRequired") void backToGate();
    if (word !== null) return { ok: false, why: "failed" };
  } catch {
    // No answer: below.
  }
  if (mine === session) lost(slug, version, changes);
  return { ok: false, why: "failed" };
}

export const saver = createSaver({
  send,
  onState: (slug, state) => {
    saves.set(slug, { state, draftAgain: saves.get(slug)?.draftAgain ?? false });
    guard();
    tell();
  },
  onStored: (slug, stored) => {
    const page = pages[slug];
    if (!page?.server) return;
    // Somebody who may not publish changed an approved page: the database took the approval away.
    if (page.status === "ready" && stored.status === "draft") saves.set(slug, { ...(saves.get(slug) ?? QUIET), draftAgain: true });
    put({ ...page, status: stored.status, updatedAt: stored.updatedAt, server: { ...page.server, version: stored.version, changed: true } });
  },
});

/** The word of a refusal of the database (`linkyo:conflict`); null for any other error, or none. */
export const wordOf = (error: { message?: string | undefined } | null | undefined): string | null => /linkyo:(\w+)/.exec(error?.message ?? "")?.[1] ?? null;

// ── The pages, for those who change them ────────────────────────────────────────────────────

/** Whose turn it is in this tab: another number after every sign-out. */
export const visit = (): number => session;

/** A page of the team as it is now; undefined for a draft of this browser. */
export const pageOf = (slug: string): PreparedDraft | undefined => pages[slug];

/** The version the open editor was filled from; undefined for a draft of this browser. */
export const readOf = (slug: string): number | undefined => pages[slug]?.server?.read;

/** Changes a page here at once and stores what differs. A page of the list is not whole, and stays as it is. */
export function editPage(slug: string, update: (page: PreparedDraft) => PreparedDraft): void {
  const page = pages[slug];
  if (!page?.server?.whole) return;
  const next = update(page);
  const changes: Changes = {};
  for (const field of FIELDS) if (next[field] !== page[field]) Object.assign(changes, { [field]: next[field] });
  if (Object.keys(changes).length === 0) return;
  put({ ...page, ...changes, updatedAt: new Date().toISOString(), server: { ...page.server, changed: true } });
  saver.change(slug, page.server.version, changes);
}

/** What an action has changed in the database, before the list says so. */
export function patchPage(slug: string, update: (page: PreparedDraft) => PreparedDraft): void {
  const page = pages[slug];
  if (page) put(update(page));
}

/** The page is deleted. While it is open it leaves with its screen. */
export function deletePage(slug: string): void {
  if (opened.has(slug)) leaving.add(slug);
  remove(slug);
}

/**
 * The whole page an action answered with, or was found to have changed. `read` stays as it was for a page that is open, so
 * its editor goes on, and what is not stored yet stays on the screen: only what the database alone says changes. What a
 * colleague stored since does not slip in under it: that is read as a newer version of the list is (`renew`).
 */
export function takePage(page: PreparedDraft): PreparedDraft {
  const had = pages[page.slug];
  if (had?.server?.whole && page.server) {
    if (page.server.version < had.server.version) return had;
    if (page.server.version > had.server.version && opened.has(page.slug)) {
      put(merged(had, page, had.server.version));
      void renew(page.slug);
    } else put(saver.waiting(page.slug) ? merged(had, page, had.server.version) : { ...page, server: { ...page.server, read: had.server.read } });
  } else put(page);
  return pages[page.slug] ?? page;
}

/** The same for a row as it came. Null when it does not read. */
export async function takeRow(raw: unknown): Promise<PreparedDraft | null> {
  const mine = session;
  const { readPrepared } = await import("./answers");
  const page = readPrepared(raw);
  return page?.server?.whole && mine === session ? takePage(page) : null;
}

/** A page keeps its document, and takes from a row what only the database decides. */
const merged = (had: PreparedDraft, row: PreparedDraft, version: number): PreparedDraft => ({
  ...had,
  status: row.status,
  createdBy: row.createdBy,
  updatedAt: row.updatedAt,
  ...(had.server && row.server ? { server: { ...row.server, version, whole: had.server.whole, read: had.server.read, changed: row.server.changed || saver.waiting(had.slug) } } : {}),
});

// ── Reading ─────────────────────────────────────────────────────────────────────────────────

/** An open editor holds the last change back for a moment: it is handed over before its page is read anew. */
const handOver = (slug: string) => {
  for (const flush of [...(opened.get(slug) ?? [])]) flush();
};

/** The list as it was just read. What is newer here, or not stored yet, stays. */
function take(all: readonly PreparedDraft[]): void {
  // A draft of this browser somebody types on keeps its link until they are through: its editor would go with the link.
  const rows = all.filter(({ slug }) => pages[slug] !== undefined || !typing.has(slug));
  for (const { slug } of all) if (!rows.some((row) => row.slug === slug)) behind.add(slug);
  for (const row of rows) {
    const had = pages[row.slug];
    if (!had || (had.server?.whole && (row.server?.version ?? 0) > had.server.version)) handOver(row.slug);
  }
  // Two pages never share a link: a draft of this browser that has one of these gets its own before anybody sees the list.
  for (const [from, to] of rekey(rows.map(({ slug }) => slug))) if (opened.has(from)) moved.set(from, to);
  const before = pages;
  const again: string[] = [];
  pages = Object.fromEntries(
    rows.map((row) => {
      const had = before[row.slug];
      if (!had?.server || !row.server) return [row.slug, row];
      // Read before our own last save.
      if (row.server.version < had.server.version) return [row.slug, had];
      if (!had.server.whole) return [row.slug, row];
      if (row.server.version === had.server.version || saver.waiting(row.slug)) return [row.slug, merged(had, row, had.server.version)];
      // A colleague changed it. Open, it stays until it is read whole (`renew`); a screen never loses its editor for it.
      if (!opened.has(row.slug)) return [row.slug, row];
      again.push(row.slug);
      return [row.slug, merged(had, row, had.server.version)];
    }),
  );
  for (const [slug, page] of Object.entries(before)) {
    if (pages[slug]) continue;
    if (leaving.has(slug)) pages = { ...pages, [slug]: page };
    else {
      saver.drop(slug);
      saves.delete(slug);
    }
  }
  for (const row of rows) if (row.status === "ready") approved(row.slug);
  draw();
  for (const slug of again) void renew(slug);
}

const list = liveStore<Prepared["status"]>(START.status, async (before) => {
  if (missing) return "missing";
  turn += 1;
  const mine = turn;
  // What was shown stays, under a note, and a database that had no prepared pages the last time is taken at its word.
  const failure = () => {
    if (before === "team" && mine === turn) {
      old = true;
      draw();
    }
    return before === "loading" ? "failed" : before;
  };
  try {
    const { data, error } = await inTime((signal) => browserSupabase().rpc("admin_prepared_pages").abortSignal(signal), READING);
    if (error && missingInDatabase(error)) {
      missing = true;
      noteAbsent(true);
      return "missing";
    }
    if (error) {
      if (mfaRefusal(error) === "mfaRequired") void backToGate();
      return failure();
    }
    const { readList } = await import("./answers");
    const rows = readList(data);
    if (rows === null) return failure();
    noteAbsent(false);
    // A newer read is on its way (`liveStore` waits for it), or somebody signed out.
    if (mine === turn) {
      old = false;
      take(rows);
    }
    return "team";
  } catch {
    return failure();
  } finally {
    lastRead = Date.now();
  }
});

/** The page as the database has it, whole; null when there is none. Nothing on the screen changes with it. */
export async function look(slug: string): Promise<PreparedDraft | null | "failed"> {
  const mine = session;
  try {
    const { data, error } = await inTime((signal) => browserSupabase().rpc("admin_prepared_page", { page_slug: slug }).abortSignal(signal), READING);
    if (mine !== session) return "failed";
    if (error) {
      if (mfaRefusal(error) === "mfaRequired") void backToGate();
      return "failed";
    }
    if (data === null) return null;
    const { readPrepared } = await import("./answers");
    const page = readPrepared(data);
    return page?.server?.whole && mine === session ? page : "failed";
  } catch {
    return "failed";
  }
}

const reading = new Map<string, Promise<"read" | "gone" | "failed">>();
/**
 * Reads a page whole and puts it in the place of what is there, in one step: what was waiting is gone, the answer of a
 * save still on its way is not listened to, and the editor starts from the new version (`read`). It decides against what
 * is not stored, so for a page with changes it only runs when somebody asks for it.
 */
export function readWhole(slug: string): Promise<"read" | "gone" | "failed"> {
  const under = reading.get(slug);
  if (under) return under;
  const read = look(slug)
    .then((page) => {
      if (page === "failed") return page;
      if (page === null) {
        remove(slug);
        return "gone";
      }
      saver.drop(slug);
      unheard.delete(slug);
      behind.delete(slug);
      put(page);
      return "read";
    })
    .finally(() => {
      reading.delete(slug);
    });
  reading.set(slug, read);
  return read;
}

/**
 * An open page a colleague changed: the new version in the place of the old one, unless something is not stored here. Nor
 * does it slip in under an open sheet or a form: what is typed there would go over the colleague's words as if it had been
 * written on top of them. With the version it was opened in, the save is refused, and the line under the header says why.
 */
export async function renew(slug: string): Promise<void> {
  if (typing.has(slug)) {
    behind.add(slug);
    return;
  }
  const page = await look(slug);
  if (page === "failed") return;
  if (page === null) {
    remove(slug);
    return;
  }
  handOver(slug);
  if (saver.waiting(slug) || (pages[slug]?.server?.version ?? 0) >= (page.server?.version ?? 0)) return;
  if (typing.has(slug)) {
    behind.add(slug);
    return;
  }
  behind.delete(slug);
  put(page);
}

/** Somebody types on the page in a sheet or a form. Answers what ends it: then what is newer is read. */
export function typeOn(slug: string): () => void {
  typing.set(slug, (typing.get(slug) ?? 0) + 1);
  return () => {
    const left = (typing.get(slug) ?? 1) - 1;
    if (left > 0) {
      typing.set(slug, left);
      return;
    }
    typing.delete(slug);
    if (!behind.delete(slug)) return;
    void (pages[slug] ? renew(slug) : list.refresh());
  };
}

/** Where the open draft of this browser went that had this link before a page of the team did. */
export const movedTo = (slug: string): string | undefined => moved.get(slug);

export const refreshPrepared = (): Promise<void> => list.refresh();

withTeam({
  // After an action, and only where the pages are on the screen.
  refresh: () => (listeners.size > 0 ? list.refresh() : Promise.resolve()),
  forget: () => {
    turn += 1;
    session += 1;
    dropAll();
    pages = {};
    saves.clear();
    for (const part of [unheard, leaving, behind, moved]) part.clear();
    lastRead = 0;
    old = false;
    list.forget();
    // Also while no screen listens: the next person in this tab must not see the last one's pages for a moment.
    shown = START;
    tell();
  },
});

// ── For the screens ─────────────────────────────────────────────────────────────────────────

let stop: () => void = () => undefined;
const lookAgain = () => {
  if (document.visibilityState === "visible" && Date.now() - lastRead >= FRESH_FOR) void list.refresh();
};
/** The line is back, or somebody is: what failed is sent once more without being asked. */
const sendAgain = () => {
  if (document.visibilityState !== "visible") return;
  for (const [slug, { state }] of [...saves]) if (state === "failed") saver.retry(slug);
};
/** Reads the list as soon as somebody listens. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    const asked = lastRead > 0;
    const leave = list.subscribe(draw);
    if (asked && (old || list.get() === "failed" || Date.now() - lastRead >= FRESH_FOR)) void list.refresh();
    document.addEventListener("visibilitychange", lookAgain);
    stop = () => {
      leave();
      document.removeEventListener("visibilitychange", lookAgain);
    };
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}
/** The team's pages, as they are shown now. */
export const current = (): Prepared => shown;

const quiet = () => QUIET;
export const savesOf = (slug: string): SaveState => saves.get(slug) ?? QUIET;
export function useSaveState(slug: string): SaveState {
  return useSyncExternalStore(subscribe, () => savesOf(slug), quiet);
}

/** Everything an editor holds back goes out; true once all of it is stored, false when some of it is not going to be. */
export async function storeAll(): Promise<boolean> {
  for (const slug of [...opened.keys()]) handOver(slug);
  const all = await Promise.all(Object.keys(pages).map((slug) => saver.settled(slug)));
  return all.every(Boolean);
}
/** The member gives up what is not stored. */
export function dropAll(): void {
  for (const slug of Object.keys(pages)) saver.drop(slug);
}
// A sign-out waits for it (account/pending-edits.ts).
registerPendingEdits(storeAll);

/** Closing the tab: what an editor holds back is handed over first, and the browser asks while something is not stored. */
const beforeClosing = (event: BeforeUnloadEvent) => {
  for (const slug of [...opened.keys()]) handOver(slug);
  if (saver.waiting()) event.preventDefault();
};
let guarded = false;
function guard(): void {
  const needed = opened.size > 0 || saver.waiting();
  if (needed === guarded || typeof window === "undefined") return;
  guarded = needed;
  if (needed) {
    window.addEventListener("beforeunload", beforeClosing);
    window.addEventListener("online", sendAgain);
    document.addEventListener("visibilitychange", sendAgain);
  } else {
    window.removeEventListener("beforeunload", beforeClosing);
    window.removeEventListener("online", sendAgain);
    document.removeEventListener("visibilitychange", sendAgain);
  }
}

/** A page is open; `flush` hands over what its editor still holds back. Answers what ends it. */
export function watchPage(slug: string, flush: () => void = () => undefined): () => void {
  // One entry for each caller, whatever they share.
  const entry = () => flush();
  const watchers = opened.get(slug) ?? new Set();
  watchers.add(entry);
  opened.set(slug, watchers);
  guard();
  return () => {
    watchers.delete(entry);
    if (watchers.size > 0 || opened.get(slug) !== watchers) return;
    opened.delete(slug);
    moved.delete(slug);
    approved(slug);
    guard();
    if (leaving.has(slug)) remove(slug);
  };
}
