"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";

import { missingFunction } from "../billing";
import { liveStore, withTeam } from "../live";
import { mfaRefusal } from "../mfa/answers";
import { backToGate } from "../mfa/step-up";
import { useLoad, type Loaded } from "../orders/load";
import { readAccount, readBooking, readSummary, type AccountBookings, type BookingRecord, type BookingsSummary } from "./types";

/*
 * What the console reads about bookings (ADR 0110 §15): through the team's functions, as the signed-in member. "missing"
 * is a database without them (the migration comes later), "unknown" a booking that is not there; everything else that
 * is no answer fails, and no word of the database reaches the screen or the browser's console.
 */

export interface DatabaseError {
  code?: string | undefined;
  message?: string | undefined;
  details?: string | undefined;
}
type Asked = PromiseLike<{ data: unknown; error: DatabaseError | null }>;
type AskDatabase = (name: string, args: Record<string, unknown>) => Asked & { abortSignal: (signal: AbortSignal) => Asked };

/** As long as the route may take (/api/admin/bookings): after it, an answer counts as lost. */
export const TIMEOUT_MS = 30_000;

/**
 * One of the team's functions; its answer is read field by field (types.ts). Given up after a while, as an error: the
 * screens hold their buttons until the answer is in, and a line that went dead would hold them for minutes.
 */
export const askTeam = (name: string, args: Record<string, unknown>): Asked =>
  (browserSupabase().rpc as unknown as AskDatabase)(name, args).abortSignal(AbortSignal.timeout(TIMEOUT_MS));

/** The demo, loaded only where it is asked: a build with real accounts never fetches it. */
export const loadDemo = async () => (await import("./sample")).bookingsDemo();

async function call<T>(name: string, args: Record<string, unknown>, read: (value: unknown) => T | null): Promise<T | "missing" | "unknown"> {
  const { data, error } = await askTeam(name, args);
  if (error === null) {
    const answer = read(data);
    if (answer !== null) return answer;
  } else {
    if (missingFunction(error)) return "missing";
    if (error.message === "linkyo:notFound") return "unknown";
    // Not awaited: the gate reads the whole team again, and this answer is part of that.
    if (mfaRefusal(error) === "mfaRequired") void backToGate();
  }
  throw new Error("bookings: not readable");
}

/** One booking as it stands. Throws when it could not be read. */
export async function fetchBooking(reference: string): Promise<BookingRecord | "missing" | "unknown"> {
  if (!supabaseEnabled) return (await loadDemo()).booking(reference) ?? "unknown";
  return call("admin_booking", { ref: reference }, readBooking);
}

/** One account's booking settings and counts. Throws when they could not be read. */
export async function fetchAccount(customer: string): Promise<AccountBookings | "missing"> {
  if (!supabaseEnabled) return (await loadDemo()).account(customer);
  const answer = await call("admin_bookings_account", { customer }, readAccount);
  if (answer === "unknown") throw new Error("bookings: no such account");
  return answer;
}

// ── The figures of the place ────────────────────────────────────────────────────────────────────

type Summary = { status: "missing" } | Loaded<BookingsSummary>;
const WINDOW_DAYS = 30;

async function fetchSummary(): Promise<Summary> {
  try {
    const answer = supabaseEnabled ? await call("admin_bookings_summary", { days: WINDOW_DAYS }, readSummary) : (await loadDemo()).summary();
    if (answer === "missing") return { status: "missing" };
    return answer === "unknown" ? { status: "failed" } : { status: "ready", data: answer };
  } catch {
    // Also after a good answer: an old "all is well" would be a claim nobody can make.
    return { status: "failed" };
  }
}

const summary = liveStore<Summary>({ status: "loading" }, fetchSummary);
/** Whether the place was opened in this session, and how many readers it has now. */
let asked = false;
let readers = 0;

/**
 * The summary costs the database one pass over the bookings, so only the place itself asks for it: once per visit, and
 * again with the team after an action, but never before somebody opened the place. A sign-out forgets it.
 */
export const summaryStore = withTeam({
  subscribe: (listener: () => void): (() => void) => {
    const again = asked && readers === 0;
    asked = true;
    readers += 1;
    const leave = summary.subscribe(listener);
    if (again) void summary.refresh();
    return () => {
      readers -= 1;
      leave();
    };
  },
  get: summary.get,
  refresh: (): Promise<void> => (asked ? summary.refresh() : Promise.resolve()),
  forget: (): void => {
    asked = false;
    summary.forget();
  },
});

const noSubscription = () => () => undefined;
const LOADING: Summary = { status: "loading" };
const loading = () => LOADING;

/** Read once per visit of the place and by `refreshSummary()`; `enabled` false asks for nothing. */
export function useBookingsSummary(enabled: boolean): Summary {
  return useSyncExternalStore(enabled ? summaryStore.subscribe : noSubscription, enabled ? summaryStore.get : loading, loading);
}

/** Reads the figures again; nothing while nobody has asked for them yet. */
export const refreshSummary = (): Promise<void> => summaryStore.refresh();

// ── Hooks ───────────────────────────────────────────────────────────────────────────────────────

/** Counts the team's booking actions of this tab, so that an account's counts on the screen follow them. */
let actions = 0;
const watching = new Set<() => void>();
export function bookingsChanged(): void {
  actions += 1;
  for (const tell of [...watching]) tell();
}
const watch = (tell: () => void) => {
  watching.add(tell);
  return () => {
    watching.delete(tell);
  };
};
const actionsSoFar = () => actions;
const none = () => 0;

export function useBooking(reference: string): { state: { status: "missing" | "unknown" } | Loaded<BookingRecord>; reload: () => void; refresh: () => Promise<void> } {
  const { state, reload, refresh } = useLoad(() => fetchBooking(reference), reference);
  if (state.status !== "ready") return { state, reload, refresh };
  const { data } = state;
  return { state: data === "missing" || data === "unknown" ? { status: data } : { status: "ready", data }, reload, refresh };
}

/** `off`: nobody was asked about (null), or this database has no bookings for the team. */
export function useAccountBookings(customer: string | null): { state: { status: "off" } | Loaded<AccountBookings>; reload: () => void } {
  const read = useCallback(() => (customer === null ? Promise.resolve("missing" as const) : fetchAccount(customer)), [customer]);
  const { state, reload, refresh } = useLoad(read, customer ?? "");
  const now = useSyncExternalStore(watch, actionsSoFar, none);
  const seen = useRef(now);
  useEffect(() => {
    if (seen.current === now) return;
    seen.current = now;
    void refresh();
  }, [now, refresh]);
  if (customer === null) return { state: { status: "off" }, reload };
  if (state.status !== "ready") return { state, reload };
  return { state: state.data === "missing" ? { status: "off" } : { status: "ready", data: state.data }, reload };
}
