"use client";

import { useSyncExternalStore } from "react";

import { accountStore } from "@/features/account/store";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";
import { fromJson } from "@/lib/supabase/json";

import { readMfa, type MfaState, type MfaStep } from "./mfa/answers";
import { useAdminDb } from "./store";
import type { Member, Permission, Role } from "./types";

/**
 * The team console on real data (Supabase): every read goes through a team-only database function
 * that checks the caller's permission (supabase/migrations/…_team.sql). Small stores with an
 * explicit refresh: after each action the console reloads what it shows.
 *
 * This file comes with every dashboard screen (`useOnTeam`), so it holds the team alone; the customers are in
 * live-customers.ts, which only the console loads.
 */

export type LiveMember = Member & {
  id: string;
  /** The member's second step (H2.1) and since when; absent on a database that does not have it. */
  mfa?: MfaStep;
  mfaSince?: string | null;
};

export type LiveTeam =
  | { status: "loading" }
  /** The database answered that this account is not on the team; only then. */
  | { status: "none" }
  /** Nobody could say whether it is: no network, the server failed, the session could not be read. */
  | { status: "failed" }
  /**
   * `mfa`: the member's second step, null on a database without it. While this session lacks it (`ok` false) the team
   * is not read and stays empty: the gate asks for the code first (session.tsx). `account`: whose session this was read
   * with, so nobody ever sees the console as the account before them left it. `membersFailed`: the team's list could not
   * be read; `members` are those shown before, or none, and must not be taken for the team. `old`: not even who this is
   * could be read again; all of it is from before.
   */
  | {
      status: "ready";
      account: string | null;
      me: LiveMember;
      permissions: readonly Permission[];
      mfa: MfaState | null;
      members: LiveMember[];
      membersFailed: boolean;
      old?: true;
    };

/** The database's word for "not for your role": an answer, not a failure. */
export const FORBIDDEN = "42501";

/** One object, so that a second failure changes nothing on the screen. */
const FAILED: LiveTeam = { status: "failed" };

/** How long somebody waits for an answer before it counts as not readable: a line that went dead would hold them for minutes. */
const WAIT = 30_000;
const TOO_LATE = new Error("console: too late");

export function inTime<T>(answer: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(TOO_LATE), WAIT);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

export function liveStore<T>(initial: T, load: (shown: T) => Promise<T>) {
  let value = initial;
  let started = false;
  let newest: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const show = (next: T) => {
    value = next;
    for (const listener of listeners) listener();
  };
  const refresh = (): Promise<void> => {
    const read: Promise<void> = load(value).then(async (next) => {
      if (newest === read) {
        newest = null;
        show(next);
        // An answer from before the newest read (a code typed since, a sign-out) never covers it: wait for that one.
      } else await newest;
    });
    newest = read;
    return read;
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (!started) {
        started = true;
        void refresh();
      }
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => value,
    initial: () => initial,
    refresh,
    /** The read on its way, or null. */
    reading: () => newest,
    /** Back to the start: whoever asks next reads anew, and a read still on its way is not shown. */
    forget: () => {
      started = false;
      newest = null;
      show(initial);
    },
  } as const;
}

/** What a person is called: an answer may come without a name, and every screen takes its initials from one. */
export const named = (name: string | null | undefined, otherwise: string): string => (typeof name === "string" && name.trim() !== "" ? name : otherwise);

interface TeamRow {
  id: string;
  email: string;
  name?: string | null;
  role: Role;
  addedAt: string;
  mfa?: MfaStep;
  mfaSince?: string | null;
}

/**
 * The stores that read and forget together with the team (live-customers.ts puts itself in). `opening`: it is the gate that
 * asks, and whatever screen stands behind it opened with it.
 */
const together: { refresh: (opening: boolean) => Promise<void>; forget: () => void }[] = [];
const readAll = (opening: boolean) => Promise.all(together.map((store) => store.refresh(opening)));
export function withTeam<T extends (typeof together)[number]>(store: T): T {
  together.push(store);
  return store;
}

/** A sign-out anywhere in this tab ends what was read: the next session starts from what the database says then. */
let watching = false;
function forgetOnSignOut() {
  if (watching) return;
  watching = true;
  accountStore.subscribe(() => {
    if (accountStore.getSnapshot().status === "signedOut") forgetLive();
  });
}

/**
 * What a read of the team knows about itself. One object for each read: an older one still on its way (the person before,
 * on a line that went dead) notes its own end there, and never in the newest one's.
 */
interface Reading {
  /** Whose session it reads with; undefined until it has looked. */
  account: string | null | undefined;
  /** It waited its whole time for an answer: nobody waits as long again without a word. */
  waited: boolean;
}
let latest: Reading = { account: undefined, waited: false };

