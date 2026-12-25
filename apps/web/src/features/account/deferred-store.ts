"use client";

import type { ReferralOverview, VerificationResult } from "@/features/referrals/types";
import { browserSupabase, loadBrowserSupabase } from "@/lib/supabase/browser";
import { hasSessionCookie } from "@/lib/supabase/session-cookie";

import { askInviter, codeBody, postAuth } from "./auth-requests";
import { browserDevice } from "./login-context";
import type { SignedOutOthers } from "./sign-out-others";
import type { AccountSnapshot, AccountStore, CodeRequest, KnownUsername, LoginEvent, PublishResult, Result, Site } from "./types";
import { checkUsername } from "./username-check";

const LOADING: AccountSnapshot = { status: "loading" };
const SIGNED_OUT: AccountSnapshot = { status: "signedOut" };

/**
 * Real accounts (ADR 0030), loaded when the account is first asked for: the store that talks to
 * Supabase and Supabase's client come in chunks of their own, so a demo build carries neither and a
 * page that never asks for the account loads neither (ADR 0008). Who holds no session cookie is signed
 * out, and nothing is loaded to find that out (ADR 0137): sign-up and login ask our server for a code
 * without either, and load both for the step that opens a session. With the cookie the account is
 * "loading" until both are here, exactly as while the first session check runs; then this store hands
 * every call to the real one (`./supabase-store.ts`) and passes its changes on.
 */
export class DeferredAccountStore implements AccountStore {
  readonly demo = false;
  private real: AccountStore | null = null;
  private loading: Promise<AccountStore> | null = null;
  private readonly listeners = new Set<() => void>();
  /** No session cookie: nobody is signed in. Only ever read while the real store is not here. */
  private absent = false;
  private watching = false;

  private load(): Promise<AccountStore> {
    this.loading ??= Promise.all([import("./supabase-store"), loadBrowserSupabase()]).then(([{ SupabaseAccountStore }]) => {
      const real = new SupabaseAccountStore(browserSupabase, browserDevice);
      this.real = real;
      real.subscribe(() => this.notify());
      this.notify();
      return real;
    });
    // A failed load (offline) may be tried again by the next caller.
    this.loading.catch(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  /** Looks for the cookie again whenever the page is shown: a sign-in in another tab, a link from an e-mail. */
  private readonly look = () => {
    if (this.real || this.loading) return;
    const absent = !hasSessionCookie();
    if (!absent) this.warm();
    if (absent === this.absent) return;
    this.absent = absent;
    this.notify();
  };

  /** Starts loading ahead of a step that needs the real store: nobody waits for it here, and a failure is tried again. */
  warm = (): void => {
    void this.load().catch(() => undefined);
  };

  // Arrow properties: React calls these detached.
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (typeof window !== "undefined") {
      if (!this.watching) {
        this.watching = true;
        document.addEventListener("visibilitychange", this.look);
        window.addEventListener("focus", this.look);
        window.addEventListener("pageshow", this.look);
      }
      this.look();
    }
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AccountSnapshot => this.real?.getSnapshot() ?? (this.absent ? SIGNED_OUT : LOADING);
  getServerSnapshot = (): AccountSnapshot => LOADING;

  /** Our route sends a code and never a session, so asking for one needs no library; the code itself will. */
  requestCode = async (input: CodeRequest): Promise<Result> => {
    if (this.real) return this.real.requestCode(input);
    const answer = await postAuth("/api/auth/code", codeBody(input), browserDevice);
    if (answer.ok) this.warm();
    return answer;
  };
  verifyCode = (input: CodeRequest & { code: string }): Promise<Result> => this.signIn((real) => real.verifyCode(input));
  signInWithPassword = (input: { email: string; password: string }): Promise<Result> => this.signIn((real) => real.signInWithPassword(input));
  /** The library may not load on a bad line: the form then says so, and its button works again. */
  private async signIn(ask: (real: AccountStore) => Promise<Result>): Promise<Result> {
    let real: AccountStore;
    try {
      real = await this.load();
    } catch {
      return { ok: false, error: "serverError" };
    }
    return ask(real);
  }
  // Nothing is waiting before the real store is here.
  storedInTime = (): Promise<boolean> => this.real?.storedInTime() ?? Promise.resolve(true);
  logOut = (options?: { giveUp?: boolean }): void => {
    void this.load().then((real) => real.logOut(options));
  };
  // A screen that asks something stands on the real store.
  stay = (): (() => void) => this.real?.stay() ?? (() => undefined);
  signOutOthers = async (): Promise<SignedOutOthers> => {
    try {
      return await (await this.load()).signOutOthers();
    } catch {
      // The library may not load on a bad line; the button must not stay busy for that.
      return { ok: false, error: "serverError" };
    }
  };
  changeEmail = async (email: string): Promise<Result> => (await this.load()).changeEmail(email);
  changeUsername = async (username: string): Promise<Result> => (await this.load()).changeUsername(username);
  usernameStatus = (username: string): Promise<KnownUsername> => checkUsername(username);
  // Only a signed-in account changes its page, and there is none before the real store is here.
  updateSite = (update: (site: Site) => Site): Result => (this.real ? this.real.updateSite(update) : { ok: false, error: "notFound" });
  flush = async (): Promise<{ updatedAt: string | null }> => (await this.load()).flush();
  reload = async (): Promise<void> => (await this.load()).reload();
  // Nothing is waiting before the real store is here.
  refreshPublic = (): Promise<void> => this.real?.refreshPublic() ?? Promise.resolve();
  signIns = async (): Promise<LoginEvent[]> => (await this.load()).signIns();
  exportData = async (): Promise<string> => (await this.load()).exportData();
  deleteAccount = async (): Promise<Result> => (await this.load()).deleteAccount();
  referrals = async (): Promise<ReferralOverview | null> => (await this.load()).referrals();
  requestVerification = async (input: { links: string[]; note?: string | undefined }): Promise<VerificationResult> => (await this.load()).requestVerification(input);
  referralInviter = (code: string): Promise<{ name: string | null } | null> => askInviter(code);
  setManualPublishing = async (on: boolean): Promise<PublishResult> => (await this.load()).setManualPublishing(on);
  publish = async (): Promise<PublishResult> => (await this.load()).publish();
  refreshRelease = async (options?: { force?: boolean }): Promise<void> => (await this.load()).refreshRelease(options);
}
