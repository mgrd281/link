"use client";

import { useSyncExternalStore } from "react";

import { canonical } from "@/lib/canonical-json";
import { browserSupabase } from "@/lib/supabase/browser";
import { toJson } from "@/lib/supabase/json";
import { missingInDatabase } from "@/lib/supabase/missing";

import { liveStore, withTeam } from "../live";
import { mfaRefusal } from "../mfa/answers";
import { backToGate } from "../mfa/step-up";
import { adminStore } from "../store";
import type { PreparedDraft } from "../types";
import { createSaver, type Changes, type Saving, type Sent, type Stored } from "./saver";

/**
 * The team's prepared pages (H3.4, supabase/migrations/20261231110000_prepared_pages.sql): the list for the whole
 * console, the pages that were opened, whole, and the one queue that stores what is changed on them. The list holds every
 * page without its blocks; such a page is read whole before it opens (`readWhole`) and is never written back.
 *
 * This file comes with every screen of the console (session.tsx), so what it needs of the block rules is loaded with the
 * first answer (answers.ts).
 */
export type Prepared =
  | { status: "loading" }
  /** The database has no prepared pages yet: everything stays in this browser, as in the demo. */
  | { status: "missing" }
  | { status: "failed" }
  | { status: "team"; pages: Record<string, PreparedDraft> };

/** How the last change of a page stands, and whether it took the approval away (`status` went from "ready" to "draft"). */
export interface SaveState {
  state: Saving;
  draftAgain: boolean;
}

const LOADING: Prepared = { status: "loading" };
const QUIET: SaveState = { state: "saved", draftAgain: false };
/** How old the list may be when somebody comes back to it. */
const FRESH_FOR = 60_000;
/** How long a request may take. What was sent may still arrive: the next try asks (`landed`). */
const PATIENCE = 60_000;
const FIELDS = ["username", "name", "theme", "pages"] as const;

let pages: Record<string, PreparedDraft> = {};
let shown: Prepared = LOADING;
const listeners = new Set<() => void>();
const saves = new Map<string, SaveState>();
/** The pages that are open, each with what hands over a change its editor still holds back. */
const opened = new Map<string, Set<() => void>>();
/** Deleted here while open: they leave with their screen, which would otherwise say for a moment that they are not there. */
const leaving = new Set<string>();
/** Asked once: a database gets its migrations while nobody looks. */
let missing = false;
let lastRead = 0;
/** Counts the reads of the list, so the answer of one that is not the newest is known. */
let turn = 0;
/** Counts the sign-outs: what was asked before one says nothing to whoever comes next. */
let session = 0;