const team = withTeam(liveStore<LiveTeam>({ status: "loading" }, async (shown) => {
  forgetOnSignOut();
  const reading: Reading = { account: undefined, waited: false };
  latest = reading;
  const noteWait = (error: unknown) => {
    reading.waited = error === TOO_LATE;
  };
  let account: string | null | undefined;
  // The network was away for a moment, or the server failed: that says nothing about who is on the team. A member keeps
  // the screen they had, marked as old; whoever saw nothing yet is told that it failed. While the session itself cannot
  // be read (`account` undefined) it is still there: nobody signed out.
  const kept = (): LiveTeam => {
    if (shown.status !== "ready" || (account !== undefined && shown.account !== account)) return FAILED;
    return shown.old ? shown : { ...shown, membersFailed: true, old: true };
  };
  try {
    const supabase = browserSupabase();
    const { data: session, error: unread } = await inTime(supabase.auth.getSession());
    if (unread) return kept();
    account = session.session?.user.id ?? null;
    reading.account = account;
    const { data: meData, error } = await inTime(supabase.rpc("admin_me"));
    if (error) return kept();
    if (!meData) return { status: "none" };
    const me = fromJson<{ role: Role; email: string; permissions: Permission[] }>(meData);
    const mfa = readMfa(meData);
    if (mfa && !mfa.ok) {
      // Every team function but admin_me() refuses this session: ask nothing that could only fail.
      const self = { id: "", email: me.email, name: me.email, role: me.role, addedAt: "" };
      return { status: "ready", account, me: self, permissions: me.permissions, mfa, members: [], membersFailed: false };
    }
    // Who this is was answered: a list that does not come, not even too late, closes nothing.
    const list = await inTime(supabase.rpc("admin_team")).catch(noteWait);
    const rows = !list || list.error ? null : fromJson<TeamRow[] | null>(list.data ?? null);
    const members: LiveMember[] =
      rows?.map((member) => ({
        id: member.id,
        email: member.email,
        name: named(member.name, member.email),
        role: member.role,
        addedAt: member.addedAt,
        ...(member.mfa === undefined ? {} : { mfa: member.mfa, mfaSince: member.mfaSince ?? null }),
      })) ?? (shown.status === "ready" && shown.account === account ? shown.members : []);
    const self = members.find((member) => member.email === me.email);
    return {
      status: "ready",
      account,
      me: { id: self?.id ?? "", email: me.email, name: self?.name ?? me.email, role: me.role, addedAt: self?.addedAt ?? "" },
      permissions: me.permissions,
      mfa,
      members,
      membersFailed: rows === null,
    };
  } catch (error) {
    noteWait(error);
    return kept();
  }
}));

export function useLiveTeam(): LiveTeam {
  return useSyncExternalStore(team.subscribe, team.get, team.initial);
}

/** The store outside React: the gate asks after a refresh what it brought. */
export const liveTeam = (): LiveTeam => team.get();

/**
 * Reload what the console shows, after a change or by hand. False when nobody could say who this is: what was shown
 * stays then, marked as old.
 */
export async function refreshLive(): Promise<boolean> {
  await readAll(false);
  const now = team.get();
  return now.status === "ready" ? !now.old : now.status !== "failed";
}

/**
 * The team for this account (the console's gate): a read on its way counts when it brings this account's whole team, so a first
 * opening asks once. Anything else is asked for once more: an answer "not on the team" or a failure may belong to the person
 * before, and a list that did not come gets its second chance. A read known to be for somebody else is not waited for, and so
 * never shown. Nobody asks for an account that signed out while the read was on its way, nor again after an answer that never
 * came: that is said, with "Neu laden".
 */
export async function readTeamFor(account: string): Promise<void> {
  const under = team.reading();
  if (under && (latest.account === undefined || latest.account === account)) {
    await under;
    const now = accountStore.getSnapshot();
    if (now.status === "signedOut" || (now.status === "signedIn" && now.account.id !== account)) return;
    if (latest.waited) return;
    const shown = team.get();
    // `membersFailed` is also what a team from before says of itself (`old`).
    if (shown.status === "ready" && shown.account === account && !shown.membersFailed) return;
  }
  await readAll(true);
}

/** Back to nothing read: team, customers and second step of the session that ended. */
function forgetLive(): void {
  for (const store of together) store.forget();
}

/** Whether this account is on the team (shows the way into the console in the account menu). */
export const useOnTeam: (email: string) => boolean = supabaseEnabled
  ? () => useLiveTeam().status === "ready"
  : (email) => useAdminDb()?.members.some((member) => member.email === email) ?? false;
