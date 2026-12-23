"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { supabaseEnabled } from "@/lib/supabase/config";

import { useRevision } from "../revision";
import { useAdmin } from "../session";
import { useAdminDb } from "../store";
import { readableActivity, type ActivityEvent, type Member, type Permission } from "../types";
import { ACTIVITY_GROUPS, matches, picks, searchText, type ActivityQuery } from "./groups";
import { PAGE_ROWS, readActivity, type ActivityPage, type ActivityRequest } from "./read";

export interface ActivityState {
  status: "loading" | "failed" | "ready";
  /** Newest first; empty while there is no answer, which says nothing about the log. */
  events: ActivityEvent[];
  /** The page after the last one shown: none, there to ask for, on its way, or not readable (`loadMore` tries again). */
  more: "none" | "yes" | "loading" | "failed";
  /** Only this many of the newest entries were looked at: the database cannot give the older ones yet. */
  partial: number | null;
  /** Reading them again failed: these are the entries from before. */
  old?: boolean | undefined;
}

const LOADING: ActivityState = { status: "loading", events: [], more: "none", partial: null };
const FAILED: ActivityState = { ...LOADING, status: "failed" };

/**
 * One question to the log and its pages, outside React (as `liveStore` in ../live.ts). It is asked when somebody first
 * looks; an answer from before the newest question is dropped.
 */
export function activityLog(read: (request: ActivityRequest) => Promise<ActivityPage>, query: Omit<ActivityRequest, "before">) {
  let state = LOADING;
  let next: string | null = null;
  let started = false;
  let newest = 0;
  const listeners = new Set<() => void>();
  const show = (now: ActivityState) => {
    state = now;
    for (const listener of [...listeners]) listener();
  };
  /** Runs a read; only the newest one is shown. */
  const ask = async (before: string | null, take: (page: ActivityPage) => ActivityState, failed: () => ActivityState) => {
    newest += 1;
    const turn = newest;
    try {
      const page = await read(before === null ? { ...query } : { ...query, before });
      if (turn !== newest) return;
      next = page.next;
      show(take(page));
    } catch {
      if (turn === newest) show(failed());
    }
  };
  const more = (page: ActivityPage) => (page.next === null ? "none" : "yes");
  const refresh = (): void => {
    void ask(
      null,
      (page) => ({ status: "ready", events: page.events, more: more(page), partial: page.partial }),
      () => (state.status === "ready" ? { ...state, more: next === null ? "none" : "yes", old: true } : FAILED),
    );
  };
  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      if (!started) {
        started = true;
        refresh();
      }
      return () => {
        listeners.delete(listener);
      };
    },
    get: (): ActivityState => state,
    /** The next page, joined to what is shown; one that failed is asked for again. */
    loadMore: (): void => {
      if (state.status !== "ready" || state.more === "loading" || next === null) return;
      show({ ...state, more: "loading" });
      void ask(next, (page) => ({ ...state, events: [...state.events, ...page.events], more: more(page) }), () => ({ ...state, more: "failed" }));
    },
    /** From the start, and seen at once. */
    reload: (): void => {
      show(LOADING);
      refresh();
    },
    /** From the start, in place (after a change made here): what is shown stays until the answer is in. */
    refresh,
  };
}

/** The addresses of the members whose name holds the search text. */
export function actorsNamed(members: readonly Pick<Member, "name" | "email">[], search: string): string[] {
  const needle = searchText(search).toLowerCase();
  return needle === "" ? [] : members.filter((member) => member.name.toLowerCase().includes(needle)).map((member) => member.email);
}

/** By time, then by the entry's number: "10" is newer than "9". */
export const ordered = (events: readonly ActivityEvent[]): ActivityEvent[] =>
  [...events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id, "en", { numeric: true }));