const tell = () => {
  for (const listener of [...listeners]) listener();
};
function draw(): void {
  const status = list.get();
  shown = status === "team" ? { status, pages } : status === "loading" ? LOADING : { status };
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

/** Saves whose answer never came, as they were sent. Each may be stored all the same. */
const unheard = new Map<string, { version: number; tries: Changes[] }>();

/** Whether the page the database has is one of those: then nobody else was faster, and the next save goes on from it. */
async function landed(slug: string, version: number): Promise<boolean> {
  const lost = unheard.get(slug);
  if (lost?.version !== version) return false;
  const { data } = await browserSupabase().rpc("admin_prepared_page", { page_slug: slug });
  const row = data as Record<string, unknown> | null;
  if (row?.version !== version + 1) return false;
  return lost.tries.some((changes) => Object.entries(toJson(changes)).every(([key, value]) => canonical(row[key]) === canonical(value)));
}

function readStored(data: unknown): Stored | null {
  const { version, status, updatedAt } = (data ?? {}) as Partial<Stored>;
  return typeof version === "number" && (status === "draft" || status === "ready") && typeof updatedAt === "string" ? { version, status, updatedAt } : null;
}

async function send(slug: string, version: number, changes: Changes): Promise<Sent> {
  try {
    const { data, error } = await browserSupabase()
      .rpc("admin_prepared_save", { page_slug: slug, expected: version, changes: toJson(changes) })
      .abortSignal(AbortSignal.timeout(PATIENCE));
    const stored = error ? null : readStored(data);
    if (stored) {
      unheard.delete(slug);
      return { ok: true, stored };
    }
    const word = wordOf(error);
    if (word === "conflict") {
      if (!(await landed(slug, version))) return { ok: false, why: "conflict" };
      unheard.delete(slug);
      return await send(slug, version + 1, changes);
    }
    if (word === "invalid") return { ok: false, why: "tooLarge" };
    if (word === "notFound") {
      remove(slug);
      return { ok: false, why: "gone" };
    }
    if (mfaRefusal(error) === "mfaRequired") void backToGate();
    if (word !== null) return { ok: false, why: "failed" };
  } catch {
    // No answer: below.
  }
  const before = unheard.get(slug);
  unheard.set(slug, { version, tries: [...(before?.version === version ? before.tries : []), changes] });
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
 * The whole row an action answered with. `read` stays as it was for a page that is open, so its editor goes on, and what
 * is not stored yet stays on the screen: only what the database alone says changes. False when it does not read.
 */
export async function takeRow(raw: unknown): Promise<PreparedDraft | null> {
  const { readPrepared } = await import("./answers");
  const page = readPrepared(raw);
  if (!page?.server?.whole) return null;
  const had = pages[page.slug];
  if (had?.server?.whole) {
    if (page.server.version < had.server.version) return had;
    put(saver.waiting(page.slug) ? merged(had, page, page.server.version) : { ...page, server: { ...page.server, read: had.server.read } });
  } else put(page);
  return pages[page.slug] ?? page;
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
function take(rows: readonly PreparedDraft[]): void {
  const slugs = rows.map((row) => row.slug);
  for (const row of rows) {
    const had = pages[row.slug];
    if (!had || (had.server?.whole && (row.server?.version ?? 0) > had.server.version)) handOver(row.slug);
  }
  // Two pages never share a link: a draft of this browser that has one of these gets its own before anybody sees the list.
  adminStore.rekey(slugs);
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

const list = liveStore<Prepared["status"]>("loading", async (before) => {
  if (missing) return "missing";
  turn += 1;
  const mine = turn;
  const failure = () => (before === "team" ? "team" : "failed");
  try {
    const { data, error } = await browserSupabase().rpc("admin_prepared_pages");
    if (error && missingInDatabase(error)) {
      missing = true;
      return "missing";
    }
    if (error) {
      if (mfaRefusal(error) === "mfaRequired") void backToGate();
      return failure();
    }
    const { readList } = await import("./answers");
    const rows = readList(data);
    if (rows === null) return failure();
    // A newer read is on its way (`liveStore` waits for it), or somebody signed out.
    if (mine === turn) take(rows);
    return "team";
  } catch {
    return failure();
  } finally {
    lastRead = Date.now();
  }
});

async function ask(slug: string): Promise<PreparedDraft | null | "failed"> {
  const mine = session;
  try {
    const { data, error } = await browserSupabase().rpc("admin_prepared_page", { page_slug: slug });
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
  const read = ask(slug)
    .then((page) => {
      if (page === "failed") return page;
      if (page === null) {
        remove(slug);
        return "gone";
      }
      saver.drop(slug);
      unheard.delete(slug);
      put(page);
      return "read";
    })
    .finally(() => {
      reading.delete(slug);
    });
  reading.set(slug, read);
  return read;
}

/** An open page a colleague changed: the new version in the place of the old one, unless something was typed meanwhile. */
async function renew(slug: string): Promise<void> {
  const page = await ask(slug);
  if (page === "failed") return;
  if (page === null) {
    remove(slug);
    return;
  }
  handOver(slug);
  if (saver.waiting(slug) || (pages[slug]?.server?.version ?? 0) >= (page.server?.version ?? 0)) return;
  put(page);
}

export const refreshPrepared = (): Promise<void> => list.refresh();

withTeam({
  // After an action, and only where the pages are on the screen.
  refresh: () => (listeners.size > 0 ? list.refresh() : Promise.resolve()),
  forget: () => {
    turn += 1;
    session += 1;
    for (const slug of Object.keys(pages)) saver.drop(slug);
    pages = {};
    saves.clear();
    unheard.clear();
    leaving.clear();
    lastRead = 0;
    list.forget();
  },
});

// ── For the screens ─────────────────────────────────────────────────────────────────────────

let stop: () => void = () => undefined;
const lookAgain = () => {
  if (document.visibilityState === "visible" && Date.now() - lastRead >= FRESH_FOR) void list.refresh();
};
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    const asked = lastRead > 0;
    const leave = list.subscribe(draw);
    if (asked && (list.get() === "failed" || Date.now() - lastRead >= FRESH_FOR)) void list.refresh();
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
const nothing = () => () => undefined;
const now = () => shown;
const start = () => LOADING;

/** The team's pages. Read where they are shown (`wanted`); everywhere else nothing is asked. */
export function usePrepared(wanted: boolean): Prepared {
  return useSyncExternalStore(wanted ? subscribe : nothing, wanted ? now : start, start);
}

const quiet = () => QUIET;
export function useSaveState(slug: string): SaveState {
  return useSyncExternalStore(subscribe, () => saves.get(slug) ?? QUIET, quiet);
}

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
  if (needed) window.addEventListener("beforeunload", beforeClosing);
  else window.removeEventListener("beforeunload", beforeClosing);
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
    approved(slug);
    guard();
    if (leaving.has(slug)) remove(slug);
  };
}
