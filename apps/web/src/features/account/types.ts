import type { Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

import type { ReferralOverview, VerificationResult } from "@/features/referrals/types";

import type { SignedOutOthers } from "./sign-out-others";

/**
 * The account contract the whole app talks to. Today it is backed by the browser (demo mode,
 * `local-store.ts`); in Phase 1 a Supabase implementation (Auth + Postgres, EU region) replaces it
 * without touching a single screen: same methods, same snapshot shape.
 */

export interface Account {
  id: string;
  email: string;
  username: string;
  createdAt: string;
}

/** Legal notice (DE: § 5 DDG "Impressum"), linked from the page footer. */
export interface Legal {
  name: string;
  address: string;
  email: string;
  phone: string;
}

/** Everything a creator owns besides the login: the page, its look and settings. */
export interface Site {
  page: Page;
  theme: CreatorThemeConfig;
  legal: Legal;
  /** Finished (or skipped) the welcome flow. */
  onboarded: boolean;
  /** What the page is for (TikTok, shop, writer …), chosen in the welcome flow; picks templates and tips. */
  kind?: string | undefined;
  /** Set when the Linkyo team prepared this page before sign-up; `seen` once the welcome is dismissed. */
  prepared?: { at: string; seen?: boolean } | undefined;
  updatedAt: string;
  /**
   * Present while manual publishing is on (ADR 0098). Only `publish()`, `setManualPublishing()` and a release
   * refresh change it: `updateSite` keeps it whatever its callback returns (re-attached after the no-op check).
   */
  release?: Release | undefined;
}

/**
 * What visitors see while manual publishing is on (ADR 0098), taken when it was switched on or last published. The
 * code calls it a release, never a draft: the editor's working copy is `Site.page`/`Site.theme`.
 */
export interface Release {
  /** The page as published, without the live settings (`profile.visibility`, `profile.mediaKit`). */
  page: Page;
  theme: CreatorThemeConfig;
  /** ISO time of the last publish (or of switching on). */
  publishedAt: string;
}

/** Why publishing, or switching manual publishing on or off, did not happen (ADR 0098). */
export type PublishError =
  /** The page changed elsewhere (another tab, the iPhone app): the newer version is loaded and nothing was published. */
  | "stale"
  /** Manual publishing is off (switched off elsewhere): there is nothing to publish. */
  | "notManual"
  /** The account has not finished the welcome flow yet. */
  | "notReady"
  /** The team suspended the account. */
  | "suspended"
  | "tooManyRequests"
  /** This build or this database does not have manual publishing (yet): the controls hide for the session. */
  | "unavailable"
  /** The server could not be reached or answered with an error: trying again may help. */
  | "serverError";

/** `publishedAt` is the release's time after a start or a publish, and null after switching off. */
export type PublishResult = { ok: true; publishedAt: string | null } | { ok: false; error: PublishError };

export interface DeviceInfo {
  type: "mobile" | "tablet" | "desktop";
  os: string;
  browser: string;
}

/**
 * One sign-in (or failed attempt) to an account, kept 30 days for account security only: the
 * owner sees it under Settings, the team uses it against account takeover and abuse.
 */
export interface LoginEvent {
  id: string;
  at: string;
  /** The full address, dropped after 30 days. */
  ip: string;
  country?: string | undefined;
  city?: string | undefined;
  device: DeviceInfo;
  /** A random id this browser keeps for the site (not a fingerprint): "known device" checks. */
  deviceId: string;
  /** Hash of browser, system, language, time zone and screen: tells devices apart when the id is gone. */
  signature?: string | undefined;
  /** Real accounts, team view: the session this sign-in opened is still open (device signed in). */
  active?: boolean | undefined;
  result: "success" | "failed";
}

/** Where a sign-in comes from, filled in by the browser and the server (IP, rough location). */
export type LoginContext = Omit<LoginEvent, "id" | "at" | "result">;

export type AccountSnapshot =
  /**
   * Real accounts: `failed` when somebody is signed in and their account or their page could not be read. Nobody is
   * signed out for that and no page is written; the gates offer to read again (`reload()`).
   */
  | { status: "loading"; failed?: true | undefined }
  | { status: "signedOut" }
  | {
      status: "signedIn";
      account: Account;
      site: Site;
      /** Real accounts: whether the last change reached the server ("error": it will retry). */
      sync?: "saving" | "saved" | "error" | undefined;
      /**
       * Real accounts: why the last save failed for good, so no retry helps ("tooLarge": the page is
       * over the database's size limit). The next change tries again.
       */
      syncError?: "tooLarge" | undefined;
      /** Real accounts, with `sync: "error"`: whether a failed save may have reached the server all the same (its answer got lost). */
      mayHaveArrived?: boolean | undefined;
      /**
       * Real accounts: the page's version on the server (the row's `updated_at`) as it was read or
       * last saved here. A save writes only over this version (ADR 0088).
       */
      baseUpdatedAt?: string | undefined;
      /** How often the page was replaced from where it is kept (`reload()`, a refused save): the editor starts over from it. */
      revision?: number | undefined;
      /** Real accounts: how many saves were refused because the page had changed elsewhere (another tab, the iPhone app). */
      conflicts?: number | undefined;
      /**
       * Real accounts: "unavailable" when this database has no manual publishing yet (ADR 0098: the published copy
       * could not be read, or the publish route answered so). Every publishing control hides for the session.
       */
      publishing?: "unavailable" | undefined;
    };

export type AuthError =
  | "invalidEmail"
  | "invalidUsername"
  | "reservedUsername"
  | "usernameTaken"
  | "emailTaken"
  /** The 6-digit code does not match the one we sent. */
  | "invalidCode"
  /** Real accounts: the e-mail and password do not match an account with a password. */
  | "wrongPassword"
  /** The code is older than 10 minutes, was used, or was guessed wrong too often: ask for a new one. */
  | "codeExpired"
  | "notFound"
  | "storageFull"
  | "unavailable"
  | "inviteMismatch"
  | "reservedForCreator"
  /** Real accounts: the team suspended the account. */
  | "suspended"
  /** Too many codes or wrong codes in a short time (guessing), or emails sent too quickly. */
  | "tooManyAttempts"
  /** Real accounts: sign-ins from this address are blocked. */
  | "blocked"
  /** Real accounts: the server could not be reached or answered with an error. */
  | "serverError"
  /** Real accounts: the emailed code was right and is used up, and what comes after it failed: it takes a new code. */
  | "codeSpent"
  /** Real accounts: a link from one of our emails expired or was used already. */
  | "linkExpired"
  /** Real accounts, team members with a second step (H2.1): the code of their app comes first. */
  | "secondStepFirst";

/**
 * `pending: "confirmEmail"`: done, but it counts only after the link we emailed is opened.
 * `pending: "code"`: a 6-digit code is on its way (the demo, which sends no email, returns it as
 * `demoCode` so it can be shown on screen).
 */
export type Result =
  /** `held`: the server's word that this request made the sign-up (real accounts; `SignUpInput.earlier` hands it back). */
  | { ok: true; pending?: "confirmEmail" | "code" | undefined; demoCode?: string | undefined; held?: string | undefined }
  | { ok: false; error: AuthError };

export type UsernameStatus = "ok" | Extract<AuthError, "invalidUsername" | "reservedUsername" | "usernameTaken">;

/** What is known about an address: an answer, or "unknown" where nobody could say (no connection, past the limit; ADR 0130). */
export type KnownUsername = UsernameStatus | "unknown";

/** A new account's page: the address they chose and how it starts. */
export interface SignUpInput {
  username: string;
  /** A page the Linkyo team prepared for this email: the account starts with it, ready. */
  prepared?: { page: Page; theme: CreatorThemeConfig } | undefined;
  /** The invite from a prepared page's link (real accounts: the server looks the page up again). */
  invite?: string | undefined;
  /**
   * Came from an example page (e.g. for journalists) or the homepage playground: start with that
   * kind and look, and the name typed there.
   */
  start?: { kind: string; theme: CreatorThemeConfig; displayName?: string | undefined } | undefined;
  /** An invite-link code (`/i/<code>` → `?ref=`): who invited this new account. Not the team's prepared-page `invite`. */
  ref?: string | undefined;
  /** What this form asked with before for the same page address: with the word it got, the address moves to an e-mail address put right. */
  earlier?: { email: string; held: string } | undefined;
}

/**
 * Signing in without a password: an email gets a 6-digit code (and a one-click link). Someone new
 * also sends `signUp` with the page they want; someone coming back sends only the email.
 */
export interface CodeRequest {
  email: string;
  locale: Page["profile"]["locale"];
  signUp?: SignUpInput | undefined;
}

export interface AccountStore {
  /** `true` when data lives only in this browser (shown to the user everywhere it matters). */
  readonly demo: boolean;
  subscribe(listener: () => void): () => void;
  getSnapshot(): AccountSnapshot;
  getServerSnapshot(): AccountSnapshot;

  /**
   * Sends a 6-digit code (valid 10 minutes) to the email. The answer is the same whether or not the
   * address has an account (no account enumeration); a sign-up checks the page address first.
   */
  requestCode(input: CodeRequest): Promise<Result>;
  /** Signs in with the code. Someone new gets their account and first page here. */
  verifyCode(input: CodeRequest & { code: string }): Promise<Result>;
  /** Real accounts only: signs in an account that has a password (the team). The demo has none. */
  signInWithPassword(input: { email: string; password: string }): Promise<Result>;
  /**
   * Sends what waits, the change of the last moment included, and says within a few seconds whether all of it is on the
   * server: whoever ends the session asks the person first where it is not (features/app/log-out.tsx).
   */
  storedInTime(): Promise<boolean>;
  /**
   * Ends the session in this browser within seconds, whatever the line does. What waits is saved first, for as long as
   * `storedInTime` takes; with `giveUp` (the person was asked) nobody waits for it again. With `over` it only closes what
   * `signOutOthers` found over (`sessionGone`), and nothing where somebody has signed in in this browser since.
   */
  logOut(options?: { giveUp?: boolean; over?: boolean }): void;
  /** Ends every other session of this account; this device stays signed in. Real accounts only. */
  signOutOthers(): Promise<SignedOutOthers>;
  /** Real accounts confirm the new address by email first (`pending: "confirmEmail"`). */
  changeEmail(email: string): Promise<Result>;
  changeUsername(username: string): Promise<Result>;
  /** Whether an address is free, as far as can be known now; the server decides when it is taken into use. */
  usernameStatus(username: string): Promise<KnownUsername>;

  /** Applies at once; real accounts save in the background (see `syncState`). */
  updateSite(update: (site: Site) => Site): Result;
  /**
   * Saves what is waiting now and answers the page's version on the server (`updatedAt`, null when
   * signed out or not known yet: callers wait until the status leaves "loading", as the iPhone app's
   * bridge does; the demo answers its own). Rejects when the change could not be saved. A save refused
   * because the page changed elsewhere loads the newer version first and answers that one.
   */
  flush(): Promise<{ updatedAt: string | null }>;
  /**
   * Reads the page again from where it is kept (after the iPhone app changed it) and starts the editor
   * over from it. Saves what is waiting first; rejects when that fails, so nothing is dropped silently.
   */
  reload(): Promise<void>;
  /**
   * What is on screen is what the next visitor gets: saves what is waiting and tells the server at once, where typing
   * waits for a quiet moment (`./visitor-news.ts`). Before the way to the public page is shown. Never rejects and takes a
   * few seconds at most: a page that could not be saved or told yet is told later. The demo has no public page.
   */
  refreshPublic(): Promise<void>;
  /** The account's sign-ins and failed attempts of the last 30 days, newest first. */
  signIns(): Promise<LoginEvent[]>;
  exportData(): Promise<string>;
  deleteAccount(): Promise<Result>;

  /** The signed-in account's invite program (code, counted invites, rewards); null when signed out. */
  referrals(): Promise<ReferralOverview | null>;
  /** Asks the team for the verification review that counted invites unlocked. */
  requestVerification(input: { links: string[]; note?: string | undefined }): Promise<VerificationResult>;
  /** For the sign-up page: the inviter's public page name (`name: null` if not shown), or null for an unknown code. */
  referralInviter(code: string): Promise<{ name: string | null } | null>;

  // ── Manual publishing (ADR 0098) ──
  /**
   * Manual publishing on (visitors keep the page as it is saved now) or off (the saved page is public again). Saves
   * what is waiting first. "stale" when switching off met a newer version from elsewhere while saving (it is loaded,
   * nothing changes); "notReady" before the welcome flow is finished.
   */
  setManualPublishing(on: boolean): Promise<PublishResult>;
  /**
   * Makes the saved page the one visitors see (manual publishing only). Saves what is waiting first. "stale" when
   * that save met a newer version from elsewhere, or when the page changed elsewhere before the publish arrived: the
   * newer version is loaded and nothing is published. A version that moved only by this tab's own late save or by the
   * server (badge, address) is published after one retry.
   */
  publish(): Promise<PublishResult>;
  /**
   * Reads the published copy again (another tab or device may have published or switched). Real accounts only, at
   * most every 30 s unless `force`; the demo keeps it with the site, so there it does nothing.
   */
  refreshRelease(options?: { force?: boolean }): Promise<void>;
}