/**
 * The database's entries with those of the prepared pages, which are kept in this browser (session.tsx). While the
 * database has older ones, here or where it cannot give them (`partial`), only down to the oldest that is shown: below
 * it, entries of others are missing.
 */
export function withOwn(read: readonly ActivityEvent[], own: readonly ActivityEvent[], query: ActivityQuery, moreToCome: boolean): ActivityEvent[] {
  const oldest = moreToCome ? Math.min(...read.map((event) => Date.parse(event.at))) : -Infinity;
  const shown = own.filter((event) => matches(event, ACTIVITY_GROUPS.pages) && picks(event, query) && Date.parse(event.at) >= oldest);
  return ordered([...read, ...shown]);
}

/**
 * What a screen shows of an answer: the database's entries with this browser's own, as far as the role looked at may read
 * them. An owner who looks at the console as an editor gets the owner's answer, so the bookings are left out here.
 */
export function shownEvents(state: ActivityState, own: readonly ActivityEvent[], query: ActivityQuery, allowed: (permission: Permission) => boolean): ActivityEvent[] {
  if (state.status !== "ready") return [];
  return readableActivity(withOwn(state.events, own, query, state.more !== "none" || state.partial !== null), allowed);
}

export interface Activity extends ActivityState {
  loadMore: () => void;
  reload: () => void;
}

export interface ActivityWish extends Omit<ActivityQuery, "actors"> {
  /** Entries on a page. With `partial`, or with entries of this browser between them, more may be shown. */
  rows?: number;
}

/** How long after the last key the database is asked. */
const SEARCH_WAIT = 300;

export function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return;
    const timer = setTimeout(() => {
      setSettled(value);
    }, SEARCH_WAIT);
    return () => {
      clearTimeout(timer);
    };
  }, [value, settled]);
  return settled;
}

function useLiveActivity({ kinds, search, about, rows = PAGE_ROWS }: ActivityWish): Activity {
  const { db, can } = useAdmin();
  const own = useAdminDb()?.activity ?? [];
  const settled = useSettled(searchText(search));
  // Another question is another log: what was shown for the one before never stands under it.
  const key = JSON.stringify({ kinds, search: settled, actors: actorsNamed(db.members, settled), about, rows } satisfies ActivityRequest);
  const log = useMemo(() => activityLog(readActivity, JSON.parse(key) as ActivityRequest), [key]);
  const state = useSyncExternalStore(log.subscribe, log.get, log.get);
  // Every change and every "Neu laden" in the console: the log may have grown, so it is read again, in place.
  const version = useRevision();
  const read = useRef(version);
  useEffect(() => {
    if (read.current === version) return;
    read.current = version;
    log.refresh();
  }, [version, log]);
  return { ...state, events: shownEvents(state, own, JSON.parse(key) as ActivityRequest, can), loadMore: log.loadMore, reload: log.reload };
}

/** The demo's log is in this browser: always there, and it follows every change by itself. */
function useDemoActivity({ kinds, search, about, rows = PAGE_ROWS }: ActivityWish): Activity {
  const { db, can } = useAdmin();
  const query: ActivityQuery = { kinds, search, about, actors: actorsNamed(db.members, search ?? "") };
  const key = JSON.stringify({ ...query, rows });
  const [opened, setOpened] = useState({ key, count: rows });
  const count = opened.key === key ? opened.count : rows;
  const hits = readableActivity(db.activity, can).filter((event) => picks(event, query));
  return {
    status: "ready",
    events: hits.slice(0, count),
    more: hits.length > count ? "yes" : "none",
    partial: null,
    loadMore: () => setOpened({ key, count: count + rows }),
    reload: () => undefined,
  };
}

/**
 * The activity log as a screen shows it: the entries this role may read, newest first, a page at a time. Real accounts
 * ask the database (search text once the typing rests); the demo filters what this browser keeps.
 */
export const useActivity: (wish: ActivityWish) => Activity = supabaseEnabled ? useLiveActivity : useDemoActivity;
