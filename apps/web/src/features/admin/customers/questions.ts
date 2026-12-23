import { browserSupabase } from "@/lib/supabase/browser";
import type { Database } from "@/lib/supabase/database.types";

import { missingFunction } from "../billing";
import { FORBIDDEN, liveStore, refreshLive, withTeam } from "../live";
import { mfaRefusal } from "../mfa/answers";
import { backToGate } from "../mfa/step-up";

/**
 * The console asks for what it shows (supabase/migrations/20261230100000_console_reads.sql): one page of the list, one
 * customer, the figures of a screen, never everybody. Here is the way to ask, without React; the hooks are in queries.ts.
 */

/** The team-only functions that answer. */
export type ConsoleRead = "admin_customers_page" | "admin_customer" | "admin_customer_lookup" | "admin_overview" | "admin_analytics" | "admin_sign_ins_page";

// ── The way without the migration ───────────────────────────────────────────────────────────────

/** A database without the functions; known for as long as this page is loaded. */
let old = false;
const watching = new Set<() => void>();

/**
 * On: the screens count from every customer, as before the functions were there (live-customers.ts). Never on for a read
 * that failed: that is said on the screen.
 */
export const listMode = {
  get: (): boolean => old,
  subscribe: (listener: () => void): (() => void) => {
    watching.add(listener);
    return () => {
      watching.delete(listener);
    };
  },
  on: (): void => {
    if (old) return;
    old = true;
    for (const listener of [...watching]) listener();
  },
} as const;

// ── Asking ──────────────────────────────────────────────────────────────────────────────────────

/** What the database refused this member; the console looked once who they are by now. Each is over with its next answer. */
const lookedAgain = new Set<string>();

/**
 * A refusal, as for the activity log (activity/read.ts): the gate takes over when it was for want of the second step, and
 * when the member is not on the team any more or has another role. The read has failed either way.
 */
export function refused(read: string, error: { message: string; code?: string }): Error {
  // Not awaited: the gate reads the whole team again, and this answer is part of that.
  if (mfaRefusal(error) === "mfaRequired") void backToGate();
  else if (error.code === FORBIDDEN && !lookedAgain.has(read)) {
    lookedAgain.add(read);
    void refreshLive();
  }
  return new Error("console: not readable");
}

/** The answer of one function. Throws when there is none; where the function itself is missing, the old way is on by then. */
export async function askConsole<Name extends ConsoleRead>(name: Name, args: Database["public"]["Functions"][Name]["Args"]): Promise<unknown> {
  const { data, error } = await browserSupabase().rpc(name, args as never);
  if (error) {
    if (!missingFunction(error)) throw refused(name, error);
    // Before the read fails: the screen goes from this reading to the list's, and never shows a failure between them.
    listMode.on();
    throw new Error("console: a function is missing");
  }
  lookedAgain.delete(name);
  return data;
}

// ── Questions and their answers ─────────────────────────────────────────────────────────────────

/** `failed`: the last read did. `value` is then the one from before, or null when there never was one. */
export interface Answer<T> {
  value: T | null;
  failed: boolean;
}

/** How many answers are kept, looked at or not. */
const KEPT = 20;

/**
 * Answers by question: one `liveStore` (../live.ts) each. It is asked when somebody first looks and kept for whoever
 * comes back; then it is as old as the last refresh, like the whole list was. After a change and "Neu laden" what is
 * looked at is read again and the rest is thrown away; a sign-out empties it all.
 */
export function liveQuestions<Q, T>(load: (question: Q) => Promise<T>) {
  const UNASKED: Answer<T> = { value: null, failed: false };
  const make = (question: Q) => ({
    looked: 0,
    store: liveStore<Answer<T>>(UNASKED, async (shown) => {
      try {
        return { value: await load(question), failed: false };
      } catch {
        return { ...shown, failed: true };
      }
    }),
  });
  /** The one asked last comes last. */
  const asked = new Map<string, ReturnType<typeof make>>();
  const tidy = () => {
    for (const [key, { looked }] of asked) {
      if (asked.size <= KEPT) return;
      if (looked === 0) asked.delete(key);
    }
  };
  return withTeam({
    subscribe: (question: Q, listener: () => void): (() => void) => {
      const key = JSON.stringify(question);
      const entry = asked.get(key) ?? make(question);
      asked.delete(key);
      asked.set(key, entry);
      entry.looked += 1;
      tidy();
      const stop = entry.store.subscribe(listener);
      return () => {
        stop();
        entry.looked -= 1;
        const { value, failed } = entry.store.get();
        // Nothing to come back to: whoever asks this again gets a new read, not the old failure.
        if (entry.looked === 0 && failed && value === null && asked.get(key) === entry) asked.delete(key);
      };
    },
    get: (question: Q): Answer<T> => asked.get(JSON.stringify(question))?.store.get() ?? UNASKED,
    /** Nothing asked yet, on the server too. */
    initial: (): Answer<T> => UNASKED,
    refresh: async (): Promise<void> => {
      for (const [key, { looked }] of asked) if (looked === 0) asked.delete(key);
      await Promise.all([...asked.values()].map(({ store }) => store.refresh()));
    },
    forget: (): void => {
      for (const [key, { looked, store }] of asked) {
        if (looked === 0) asked.delete(key);
        else store.forget();
      }
    },
  });
}

// ── What a screen draws ─────────────────────────────────────────────────────────────────────────

/** An answer once shown, and to which question. */
export interface Before<Q, T> {
  question: Q;
  value: T;
}

export interface Drawn<T> {
  /** There is something to draw. */
  ready: boolean;
  /** The last read failed: what is drawn is from before, or there is nothing (`ready` false). */
  failed: boolean;
  /** Another question than the one drawn is on its way. */
  busy: boolean;
  value: T | null;
}

interface Page { account: string | null; page?: number | undefined }
/** The same list, another page of it. */
const samePages = (a: Page, b: Page) => JSON.stringify({ ...a, page: 0 }) === JSON.stringify({ ...b, page: 0 });

/**
 * An answer, or what was drawn before while there is none. On its way: the old rows stay, whatever was asked. Failed: they
 * stay only when nothing but the page differs; rows of another filter or range never stand under this one, and never those
 * of another account.
 */
export function drawn<Q extends Page, T>(question: Q | null, { value, failed }: Answer<T>, before: Before<Q, T> | null): Drawn<T> {
  if (question === null) return { ready: false, failed: false, busy: false, value: null };
  if (value !== null) return { ready: true, failed, busy: false, value };
  if (before !== null && before.question.account === question.account && (!failed || samePages(before.question, question))) return { ready: true, failed, busy: !failed, value: before.value };
  return { ready: false, failed, busy: false, value: null };
}
