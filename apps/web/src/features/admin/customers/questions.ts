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

/** The same list, another page of it: a question for one says which (`page`). */
const samePages = (a: object, b: object) => JSON.stringify({ ...a, page: 0 }) === JSON.stringify({ ...b, page: 0 });

/** How long somebody waits for an answer before it counts as not readable: a line that went dead would hold them for minutes. */
const WAIT = 30_000;

export function inTime<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("console: too late")), WAIT);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/** How many answers are kept, looked at or not. */
const KEPT = 20;

/**
 * Answers by question: one `liveStore` (../live.ts) each. It is asked when somebody first looks and kept for whoever
 * comes back; then it is as old as the last refresh, like the whole list was. After a change and "Neu laden" what is
 * looked at is read again and the rest is thrown away; a sign-out empties it all.
 *
 * `total`, for a list the database gives a page at a time: how long it is by this answer. Pages from before and after
 * somebody came or went do not fit together (one person is on none of them, or the last page is no page any more), so an
 * answer with another length throws away the pages that were kept.
 */
export function liveQuestions<Q extends object, T>(load: (question: Q) => Promise<T>, total?: (answer: T) => number) {
  const UNASKED: Answer<T> = { value: null, failed: false };
  interface Entry {
    question: Q;
    looked: number;
    /** A page of a list that has another length by now: gone once nobody looks at it. */
    past: boolean;
    /** The read on its way, and whether it began in this very moment. */
    reading: Promise<unknown>;
    begun: boolean;
    store: ReturnType<typeof liveStore<Answer<T>>>;
  }
  /** The one asked last comes last. */
  const asked = new Map<string, Entry>();
  const drop = (entry: Entry) => {
    const key = JSON.stringify(entry.question);
    if (asked.get(key) === entry) asked.delete(key);
  };
  const read = async (entry: Entry, shown: Answer<T>, known: T | undefined): Promise<Answer<T>> => {
    try {
      const value = known ?? (await inTime(load(entry.question)));
      entry.past = false;
      if (total) {
        for (const other of [...asked.values()]) {
          const kept = other.store.get().value;
          if (other === entry || kept === null || !samePages(other.question, entry.question) || total(kept) === total(value)) continue;
          other.past = true;
          if (other.looked === 0) drop(other);
        }
      }
      return { value, failed: false };
    } catch {
      // Left before the answer: whoever asks this again gets a new read, not the old failure.
      if (entry.looked === 0 && shown.value === null) drop(entry);
      return { ...shown, failed: true };
    }
  };
  /** `known`: the first answer, where somebody has it already. */
  const make = (question: Q, known?: T): Entry => {
    let first = known;
    const entry: Entry = {
      question,
      looked: 0,
      past: false,
      reading: Promise.resolve(),
      begun: true,
      store: liveStore(UNASKED, (shown) => {
        const answer = read(entry, shown, first);
        first = undefined;
        entry.reading = answer;
        return answer;
      }),
    };
    queueMicrotask(() => {
      entry.begun = false;
    });
    return entry;
  };
  const keep = (entry: Entry) => {
    const key = JSON.stringify(entry.question);
    asked.delete(key);
    asked.set(key, entry);
    for (const other of asked.values()) {
      if (asked.size <= KEPT) return;
      if (other.looked === 0 && other !== entry) drop(other);
    }
  };
  return withTeam({
    subscribe: (question: Q, listener: () => void): (() => void) => {
      const entry = asked.get(JSON.stringify(question)) ?? make(question);
      entry.looked += 1;
      keep(entry);
      const stop = entry.store.subscribe(listener);
      return () => {
        stop();
        entry.looked -= 1;
        const { value, failed } = entry.store.get();
        // Nothing to come back to.
        if (entry.looked === 0 && (entry.past || (failed && value === null))) drop(entry);
      };
    },
    get: (question: Q): Answer<T> => asked.get(JSON.stringify(question))?.store.get() ?? UNASKED,
    /** Nothing asked yet, on the server too. */
    initial: (): Answer<T> => UNASKED,
    /** An answer that came another way: whoever asks this next has it at once. */
    put: (question: Q, value: T): void => {
      if (asked.get(JSON.stringify(question))?.looked) return;
      const entry = make(question, value);
      keep(entry);
      entry.store.subscribe(() => undefined)();
    },
    refresh: async (): Promise<void> => {
      for (const entry of [...asked.values()]) if (entry.looked === 0) drop(entry);
      // A screen that opens together with the console asks, and in the same moment the gate reads everything again.
      await Promise.all([...asked.values()].map(({ begun, reading, store }) => (begun ? reading : store.refresh())));
    },
    forget: (): void => {
      for (const entry of [...asked.values()]) {
        if (entry.looked === 0) drop(entry);
        else entry.store.forget();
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
  /** What is on its way is another page of the list drawn. */
  turning: boolean;
  value: T | null;
  /** The last answer to this account, also after a question that failed: for what is the same whatever was asked. */
  last: T | null;
}

/**
 * An answer, or what was drawn before while there is none. On its way: the old rows stay, whatever was asked. Failed: they
 * stay only when nothing but the page differs; rows of another filter or range never stand under this one, and never those
 * of another account.
 */
export function drawn<Q extends { account: string | null }, T>(question: Q | null, { value, failed }: Answer<T>, before: Before<Q, T> | null): Drawn<T> {
  const none: Drawn<T> = { ready: false, failed: false, busy: false, turning: false, value: null, last: null };
  if (question === null) return none;
  if (value !== null) return { ...none, ready: true, failed, value, last: value };
  if (before?.question.account !== question.account) return { ...none, failed };
  const last = before.value;
  const page = samePages(before.question, question);
  return failed && !page ? { ...none, failed, last } : { ready: true, failed, busy: !failed, turning: !failed && page, value: last, last };
}
