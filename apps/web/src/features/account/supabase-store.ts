"use client";

import type { Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import type { Session, SupabaseClient } from "@supabase/supabase-js";

import { mediaDepsFor, uploadDataUrl } from "@/features/app/media-upload";
import { askAgain } from "@/features/admin/mfa/skip";
import { tellServer } from "@/features/creator/refresh";
import { FAN_LIST_CAP } from "@/features/fans/limits";
import { type PublishAction, postPublishing } from "@/features/publishing/client";
import { releaseCopy } from "@/features/publishing/release";
import type { ReferralOverview, VerificationResult } from "@/features/referrals/types";
import { canonical } from "@/lib/canonical-json";
import { bookingsEnabled, manualPublishingEnabled } from "@/lib/flags";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import type { Database, Tables } from "@/lib/supabase/database.types";
import { dropSession } from "@/lib/supabase/drop-session";
import { fromJson, toJson } from "@/lib/supabase/json";
import { missingInDatabase } from "@/lib/supabase/missing";
import { hasSessionCookie } from "@/lib/supabase/session-cookie";

import { askInviter, codeBody, type DeviceContext, postAuth, type ServerResult } from "./auth-requests";
import { hasDataUrls, migrateDataUrls, replaceSources } from "./media-migrate";
import { handOverPendingEdits } from "./pending-edits";
import { endOtherSessions, type SignedOutOthers } from "./sign-out-others";
import { starterSite } from "./site-builders";
import type {
  Account,
  AccountSnapshot,
  AccountStore,
  AuthError,
  CodeRequest,
  DeviceInfo,
  KnownUsername,
  Legal,
  LoginEvent,
  PublishError,
  PublishResult,
  Release,
  Result,
  Site,
} from "./types";
import { normalizeEmail, normalizeUsername } from "./username";
import { checkUsername } from "./username-check";
import { VisitorNews, visitorsGet } from "./visitor-news";

/**
 * Real accounts (Supabase Auth + Postgres in Frankfurt, ADR 0030). Same contract as the demo store,
 * so no screen changes:
 * - Sign-up and sign-in go through our server routes (/api/auth/*), which check blocked addresses
 *   and suspended accounts and write the security log; the browser then adopts the session.
 * - The page is edited in memory and saved in the background (debounced, retried on failure).
 * - Everything else talks to Postgres directly with the publishable key, inside row-level security.
 * - Manual publishing (ADR 0098): the published copy (`site_releases`) is read with the row and changed only through
 *   POST /api/account/publish; a publish never puts up a version the creator has not seen (`publish`).
 * - What this tab saved and visitors can see, the server is told (`news`, ./visitor-news.ts).
 */

type SiteRow = Tables<"sites">;
type ReleaseRow = Pick<Tables<"site_releases">, "page" | "theme" | "published_at">;
/** A read of the row: `release` when it embedded the published copy (null: there is none), no key when it did not. */
type SiteRead = SiteRow & { release?: ReleaseRow | ReleaseRow[] | null };
type SignInRow = Pick<Tables<"sign_ins">, "id" | "at" | "result" | "ip" | "country" | "city" | "device" | "device_id" | "signature">;
type Client = SupabaseClient<Database>;

const LOADING: AccountSnapshot = { status: "loading" };
/** One object, so that a second failure is no change. */
const UNREAD: AccountSnapshot = { status: "loading", failed: true };
const SIGNED_OUT: AccountSnapshot = { status: "signedOut" };
const SAVE_DELAY = 400;
/** Requests with `keepalive` (the only kind that survives closing the tab) may carry at most 64 KB. */
const KEEPALIVE_LIMIT = 60_000;
const RETRY_DELAYS = [2_000, 5_000, 15_000, 30_000];
/** The published copy as `sites` embeds it: one-to-one through site_releases_profile_id_fkey, null without one. */
const RELEASE_EMBED = "release:site_releases(page, theme, published_at)";
type EmbeddedColumns = "*, release:site_releases(page, theme, published_at)";
/**
 * The columns of the four reads of the row (`load`, `adoptServerVersion`, `readRow`, `reload`): with the published copy
 * while this build has manual publishing. The insert in `load` keeps "*": a new row has no published copy.
 */
const SITE_SELECT = manualPublishingEnabled ? ("*, release:site_releases(page, theme, published_at)" as const) : ("*" as const);
type SiteColumns = EmbeddedColumns | "*";
/** Focus and a tab coming back read the published copy again at most this often (`refreshRelease`), unless forced. */
export const RELEASE_REFRESH = 30_000;
/**
 * How long a hidden tab waits for a save on its way, or the read-back of one whose answer was lost,
 * before it sends what is left anyway (with the exact guard): a phone may freeze the page soon after.
 */
export const HIDDEN_WAIT = 3_000;
/**
 * How long a hidden tab's read-backs of the row may take (`readRow` with `quick`): one attempt, no
 * retries. postgrest-js tries a failed read again after 1, 2 and 4 s; a hidden tab waiting on that would
 * send its keepalive only when `HIDDEN_WAIT` is over, so a phone that ends the page within those 3 s lost
 * the change. A tab on screen reads as every read does (a slow network must not fail its read-backs).
 */
export const READ_BACK_LIMIT = 1_500;
/** The way to the page, and signing out, wait this long at most for the server to hear of what was saved. */
export const NEWS_LIMIT = 4_000;
/** Logging out waits this long at most for what is not saved yet (`storedInTime`), as the team's prepared pages do. */
export const STORED_LIMIT = 5_000;
/** Supabase renews a token that has run out before its sign-out lets go of the session; on a dead line that never ends. */
const END_LIMIT = 3_000;

const AUTH_ERRORS = new Set<string>(["invalidUsername", "reservedUsername", "usernameTaken"]);

type VerificationError = Extract<VerificationResult, { ok: false }>["error"];
/** What request_verification() answers besides 'ok' (anything else counts as a server error). */
const VERIFICATION_ERRORS: readonly VerificationError[] = ["invalidLinks", "alreadyOpen", "tooSoon", "notUnlocked", "alreadyVerified", "unavailable"];
const verificationError = (answer: string): VerificationError => VERIFICATION_ERRORS.find((known) => known === answer) ?? "serverError";
const emptyLegal: Legal = { name: "", address: "", email: "", phone: "" };

/** The published copy an embed carries (PostgREST answers a one-to-one embed as an object; an array is read alike). */
function releaseFrom(embedded: ReleaseRow | ReleaseRow[] | null | undefined): Release | undefined {
  const row = Array.isArray(embedded) ? embedded[0] : embedded;
  return row ? { page: fromJson<Page>(row.page), theme: fromJson<CreatorThemeConfig>(row.theme), publishedAt: row.published_at } : undefined;
}

/**
 * The site a read of the row describes. A read that embedded the published copy says what is published now (null:
 * nothing); one without the embed (the insert, a database without `site_releases`) knows nothing about it, so
 * `previous` stays. Exported for its tests.
 */
export function fromRow(row: SiteRead, previous?: Release): Site {
  const prepared = fromJson<Site["prepared"] | null>(row.prepared);
  const release = "release" in row ? releaseFrom(row.release) : previous;
  return {
    page: fromJson<Page>(row.page),
    theme: fromJson<CreatorThemeConfig>(row.theme),
    legal: { ...emptyLegal, ...fromJson<Partial<Legal>>(row.legal) },
    onboarded: row.onboarded,
    ...(row.kind ? { kind: row.kind } : {}),
    ...(prepared ? { prepared } : {}),
    updatedAt: row.updated_at,
    ...(release ? { release } : {}),
  };
}

/** `site` with `release` as its published copy (none when undefined: the key is left out). */
function withRelease(site: Site, release: Release | undefined): Site {
  const { release: _replaced, ...rest } = site;
  return release ? { ...rest, release } : rest;
}

/** A published copy's content, whatever the key order (Postgres hands `jsonb` back in its own). */
const releaseContent = (release: Release) => canonical({ page: release.page, theme: release.theme });

/**
 * Two copies of the published copy are the same: the same publish (every start and publish stamps a new time, to the
 * microsecond, as Postgres writes it both in the embed and in the route's answer) with the same content. The time
 * alone is not enough: a start is idempotent on the server and answers the time of a release that already existed
 * (another tab or device switched on first, or a retried start), while this tab took its own saved page as the
 * content (`setManualPublishing`); a read that answers the server's copy must replace it.
 */
function sameRelease(a: Release | undefined, b: Release | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return a.publishedAt === b.publishedAt && releaseContent(a) === releaseContent(b);
}

const fail = (error: PublishError): PublishResult => ({ ok: false, error });

/**
 * A read of the account's row with `columns`. Typed as the embedded read: a read without the embed answers the same
 * row without the `release` key, which `fromRow` tells apart from a null release.
 */
const siteQuery = (client: Client, id: string, columns: SiteColumns) =>
  client
    .from("sites")
    .select(columns as EmbeddedColumns)
    .eq("profile_id", id);

function toRow(site: Site) {
  return {
    kind: site.kind ?? null,
    onboarded: site.onboarded,
    theme: toJson(site.theme),
    page: toJson(site.page),
    legal: toJson(site.legal),
    prepared: site.prepared ? toJson(site.prepared) : null,
  };
}

/**
 * What a read for the data export answered: nothing where the database has no such table or function yet (a migration not
 * applied). Any other failure ends the export: a file would say "none" of what is there.
 */
function kept<T>({ data, error }: { data: T | null; error: { code?: string; message?: string } | null }): T | null {
  if (error && !missingInDatabase(error)) throw new Error("export: a part could not be read", { cause: error });
  return data;
}

function toLoginEvent(row: SignInRow): LoginEvent {
  const device = fromJson<Partial<DeviceInfo> | null>(row.device);
  return {
    id: row.id,
    at: row.at,
    result: row.result === "failed" ? "failed" : "success",
    ip: String(row.ip),
    ...(row.country ? { country: row.country } : {}),
    ...(row.city ? { city: row.city } : {}),
    device: { type: device?.type ?? "desktop", os: device?.os ?? "", browser: device?.browser ?? "" },
    deviceId: row.device_id,
    ...(row.signature ? { signature: row.signature } : {}),
  };
}

const origin = () => window.location.origin;
const localeOf = (site: Site | null) => site?.page.profile.locale ?? "de";

/** The database refused the page for its size (`sites.site_size`): retrying the same page cannot help. */
const tooLarge = (error: { code?: string; message?: string }) => error.code === "23514" && (error.message ?? "").includes("site_size");

type SiteContent = ReturnType<typeof toRow>;

/**
 * What a version of the page holds, without what the server owns: `sites_guard` writes the badge and
 * the address into every page, so a version that differs only there was not changed by anyone's edit
 * (an address change, the team's badge).
 */
export function contentKey(content: SiteContent): string {
  const page = content.page as Record<string, unknown>;
  const { username: _username, verified: _verified, ...profile } = (page.profile ?? {}) as Record<string, unknown>;
  return canonical({ ...content, page: { ...page, profile } });
}

/**
 * A short fingerprint of a content key: the writes that may have landed are remembered by this, never
 * as whole pages (there is no limit on how many). Two 32-bit hashes and the length: a foreign page that
 * matches one of them by chance (and would be overwritten as this tab's own) is not a practical risk.
 */
export function fingerprint(key: string): string {
  let a = 0x811c9dc5;
  let b = 0x2545f491;
  for (let i = 0; i < key.length; i += 1) {
    const code = key.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
    b ^= b >>> 13;
  }
  return `${key.length.toString(36)}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

/** What visitors get of a version of the row (`visitorsGet`). */
const shownOf = ({ page, theme, legal, onboarded }: SiteContent, release: Release | undefined) =>
  visitorsGet({ page: fromJson<Page>(page), theme: fromJson<CreatorThemeConfig>(theme), legal: fromJson<Legal>(legal), onboarded }, release);

/** `work`, or `limit` ms, whichever ends first: whether it was the work. */
async function within(limit: number, work: Promise<unknown>): Promise<boolean> {
  let timer = 0;
  const over = new Promise<boolean>((resolve) => {
    timer = window.setTimeout(() => resolve(false), limit);
  });
  const done = await Promise.race([work.then(() => true), over]);
  window.clearTimeout(timer);
  return done;
}

/** The page is not on screen (another tab, another app): its keepalive may be the last write it makes. */
const pageHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

/** The browser says it is offline: a write tried now never left this device. */
const offline = () => typeof navigator !== "undefined" && "onLine" in navigator && !navigator.onLine;

/**
 * A failed write may still have reached the database when no answer came at all (the connection
 * dropped, a timeout: PostgREST's client reports status 0) or the server failed (5xx). A 4xx answer
 * from PostgREST means it wrote nothing; neither did a write tried while the browser was offline.
 */
const mayHaveLanded = (sentOffline: boolean, status?: number) => !sentOffline && !(status !== undefined && status >= 400 && status < 500);

/**
 * Refused saves in a row that each turned out to be this tab's own (its write landed, the answer was
 * lost) are sent again at once this many times; after that the next one waits like a failed save.
 */
const MAX_REBASES = 3;
/** Saving everything before signing out (or `flush`) stops after this many rounds that each left a change waiting. */
const SETTLE_ROUNDS = 2 * MAX_REBASES + 2;

export class SupabaseAccountStore implements AccountStore {
  readonly demo = false;
  private snapshot: AccountSnapshot = LOADING;
  private readonly listeners = new Set<() => void>();
  private started = false;
  private loadedFor: string | null = null;
  private saveTimer: number | null = null;
  private saving: Promise<void> | null = null;
  private retries = 0;
  private dirty = false;
  private token: string | null = null;
  /** Pictures moved from data URLs to Storage in this session (data URL → address): never uploaded twice. */
  private readonly uploaded = new Map<string, string>();
  /**
   * The save guard (ADR 0088): the row's `updated_at` as it was read or last saved here. A
   * save writes only while the row still has it, so a stale copy never overwrites a newer page.
   */
  private base: string | null = null;
  /**
   * What the page held at `base`: a refused save that finds it, a write still on its way or one whose
   * answer never came, was this tab's own.
   */
  private baseContent: SiteContent | null = null;
  private readonly sending = new Set<SiteContent>();
  /**
   * Every write since the last confirmed version that may have reached the database without this tab
   * hearing back (fingerprint → its number, see `sent`). A refused save that finds one of them in the
   * row was this tab's own. Only a confirmed version (for the writes sent up to it), a rebase on this
   * tab's own version and a replaced page clear it.
   */
  private readonly landed = new Map<string, number>();
  /**
   * What a hidden tab waits for before its keepalive (`settled`): the writes on their way (a save from
   * its start, pictures included, until its answer; a keepalive until its answer) and the hidden tab's
   * own quick reads of the row (`readRow`). Not a slow read-back that started while the tab was on screen.
   */
  private readonly writing = new Set<Promise<unknown>>();
  private readonly quickReads = new Set<Promise<unknown>>();
  /**
   * A save of this tab's was refused (the row is no longer at `base`), and no read of the row has said
   * yet what it holds (`refused`: the read is on its way, or failed). The same save would be refused
   * again, so the next attempt reads the row instead of writing; a hidden tab reads it itself.
   */
  private refusalOpen = false;
  /**
   * The lost writes (`landed`) up to this number were resolved by a read of the row since: none of
   * them is in the row unseen. A hidden tab with one still open sends its keepalive with the closing
   * tab's guard (`saveWhenHidden`).
   */
  private lostResolved = 0;
  /** A hidden tab waiting for what is uncertain before it sends the rest (`saveWhenHidden`). */
  private hiddenWait: Promise<void> | null = null;
  private rebases = 0;
  /**
   * Writes are numbered as they are sent. Two of them can both land (a save on its way, then the
   * keepalive save after it), and their answers may come back in either order: the answer of one
   * sent before the newest confirmed one never moves the base back.
   */
  private sent = 0;
  private confirmedWrite = 0;
  /** The last save failed (network, server): `flush()` says so instead of answering an old version. */
  private failed = false;
  private revision = 0;
  private conflicts = 0;
  /**
   * This database has no published copies (ADR 0098): the embed answered PGRST200 (no `site_releases`), or the publish
   * route answered "unavailable". The row is read without the embed from then on, and the snapshot says
   * `publishing: "unavailable"`, so every publishing control hides: a build flag set before the migration reached the
   * database never locks anyone out of the dashboard. For the whole session (it is the database's, not an account's).
   */
  private releaseUnavailable = false;
  /** When the published copy was last read for the snapshot (`load`, `refreshRelease`): the 30 s throttle. */
  private releaseReadAt = 0;
  /** Counts the published copies this tab set itself (publish, switch): a refresh that started before keeps out. */
  private releaseSets = 0;
  /** Tells the server once something visitors can see is saved (`announce`); nothing without a session. */
  private readonly news = new VisitorNews((late) => (this.token === null ? Promise.resolve({ ok: false }) : tellServer(this.token, late ? { late } : {})));
  /** A write visitors would have noticed got no answer: it may have been public, whatever is saved after it. */
  private lostNews = false;
  /** Saved here since the published copy was last read, and held back from visitors as far as this tab knows. */
  private heldBack = false;

  /**
   * "Log out all other devices" is being asked, or has found this session gone: the end of the session does not close the
   * dashboard then (`gone` remembers it), so that the screen can say what happened first. `logOut` closes it.
   */
  private staying = false;
  private gone = false;
  /** How many sessions have ended in this tab. */
  private ends = 0;

  constructor(
    private readonly client: () => Client,
    private readonly device: DeviceContext,
  ) {}

  // Arrow properties: React calls these detached.
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.start();
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AccountSnapshot => this.snapshot;
  getServerSnapshot = (): AccountSnapshot => LOADING;

  private set(next: AccountSnapshot) {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  private leave() {
    this.gone = false;
    this.ends += 1;
    this.loadedFor = null;
    // Nothing of this session's saves may carry over to the next account signed in in this tab.
    this.resetSaves();
    this.set(SIGNED_OUT);
  }

  private start() {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    const supabase = this.client();
    supabase.auth.onAuthStateChange((event, session) => {
      this.token = session?.access_token ?? null;
      // Never await Supabase inside this callback (it holds the auth lock): continue right after.
      window.setTimeout(() => {
        if (event === "SIGNED_OUT" || !session) {
          if (this.staying) this.gone = true;
          else this.leave();
          return;
        }
        // Signed in again in another tab: nothing is over any more.
        const { gone } = this;
        this.staying = this.gone = false;
        // Somebody else this time: what the screens kept of the one before goes first, as with every log-out.
        if (gone && this.loadedFor !== session.user.id) this.leave();
        if (event === "USER_UPDATED" && this.snapshot.status === "signedIn") {
          this.set({ ...this.snapshot, account: { ...this.snapshot.account, email: session.user.email ?? this.snapshot.account.email } });
          return;
        }
        if (this.loadedFor !== session.user.id) void this.load(session);
      }, 0);
    });
    // Save what is pending when the tab is hidden (another tab, another app on a phone: the page keeps
    // running) or goes away (closing, reloading: no code runs after this). A tab coming back, or the window
    // getting focus, reads the published copy again: another tab or device may have published or switched
    // manual publishing meanwhile (`refreshRelease`, at most every 30 s).
    // The server hears what waits whenever the tab is hidden or back, another window takes over (a chat, where the
    // address is pasted next), or the line is back.
    window.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        this.saveWhenHidden();
        // A phone may freeze the page before that save is answered: the word leaves beside it.
        if (this.untold()) this.news.leave(true);
      } else void this.refreshRelease();
      void this.news.now();
    });
    window.addEventListener("blur", () => void this.news.now());
    window.addEventListener("online", () => void this.news.now());
    window.addEventListener("focus", () => {
      void this.refreshRelease();
    });
    window.addEventListener("pagehide", () => {
      this.saveOnExit(this.sending.size > 0 || this.lostOpen());
      this.news.leave(this.untold());
    });
  }

  /**
   * Forgets what one session's saves left behind: a change waiting, the retry timer, failures in a row,
   * the writes whose answers were lost, a hidden tab's wait and the version built on. Called when the
   * session ends and when another account takes this tab (signed out in Settings, then another sign-in
   * in the same document): the next account must not start with the last one's `dirty` and lost writes,
   * or its closing tab would send its own unchanged page with the loose guard over its app's write.
   * Late answers to the last account's writes are dropped by their own account checks.
   */
  private resetSaves() {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.dirty = false;
    this.failed = false;
    this.retries = 0;
    this.rebases = 0;
    this.landed.clear();
    this.sending.clear();
    this.lostResolved = this.sent;
    this.refusalOpen = false;
    this.hiddenWait = null;
    // A write that never got its answer (given up at a log-out) holds nobody else's up.
    this.saving = null;
    this.uploaded.clear();
    this.base = null;
    this.baseContent = null;
    this.news.forget();
    this.lostNews = this.heldBack = false;
  }

  private async load(session: Session): Promise<void> {
    const supabase = this.client();
    const id = session.user.id;
    this.loadedFor = id;
    // Another account than the one shown (or none yet): its saves' state is not this one's.
    const switching = this.snapshot.status !== "signedIn" || this.snapshot.account.id !== id;
    if (switching) this.resetSaves();
    const [profileResult, siteResult] = await Promise.all([
      supabase.from("profiles").select("id, username, locale, status, created_at").eq("id", id).maybeSingle(),
      this.readSite((columns) => siteQuery(supabase, id, columns).maybeSingle()),
    ]);
    // A failed read says nothing about the account, so nobody is signed out for it; only a session the database does not
    // accept (401) is over.
    if (profileResult.error && profileResult.status !== 401) {
      this.unread(id);
      return;
    }
    const profile = profileResult.data;
    if (profile?.status !== "active") {
      await supabase.auth.signOut({ scope: "local" });
      return;
    }
    // Nor does it say that there is no page: only an answer without a row makes a new one.
    if (siteResult.error) {
      this.unread(id);
      return;
    }
    let row: SiteRead | null = siteResult.data;
    if (!row) {
      // Accounts confirmed before their first page was written start with a blank one.
      const locale = profile.locale === "en" || profile.locale === "ar" ? profile.locale : "de";
      const starter = starterSite(profile.username, session.user.email ?? "", locale);
      const created = await supabase
        .from("sites")
        .insert({ profile_id: id, ...toRow(starter) })
        .select("*")
        .single();
      if (created.error) {
        this.unread(id);
        return;
      }
      row = created.data;
    }
    if (this.loadedFor !== id) return;
    // Late answers to the last account's writes may have run while this one loaded.
    if (switching) this.resetSaves();
    const account: Account = { id, email: session.user.email ?? "", username: profile.username, createdAt: profile.created_at };
    // A read that no longer carries the release (this tab published meanwhile, `readSite`) keeps the one shown.
    const shown = this.snapshot.status === "signedIn" && this.snapshot.account.id === id ? this.snapshot.site.release : undefined;
    const site = fromRow(row, shown);
    this.base = row.updated_at;
    this.baseContent = toRow(site);
    this.releaseReadAt = Date.now();
    this.set({
      status: "signedIn",
      account,
      site,
      sync: "saved",
      baseUpdatedAt: row.updated_at,
      revision: this.revision,
      conflicts: this.conflicts,
      ...(this.releaseUnavailable ? { publishing: "unavailable" as const } : {}),
    });
  }

  /** The account could not be read: the gates say so, and `reload()` or the next word from the session asks again. */
  private unread(id: string) {
    if (this.loadedFor !== id) return;
    this.loadedFor = null;
    this.set(UNREAD);
  }

  /**
   * One read of the row with the published copy embedded (`SITE_SELECT`). A database without `site_releases` answers
   * PostgREST's PGRST200 (no such relationship): the row is read again without the embed, and publishing is
   * unavailable for the session. `read` builds the whole query, so a retry asks exactly as the first attempt did.
   */
  private async readSite<T extends { data: SiteRead | null; error: { code?: string } | null }>(read: (columns: SiteColumns) => PromiseLike<T>): Promise<T> {
    const sets = this.releaseSets;
    const columns: SiteColumns = this.releaseUnavailable ? "*" : SITE_SELECT;
    const answer = await read(columns);
    if (columns === "*" || answer.error?.code !== "PGRST200") return this.withoutOlderRelease(answer, sets);
    this.publishingUnavailable();
    return await read("*");
  }

  /**
   * A read of the row that started before this tab published or switched (`releaseSets` moved while it was on its
   * way) may carry the published copy from before that: the row is then taken as one read without the embed, which
   * knows nothing about the release, so `fromRow` keeps the one held here (as `refreshRelease` drops such a read).
   */
  private withoutOlderRelease<T extends { data: SiteRead | null }>(answer: T, sets: number): T {
    const row = answer.data;
    if (this.releaseSets === sets || row === null || !("release" in row)) return answer;
    const { release: _older, ...rest } = row;
    return { ...answer, data: rest };
  }

  /** This database has no manual publishing (`releaseUnavailable`): the snapshot says so, and every control hides. */
  private publishingUnavailable() {
    if (this.releaseUnavailable) return;
    this.releaseUnavailable = true;
    const now = this.snapshot;
    if (now.status === "signedIn") this.set({ ...now, publishing: "unavailable" });
  }

  /** Takes over the session our server opened (after a correct code). */
  private async adopt(result: ServerResult): Promise<Result> {
    if (!result.ok) return result;
    if (result.session) {
      const { data, error } = await this.client().auth.setSession(result.session);
      if (error || !data.session) return { ok: false, error: "serverError" };
      await this.load(data.session);
    }
    return { ok: true, ...(result.pending ? { pending: result.pending } : {}), ...(result.held ? { held: result.held } : {}) };
  }

  /** "unknown" when nobody could say (no connection, past the limit): shown as nothing, decided on submit. */
  usernameStatus = (input: string): Promise<KnownUsername> => checkUsername(input);

  async requestCode(input: CodeRequest): Promise<Result> {
    return this.adopt(await postAuth("/api/auth/code", codeBody(input), this.device));
  }

  async verifyCode(input: CodeRequest & { code: string }): Promise<Result> {
    return this.adopt(await postAuth("/api/auth/verify", { ...codeBody(input), code: input.code }, this.device));
  }

  async signInWithPassword(input: { email: string; password: string }): Promise<Result> {
    return this.adopt(await postAuth("/api/auth/password", { email: input.email, password: input.password }, this.device));
  }

  storedInTime = async (): Promise<boolean> => {
    const { conflicts } = this;
    // The editor's change from the last moment (its autosave delay) first, then everything waiting is
    // saved, a refused save of this tab's own included.
    const settled = await within(STORED_LIMIT, Promise.allSettled([handOverPendingEdits(), this.settleSaves()]));
    // A newer page from elsewhere took the place of the one here: nothing waits, and the change is gone all the same.
    return settled && !this.dirty && !this.failed && conflicts === this.conflicts;
  };

  /** What cannot be saved in time goes with the session: whoever can ask about it first does (`storedInTime`), then gives it up. */
  logOut({ giveUp = false, over = false }: { giveUp?: boolean; over?: boolean } = {}): void {
    // Somebody has signed in here since: that session is not the one that was over.
    if (over && !this.staying) return;
    this.staying = false;
    const { ends } = this;
    void (giveUp ? Promise.resolve(false) : this.storedInTime())
      .then(async (stored) => {
        if (stored) await within(NEWS_LIMIT, this.news.now());
        // A save without an answer may reach the database all the same: the word leaves before the session ends and outlives
        // the page. Where that save got no answer, nobody waits for this one.
        else this.news.leave(this.untold());
      })
      .finally(() => void this.endSession(ends));
  }

  /** The session leaves this browser, whatever the line does. `ends`: when it ended meanwhile (a second press), the next one stays. */
  private async endSession(ends: number): Promise<void> {
    const { auth } = this.client();
    // The renewal first, by itself: a sign-out left waiting for it would end the session of whoever has signed in meanwhile.
    const renewed = await within(END_LIMIT, auth.getSession().catch(() => undefined));
    if (renewed && this.ends === ends) await within(END_LIMIT, auth.signOut({ scope: "local" }).catch(() => undefined));
    if (this.ends === ends && hasSessionCookie()) dropSession();
  }

  async signOutOthers(): Promise<SignedOutOthers> {
    this.staying = true;
    const done = await endOtherSessions(this.client().auth);
    if (done.ok || done.error !== "sessionGone") {
      this.staying = false;
      if (this.gone) this.leave();
    }
    return done;
  }

  async changeEmail(input: string): Promise<Result> {
    const email = normalizeEmail(input);
    const { error } = await this.client().auth.updateUser(
      { email },
      { emailRedirectTo: `${origin()}/api/auth/confirm?next=/${localeOf(this.currentSite())}/app/settings` },
    );
    if (!error) return { ok: true, pending: "confirmEmail" };
    if (error.code === "email_exists") return { ok: false, error: "emailTaken" };
    if (error.code === "validation_failed" || error.code === "email_address_invalid") return { ok: false, error: "invalidEmail" };
    // A team member with a second step (H2.1): Supabase changes the address only in a session raised by its code.
    if (error.code === "insufficient_aal") {
      // The answer sends them to the team area: a "later" said there before would leave it without a place for the code.
      askAgain();
      return { ok: false, error: "secondStepFirst" };
    }
    return { ok: false, error: error.status === 429 ? "tooManyAttempts" : "serverError" };
  }

  async changeUsername(input: string): Promise<Result> {
    const username = normalizeUsername(input);
    const { data, error } = await this.client().rpc("change_username", { candidate: username });
    if (error) return { ok: false, error: "serverError" };
    // Any other answer ("unavailable") means the account is suspended.
    if (data !== "ok") return { ok: false, error: AUTH_ERRORS.has(data) ? (data as AuthError) : "suspended" };
    if (this.snapshot.status === "signedIn") {
      const { account, site } = this.snapshot;
      this.set({
        ...this.snapshot,
        account: { ...account, username },
        site: { ...site, page: { ...site.page, profile: { ...site.page.profile, username } } },
      });
      // The address went into the page row too, as a new version of the same content.
      void this.adoptServerVersion(account.id);
    }
    return { ok: true };
  }

  /**
   * The server wrote the row without a change of this tab's (the address): when it still holds the
   * content this tab built on, its new version becomes the base. Otherwise the next save would be
   * refused, and a tab that closes right after a change (the keepalive save, with nothing left to
   * send it again) would lose it.
   */
  private async adoptServerVersion(id: string): Promise<void> {
    if (this.saving) await this.saving;
    const { data: row } = await this.readSite((columns) => siteQuery(this.client(), id, columns).maybeSingle());
    const now = this.snapshot;
    // A save that started meanwhile finds the new version itself (refused as this tab's own).
    if (!row || this.saving || now.status !== "signedIn" || now.account.id !== id || row.updated_at === this.base) return;
    const latest = toRow(fromRow(row));
    if (this.baseContent === null || contentKey(latest) !== contentKey(this.baseContent)) return;
    this.base = row.updated_at;
    this.baseContent = latest;
    this.set({ ...now, baseUpdatedAt: row.updated_at });
  }

  updateSite(update: (site: Site) => Site): Result {
    if (this.snapshot.status !== "signedIn") return { ok: false, error: "notFound" };
    const current = this.snapshot.site;
    const next = update(current);
    if (next === current) return { ok: true };
    this.dirty = true;
    // The published copy changes only by publishing (ADR 0098): whatever the callback did to it, the known one stays.
    const kept = next.release === current.release ? next : withRelease(next, current.release);
    // A change is a new attempt: a page that was too large may fit now.
    const { syncError: _previous, ...rest } = this.snapshot;
    this.set({ ...rest, site: { ...kept, updatedAt: new Date().toISOString() }, sync: "saving" });
    this.schedule(SAVE_DELAY);
    return { ok: true };
  }

  private currentSite(): Site | null {
    return this.snapshot.status === "signedIn" ? this.snapshot.site : null;
  }

  private schedule(delay: number) {
    // A hidden tab waiting (`saveWhenHidden`) sends nothing meanwhile: when the wait ends, what is left
    // goes as its keepalive, or as a normal save once the tab is back on screen.
    if (this.hiddenWait) return;
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.save();
    }, delay);
  }

  /**
   * Something this tab sent may have reached the database without the tab knowing its version yet: a
   * save still on its way, or one since the last confirmed version whose answer never came (`landed`,
   * also one a read has resolved since: a hidden tab waits for what is on its way either way); or a
   * refused save whose read-back has not decided yet (`refusalOpen`).
   */
  private uncertain(): boolean {
    return this.sending.size > 0 || this.landed.size > 0 || this.refusalOpen;
  }

  /**
   * The tab is hidden (a tab switch on a computer, another app on a phone). The page usually keeps
   * running, but a phone may freeze it and end it later without another event (iOS ending a suspended
   * app's web view sends no `pagehide`), so the keepalive sent here may be the last write it makes:
   * - nothing uncertain: what is pending goes at once, as a keepalive with the exact guard;
   * - a save on its way, a write whose answer was lost (`landed`), or a refused save not read back yet
   *   (`refusalOpen`): the tab waits for that to settle (at most `HIDDEN_WAIT`), and reads the row itself
   *   for a lost answer or the refusal (one attempt of at most `READ_BACK_LIMIT`, `readHidden`), so a
   *   write of its own that landed becomes the version it builds on. It does not wait for a slower
   *   read-back that started while it was on screen. Then it sends what is left with the exact guard
   *   against the version it knows, like any save. A refusal is a normal one: the row is read again, a
   *   page changed elsewhere wins and the toast shows when the tab is back. A refusal its read could not
   *   decide sends nothing (that keepalive would be refused for sure): the row is read again later.
   * - a lost answer still unresolved when the wait ends (the read failed or took too long): the row may
   *   hold this tab's own write, which an exact keepalive would never match, and nothing may run after
   *   it. So that keepalive takes the closing tab's rule (`updated_at >= base`, `saveOnExit`). A read
   *   that fails fails at once, so this keepalive goes right away; one that hangs, after `READ_BACK_LIMIT`.
   * The price (ADR 0088): a phone that freezes the page and ends it before a save on its way answers
   * (at most `HIDDEN_WAIT`), or before a hanging read is given up (`READ_BACK_LIMIT`), loses the edits
   * made since the last save that reached the database; in the last case, a write from elsewhere since
   * this tab last read or saved is overwritten instead of refused.
   */
  private saveWhenHidden() {
    // The editor's change from the last moment: its own listener may run after this one.
    void handOverPendingEdits();
    const snapshot = this.snapshot;
    // A refused save not read back yet carries a change too: the row does not hold it.
    if (!(this.dirty || this.refusalOpen) || snapshot.status !== "signedIn") return;
    if (!this.uncertain()) {
      this.saveOnExit(false);
      return;
    }
    if (this.hiddenWait) return;
    // Nothing goes out meanwhile; a save that lands or a refusal read back sets the version to build on.
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    // A lost answer or a refusal not read back yet: the row is read now (quickly), so a write of this
    // tab's that landed becomes the base, and a page changed elsewhere wins.
    if (this.lostOpen() || this.refusalOpen) this.readBack(this.readHidden(snapshot.account.id));
    const waiting: Promise<void> = this.settled(HIDDEN_WAIT).then(() => {
      // Signed out or another account meanwhile (`resetSaves`): this wait is over.
      if (this.hiddenWait !== waiting) return;
      this.hiddenWait = null;
      const now = this.snapshot;
      if (document.visibilityState !== "hidden") {
        // Back on screen: the normal save (it waits for one on its way).
        if (this.dirty && now.status === "signedIn") this.schedule(0);
        return;
      }
      // Still hidden: as a keepalive, which outlives a page the phone freezes (the closing tab's guard
      // while a lost answer is still open). A refusal no read has decided: the row is not at the base,
      // so an exact keepalive is refused for sure; the row is read again later instead.
      if (this.refusalOpen && !this.lostOpen()) {
        if (this.dirty && now.status === "signedIn" && this.saveTimer === null) this.retry(now);
        return;
      }
      this.saveOnExit(this.lostOpen());
    });
    this.hiddenWait = waiting;
  }

  /**
   * A hidden tab with an open lost answer, or a refused save not read back yet, reads the row itself,
   * quickly (`saveWhenHidden`). Holding one of this tab's own versions, the tab builds on it (no save
   * goes out here: the keepalive carries the rest). Holding a version from elsewhere after a refusal,
   * that page wins (as `refused` decides). Still at the version it built on, nothing of its lost writes
   * landed; holding a version from elsewhere, the exact guard is right too (a page changed elsewhere
   * wins). Either way the lost answers are resolved.
   */
  private async readHidden(id: string): Promise<void> {
    const base = this.base;
    const lost = this.lostUpTo();
    const { data: row, error } = await this.readRow(id, true);
    const now = this.snapshot;
    // Something moved meanwhile (a save confirmed, a refusal read back): that one decides.
    if (error || !row || now.status !== "signedIn" || now.account.id !== id || this.base !== base) return;
    const latest = toRow(fromRow(row));
    const key = contentKey(latest);
    if (row.updated_at !== base && this.isOwn(key)) {
      this.rebaseOwn(now, row, latest, key, false);
      return;
    }
    if (this.refusalOpen) {
      // A refused save: a page changed elsewhere wins, as `refused` decides. Still at the base, the
      // database turned the write down (a suspended account): the keepalive may try again.
      if (row.updated_at !== base) {
        this.replace(row, true);
        return;
      }
      this.refusalOpen = false;
    }
    // None of this tab's lost writes is in the row (still at the base, or a page from elsewhere, which
    // the exact keepalive then does not overwrite): they are resolved.
    this.resolveLost(lost);
  }

  /**
   * The row as it is now, for the guard's read-backs (`recheck`, `readHidden`, `refused`). A tab on
   * screen reads as every read does: postgrest-js tries a failed read again after 1, 2 and 4 s, and no
   * time limit cuts a slow answer off (a refused save on a slow network must still learn what the row
   * holds). A hidden tab (`quick`: `readHidden`, and every read-back that starts while the page is
   * hidden) reads once, for at most `READ_BACK_LIMIT` ms, without those retries: its keepalive waits for
   * this read (`quickReads`, `settled`) and may be the last write it makes. A failed read changes
   * nothing: the next save's guard, a refusal's next read, or the hidden tab's keepalive decides.
   */
  private async readRow(id: string, quick = pageHidden()) {
    // Both ways read the row with its published copy (`readSite`, which reads again without it on PGRST200).
    const query = {
      maybeSingle: () => this.readSite((columns) => siteQuery(this.client(), id, columns).maybeSingle()),
      /** One attempt, without postgrest-js's retries, ended by `signal`; one time limit for both reads of `readSite`. */
      once: (signal: AbortSignal) => this.readSite((columns) => siteQuery(this.client(), id, columns).retry(false).abortSignal(signal).maybeSingle()),
    };
    if (!quick) return await query.maybeSingle();
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      controller.abort();
    }, READ_BACK_LIMIT);
    const read = (async () => {
      try {
        return await query.once(controller.signal);
      } finally {
        window.clearTimeout(timer);
      }
    })();
    this.hold(this.quickReads, read);
    return await read;
  }

  /** Keeps `work` in `set` until it ends (a write on its way, a hidden tab's quick read). */
  private hold(set: Set<Promise<unknown>>, work: Promise<unknown>) {
    const held = work.then(
      () => undefined,
      () => undefined,
    );
    set.add(held);
    void held.then(() => set.delete(held));
  }

  /**
   * Resolves once no write is on its way and no quick read of a hidden tab runs, or after `limit` ms.
   * A slow read-back that started while the tab was on screen is not waited for (`readHidden` reads
   * the row itself instead).
   */
  private async settled(limit: number): Promise<void> {
    let timer = 0;
    const timeout = new Promise<"over">((resolve) => {
      timer = window.setTimeout(() => {
        resolve("over");
      }, limit);
    });
    // A write or read that ends may start the next (a refused save's read, a rebase that sends
    // again): wait for those too.
    while (this.writing.size > 0 || this.quickReads.size > 0) {
      const outcome = await Promise.race([Promise.allSettled([...this.writing, ...this.quickReads]).then(() => "settled" as const), timeout]);
      if (outcome === "over") break;
    }
    window.clearTimeout(timer);
  }

  /**
   * Sends what is pending as a `keepalive` request, which the browser completes even after the tab is
   * gone (a normal request would be cancelled with the page). It carries the save guard like every
   * save; when the tab is still there, its answer is the new version.
   *
   * `loose`: the last code the page may run, while something may have reached the database without
   * this tab knowing its version yet. A closed tab (`pagehide`) runs no more code, so a refused
   * keepalive is never sent again; its guard therefore depends on what is still open:
   * - nothing: `updated_at = base`, the exact guard of every save;
   * - a save still on its way, or one whose answer was lost (no answer at all or a server error, while
   *   the browser was online) and that no read of the row has resolved since (`lostOpen`):
   *   `updated_at >= base`. That save carries the exact guard and lands first in the normal order, so
   *   an exact keepalive would always be refused and the last change lost. The other order is safe
   *   too: the save, landing second, no longer finds `base` and changes nothing. The price (ADR 0088):
   *   any write from elsewhere since this tab last read or saved is overwritten instead of refused.
   *   A lost answer a read has resolved (the row was still at `base`, or held a page from elsewhere) had
   *   not landed by the time of that read: the exact guard again. Accepted (ADR 0088): such a write that
   *   commits only after the read, while the tab closes, makes this exact keepalive fail.
   * A hidden tab (`saveWhenHidden`) uses the exact guard, except for a lost answer it could not read
   * back in time.
   */
  private saveOnExit(loose: boolean) {
    // The editor's change from the last moment: its own listener may run after this one (`pagehide`).
    void handOverPendingEdits();
    const snapshot = this.snapshot;
    if (!this.dirty || snapshot.status !== "signedIn" || !this.token) return;
    const content = toRow(snapshot.site);
    const body = JSON.stringify(content);
    if (body.length > KEEPALIVE_LIMIT) {
      void this.drainSaves();
      return;
    }
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.dirty = false;
    const id = snapshot.account.id;
    const base = this.base;
    const guard = base === null ? "" : `&updated_at=${loose ? "gte" : "eq"}.${encodeURIComponent(base)}`;
    const write = (this.sent += 1);
    const sentOffline = offline();
    this.sending.add(content);
    // The answer, read whole: until then the keepalive is on its way (a hidden tab waits for it).
    const answered = fetch(`${SUPABASE_URL}/rest/v1/sites?profile_id=eq.${id}${guard}&select=updated_at`, {
      method: "PATCH",
      keepalive: true,
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body,
    }).then(async (response) => (response.ok ? { ok: true as const, rows: (await response.json()) as { updated_at?: string }[] } : { ok: false as const, status: response.status }));
    this.hold(this.writing, answered);
    const request = answered
      .then(async (answer) => {
        if (!answer.ok) {
          // Turned down (an expired session, the size limit: nothing written) or a server error (maybe
          // written): the tab, if it is still there, saves again like after any failed save.
          this.sending.delete(content);
          this.exitFailed(id, content, write, sentOffline, answer.status);
          return;
        }
        const [row] = answer.rows;
        this.sending.delete(content);
        if (row?.updated_at) this.saved(id, row.updated_at, content, write);
        else await this.refused(id, base);
      })
      .catch(() => {
        this.sending.delete(content);
        this.exitFailed(id, content, write, sentOffline);
      });
    void this.track(request);
  }

  /** The keepalive save failed and the tab is still there (a phone back from another app): saved again later. */
  private exitFailed(id: string, content: SiteContent, write: number, sentOffline: boolean, status?: number) {
    const now = this.snapshot;
    // Signed out, or another account in this tab by now: nothing of this write is that account's.
    if (now.status !== "signedIn" || now.account.id !== id) return;
    this.unconfirm(content, write, sentOffline, status);
    this.dirty = true;
    this.failed = true;
    if (this.saveTimer === null) this.retry(now);
  }

  /** Every save goes into `saving`; the next one waits until all that are on their way have landed. */
  private track(work: Promise<unknown>): Promise<void> {
    const previous = this.saving;
    const all: Promise<void> = (previous ? Promise.allSettled([previous, work]) : work).then(
      () => undefined,
      () => undefined,
    );
    this.saving = all;
    void all.then(() => {
      if (this.saving === all) this.saving = null;
    });
    return all;
  }

  /** Saves now if something is pending (one pass: `settleSaves` also sends again what a refusal left waiting). */
  private async drainSaves(): Promise<void> {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.saving) await this.saving;
    if (this.dirty) await this.save();
  }

  /**
   * Saves until nothing waits (before signing out, an export, a deletion and `flush`): a refused save
   * that was this tab's own is sent again here at once (also past `MAX_REBASES`), and so is a change
   * made while a save was on its way. Stops at a save that failed (offline, too large).
   */
  private async settleSaves(): Promise<void> {
    for (let round = 0; round < SETTLE_ROUNDS; round += 1) {
      await this.drainSaves();
      // A write that went out meanwhile (a hidden tab's keepalive, sent when its wait ended during
      // that save) decides too: its answer is awaited before anything is decided.
      while (this.saving) await this.saving;
      if (!this.dirty || this.failed) return;
    }
  }

  /**
   * For the iPhone app before it changes the page itself (`window.linkyoApp.flush`): everything
   * waiting is saved, then the version on the server is answered.
   */
  flush = async (): Promise<{ updatedAt: string | null }> => {
    await this.settleSaves();
    if (this.snapshot.status !== "signedIn") return { updatedAt: null };
    // `failed` without `dirty`: the change went out in a keepalive whose outcome is not known, so the
    // base may be the version before it. A version is answered only when the server confirmed it.
    if (this.dirty || this.failed) throw new Error(this.snapshot.syncError ?? "saveFailed");
    void this.news.now();
    return { updatedAt: this.base };
  };

  refreshPublic = async (): Promise<void> => {
    // The editor's change from the last moment (its autosave delay) first, as before signing out.
    void handOverPendingEdits();
    await within(
      NEWS_LIMIT,
      this.settleSaves()
        .catch(() => undefined)
        .then(() => this.news.now()),
    );
  };

  /**
   * After the iPhone app changed the page (`window.linkyoApp.reload`): saves what is waiting, reads the
   * row again and starts the editor over from it. When nothing changed, nothing happens. An account that could not be
   * read is read once more.
   */
  reload = async (): Promise<void> => {
    await this.flush();
    const snapshot = this.snapshot;
    if (snapshot.status === "loading" && snapshot.failed) {
      const { data } = await this.client().auth.getSession();
      if (data.session) await this.load(data.session);
      return;
    }
    if (snapshot.status !== "signedIn") return;
    const { data: row, error } = await this.readSite((columns) => siteQuery(this.client(), snapshot.account.id, columns).maybeSingle());
    if (error || !row) throw new Error("reloadFailed");
    const now = this.snapshot;
    if (now.status !== "signedIn" || now.account.id !== snapshot.account.id || row.updated_at === this.base) return;
    // A change made while the row was read is saved against the guard, which meets the newer version itself.
    if (this.dirty || this.saving) return;
    this.replace(row, false);
  };

  private async save(): Promise<void> {
    if (this.saving) {
      // One save at a time; the latest state goes in the next one.
      await this.saving;
      if (this.dirty) this.schedule(0);
      return;
    }
    const snapshot = this.snapshot;
    if (snapshot.status !== "signedIn" || !this.dirty) return;
    this.dirty = false;
    const id = snapshot.account.id;
    const base = this.base;
    if (this.refusalOpen) {
      // The last save was refused and no read has said yet what the row holds: the same save would be
      // refused again, so the row is read instead (a page changed elsewhere wins, a version of this
      // tab's own is built on and the change sent then).
      const reading = this.refused(id, base);
      void this.track(reading);
      await reading;
      return;
    }
    // On its way from here (pictures first) until the write's answer: a hidden tab waits for it.
    let answered: () => void = () => undefined;
    this.hold(
      this.writing,
      new Promise<void>((resolve) => {
        answered = resolve;
      }),
    );
    const { ends } = this;
    /** Into this account's folder, whoever is signed in by the time it goes; none sets out once the session has ended. */
    const upload = (dataUrl: string) => (this.ends === ends ? uploadDataUrl(dataUrl, mediaDepsFor(id)) : Promise.reject(new Error("signed out")));
    const run = async () => {
      // Pictures still inside the page (imported from the demo, the "Try it" photo) go to Storage first;
      // one that fails to upload stays as it is and is tried again on the next save.
      const site = hasDataUrls(snapshot.site.page) ? { ...snapshot.site, page: await migrateDataUrls(snapshot.site.page, upload, { uploaded: this.uploaded }) } : snapshot.site;
      // Given up at a log-out while its pictures were on their way: it is nobody's change any more.
      if (this.ends !== ends) return;
      const content = toRow(site);
      // The guard: the row changes only while it is still the version this tab read or last saved.
      const update = this.client().from("sites").update(content).eq("profile_id", id);
      const write = (this.sent += 1);
      const sentOffline = offline();
      this.sending.add(content);
      const { data, error, status } = await (base === null ? update : update.eq("updated_at", base)).select("page, updated_at").maybeSingle();
      this.sending.delete(content);
      answered();
      const now = this.snapshot;
      if (now.status !== "signedIn" || now.account.id !== id) return;
      if (error) {
        this.dirty = true;
        this.failed = true;
        if (tooLarge(error)) {
          // No retry loop: the page stays too large until it changes (the next change saves again).
          this.retries = 0;
          this.set({ ...now, sync: "error", syncError: "tooLarge" });
          return;
        }
        this.unconfirm(content, write, sentOffline, status);
        this.retry(now);
        // Not awaited: no save waits for it (a hidden tab reads the row itself, at most
        // `READ_BACK_LIMIT`: `saveWhenHidden`).
        if (mayHaveLanded(sentOffline, status)) this.readBack(this.recheck(id, base, content, write));
        return;
      }
      if (!data) {
        await this.refused(id, base);
        return;
      }
      this.confirm(data.updated_at, content, write);
      this.showSaved(now, data.page, data.updated_at);
    };
    const running = run().finally(answered);
    void this.track(running);
    await running;
  }

  /**
   * After a confirmed save: the server owns the badge and the address on the page (sites_guard); keep
   * its word. Pictures that went to Storage keep their new address here too.
   */
  private showSaved(now: Extract<AccountSnapshot, { status: "signedIn" }>, savedPage: SiteRow["page"], updatedAt: string) {
    const saved = fromJson<Page>(savedPage).profile;
    const page = this.uploaded.size > 0 ? replaceSources(now.site.page, this.uploaded) : now.site.page;
    const profile = { ...page.profile, verified: saved.verified, username: saved.username };
    const { syncError: _resolved, ...rest } = now;
    this.set({ ...rest, site: { ...now.site, page: { ...page, profile } }, sync: this.dirty ? "saving" : "saved", baseUpdatedAt: this.base ?? updatedAt });
  }

  /**
   * A save failed in a way that may have written it (no answer, a server error): the row is read back
   * at once, since a read often gets through where the write's answer did not (a connection that drops
   * on the way back). Holding this write's content, the save landed: it counts as confirmed. Holding
   * another version of this tab's own (an earlier write that landed), the tab builds on that. Anything
   * else, no answer, or a write sent after this one meanwhile changes nothing here: the next save's
   * guard decides.
   */
  private async recheck(id: string, base: string | null, content: SiteContent, write: number): Promise<void> {
    const lost = this.lostUpTo();
    const { data: row, error } = await this.readRow(id);
    const now = this.snapshot;
    if (error || !row || now.status !== "signedIn" || now.account.id !== id) return;
    // Something moved meanwhile (a later write, a refusal read back): that one decides.
    if (this.sent !== write || this.base !== base || this.sending.size > 0) return;
    // Still the version this tab built on: nothing of its lost writes landed.
    if (row.updated_at === base) {
      this.resolveLost(lost);
      return;
    }
    const latest = toRow(fromRow(row));
    const key = contentKey(latest);
    if (key === contentKey(content)) {
      this.confirm(row.updated_at, latest, write);
      this.dirty = contentKey(toRow(now.site)) !== key;
      this.showSaved(now, row.page, row.updated_at);
      // The failed save's retry is not needed; a change made meanwhile goes out at once.
      if (this.dirty) this.schedule(0);
      else if (this.saveTimer !== null) {
        window.clearTimeout(this.saveTimer);
        this.saveTimer = null;
      }
      return;
    }
    // Changed elsewhere: the next save's exact guard is refused, and the newer page wins.
    if (!this.isOwn(key)) {
      this.resolveLost(lost);
      return;
    }
    // Whether anything waits is what the page here holds beyond that version (the failed save set it).
    this.dirty = false;
    this.rebaseOwn(now, row, latest, key);
  }

  /** The newest of the writes whose answers were lost (`landed`) so far, 0 for none. */
  private lostUpTo(): number {
    return Math.max(0, ...this.landed.values());
  }

  /** A read of the row showed what became of the lost writes up to `write`: none of them is still open. */
  private resolveLost(write: number) {
    this.lostResolved = Math.max(this.lostResolved, write);
  }

  /** A write whose answer was lost and that no read of the row has resolved since (`saveWhenHidden`). */
  private lostOpen(): boolean {
    for (const write of this.landed.values()) if (write > this.lostResolved) return true;
    return false;
  }

  /** A read-back nobody awaits: its failure changes nothing. */
  private readBack(work: Promise<void>) {
    void work.catch(() => undefined);
  }

  /** A failed save is tried again, each time a little later (the next change tries at once). */
  private retry(now: Extract<AccountSnapshot, { status: "signedIn" }>) {
    const delay = RETRY_DELAYS[Math.min(this.retries, RETRY_DELAYS.length - 1)] ?? 30_000;
    this.retries += 1;
    this.set({ ...now, sync: "error", mayHaveArrived: this.uncertain() });
    this.schedule(delay);
  }

  /** What visitors would notice if the row went from the version this tab built on to `content`: a word, a whole block, nothing. */
  private toVisitors(content: SiteContent): "switch" | "words" | "nothing" {
    const release = this.currentSite()?.release;
    const before = this.baseContent === null ? null : shownOf(this.baseContent, release);
    const after = shownOf(content, release);
    if (before?.all === after.all) return "nothing";
    return before?.switches === after.switches ? "words" : "switch";
  }

  /**
   * The row holds `content`, written by this tab (before it becomes the version to build on): the server is told when
   * visitors get something new by it, or got it for a moment from a write before (`lostNews`).
   */
  private announce(content: SiteContent) {
    const change = this.toVisitors(content);
    if (change !== "nothing" || this.lostNews) this.news.saved(change !== "words" || pageHidden() || !document.hasFocus());
    else this.heldBack = this.currentSite()?.release !== undefined;
    this.lostNews = false;
  }

  /** A save that visitors will see is still on its way (one just sent included), or got no answer. */
  private untold(): boolean {
    return this.lostNews || [...this.sending].some((content) => this.toVisitors(content) !== "nothing");
  }

  /** Visitors get the page itself, not a published copy: also what was saved here while this tab held it to be private. */
  private tellHeldBack() {
    if (this.heldBack) this.news.saved(true);
    this.heldBack = false;
  }

  /** The server took a write: its version is the one the next save builds on (unless a later write's answer came first). */
  private confirm(updatedAt: string, content: SiteContent, write: number) {
    if (write < this.confirmedWrite) return;
    this.confirmedWrite = write;
    this.announce(content);
    this.base = updatedAt;
    this.baseContent = content;
    this.refusalOpen = false;
    // A write sent before this one can no longer land (its guard names an older version); one sent
    // after it (the keepalive save) still can.
    for (const [key, sent] of this.landed) if (sent <= write) this.landed.delete(key);
    this.retries = 0;
    this.rebases = 0;
    this.failed = false;
  }

  /** The keepalive save's answer came while the tab was still there. */
  private saved(id: string, updatedAt: string, content: SiteContent, write: number) {
    const now = this.snapshot;
    if (now.status !== "signedIn" || now.account.id !== id) return;
    this.confirm(updatedAt, content, write);
    this.set({ ...now, baseUpdatedAt: this.base ?? updatedAt, sync: this.dirty ? "saving" : "saved" });
  }

  /**
   * A write that failed: when it may have landed (no answer, a server error), the server may hold it, so
   * a later refusal recognises it as this tab's own. Every such write is kept until a version is confirmed.
   */
  private unconfirm(content: SiteContent, write: number, sentOffline: boolean, status?: number) {
    if (!mayHaveLanded(sentOffline, status)) return;
    const key = fingerprint(contentKey(content));
    this.landed.set(key, Math.max(write, this.landed.get(key) ?? 0));
    if (this.toVisitors(content) !== "nothing") this.lostNews = true;
  }

  /** What this tab read, saved, is sending or may have written (apart from what the server owns). */
  private isOwn(key: string): boolean {
    if (this.baseContent !== null && contentKey(this.baseContent) === key) return true;
    for (const content of this.sending) if (contentKey(content) === key) return true;
    return this.landed.has(fingerprint(key));
  }

  /**
   * A save the guard turned down: the row is no longer the version this tab built on. It is read
   * again to decide (ADR 0088):
   * - still the same version: the database refused the write (a suspended account), retried like a failed save;
   * - what this tab read, sent or may have written itself, apart from what the server owns (the badge,
   *   the address): it builds on the newer version and sends what is waiting again, at once the first
   *   `MAX_REBASES` times in a row, after that like a failed save (later, each time a little later);
   * - anything else was changed elsewhere (another tab, the iPhone app): the newer version wins, this
   *   tab's unsaved change is dropped, and the editor starts over from it and says so.
   * A read that fails (offline) decides nothing: the change waits like after a failed save, and its next
   * attempt reads the row again instead of sending a save the guard would refuse again (`refusalOpen`).
   * On screen the read takes as long as the network does (`readRow`); a hidden tab reads quickly.
   */
  private async refused(id: string, base: string | null): Promise<void> {
    // The version known when the read starts: a refusal of a write with that base leaves it open.
    const known = this.base;
    if (base === known) this.refusalOpen = true;
    const { data: row, error } = await this.readRow(id);
    const now = this.snapshot;
    if (now.status !== "signedIn" || now.account.id !== id) return;
    if (this.base !== known) {
      // Another read or answer decided meanwhile (a hidden tab's read, a keepalive confirmed): this row
      // may be older than that. What the page here holds beyond that version still goes.
      if (!this.dirty && !this.isOwn(contentKey(toRow(now.site)))) {
        this.dirty = true;
        this.schedule(0);
      }
      return;
    }
    if (error || !row) {
      this.dirty = true;
      this.failed = true;
      this.retry(now);
      return;
    }
    this.refusalOpen = false;
    if (row.updated_at === base) {
      this.dirty = true;
      this.failed = true;
      this.retry(now);
      return;
    }
    const latest = toRow(fromRow(row));
    const key = contentKey(latest);
    if (!this.isOwn(key)) {
      this.replace(row, true);
      return;
    }
    this.rebaseOwn(now, row, latest, key);
  }

  /**
   * The row holds a version of this tab's own: the page here stays, and the next save builds on that
   * version. The server has just answered, so the save is not failing. `send`: what waits goes out at
   * once (a hidden tab's read-back leaves that to its keepalive).
   */
  private rebaseOwn(now: Extract<AccountSnapshot, { status: "signedIn" }>, row: SiteRow, latest: SiteContent, key: string, send = true) {
    this.announce(latest);
    this.base = row.updated_at;
    this.baseContent = latest;
    this.refusalOpen = false;
    this.landed.clear();
    this.dirty = this.dirty || contentKey(toRow(now.site)) !== key;
    this.failed = false;
    if (!send) {
      this.set({ ...now, baseUpdatedAt: row.updated_at, sync: this.dirty ? "saving" : "saved" });
      return;
    }
    if (this.rebases < MAX_REBASES) {
      this.rebases += 1;
      this.retries = 0;
      this.set({ ...now, baseUpdatedAt: row.updated_at, sync: this.dirty ? "saving" : "saved" });
      if (this.dirty) this.schedule(0);
      return;
    }
    // Rebased this often without a confirmed save (its answers keep getting lost): no tight loop, the
    // change waits like after a failed save. Nothing is dropped.
    const rebased = { ...now, baseUpdatedAt: row.updated_at };
    if (this.dirty) this.retry(rebased);
    else this.set({ ...rebased, sync: "saved" });
  }

  /** The page from the server replaces the one here, and the editor starts over from it (`revision`). */
  private replace(row: SiteRead, conflict: boolean) {
    const now = this.snapshot;
    if (now.status !== "signedIn") return;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    // A row read without the embed keeps the published copy known here.
    const site = fromRow(row, now.site.release);
    this.dirty = false;
    this.failed = false;
    this.retries = 0;
    this.rebases = 0;
    this.base = row.updated_at;
    this.baseContent = toRow(site);
    this.refusalOpen = false;
    this.landed.clear();
    this.revision += 1;
    if (conflict) this.conflicts += 1;
    const { syncError: _gone, ...rest } = now;
    // The address on the page is the account's (sites_guard): another tab may have changed it.
    const username = site.page.profile.username || now.account.username;
    this.set({
      ...rest,
      account: { ...now.account, username },
      site,
      sync: "saved",
      baseUpdatedAt: row.updated_at,
      revision: this.revision,
      conflicts: this.conflicts,
    });
  }

  /** Scoped to this account in the query: the security team's role also reads every account's sign-ins. */
  private readSignIns(profile: string) {
    return this.client()
      .from("sign_ins")
      .select("id, at, result, ip, country, city, device, device_id, signature")
      .eq("profile_id", profile)
      .order("at", { ascending: false })
      .limit(50);
  }

  async signIns(): Promise<LoginEvent[]> {
    if (this.snapshot.status !== "signedIn") return [];
    const { data } = await this.readSignIns(this.snapshot.account.id);
    return (data ?? []).map(toLoginEvent);
  }

  async exportData(): Promise<string> {
    await this.settleSaves();
    if (this.snapshot.status !== "signedIn") return "{}";
    const { account, site } = this.snapshot;
    const supabase = this.client();
    // Every table read here is scoped to this account in the query itself, never by row-level security alone: a team
    // member's role also reads other customers' sign-ins, subscriptions, invoices and connected artists (the security,
    // billing and customer read policies), and none of that is theirs to export (GDPR Art. 15 and 20 cover one's own data).
    const [signIns, subscription, invoices, program, requests, feeds, bookings, seen, versions, fans, domain, connections, suggestions] = await Promise.all([
      this.readSignIns(account.id),
      supabase.from("subscriptions").select("plan, status, started_at, renews_at, trial_ends_at, canceled_at").eq("profile_id", account.id).maybeSingle(),
      supabase.from("invoices").select("id, at, amount_cents, status").eq("profile_id", account.id).order("at", { ascending: false }),
      supabase.rpc("my_referrals"),
      supabase.rpc("my_verification_requests"),
      // Connected artists (tour dates, ADR 0104): the connection, not the provider's public shows.
      supabase.from("event_feeds").select("provider, external_id, name, url, created_at, synced_at").eq("profile_id", account.id).order("created_at"),
      // Buchungen (ADR 0110 §17): while they are off nothing is loaded or asked, and the file has no such part.
      bookingsEnabled ? import("@/features/app/bookings/account-export").then((part) => part.accountBookings(site.page.profile.locale)) : undefined,
      // Which shows of each connected artist were read and when first (ADR 0104, "Follow-up: new shows"), through the
      // artist's row, scoped to this account the same way. No table yet: every artist lists none (`kept`).
      supabase
        .from("event_feed_seen")
        .select("show_id, show_date, first_seen_at, at_connect, event_feeds!inner(provider, external_id)")
        .eq("event_feeds.profile_id", account.id)
        .order("show_date"),
      // Earlier versions of the page (ADR 0120), newest first, as Settings › Versionen lists them.
      supabase.from("site_versions").select("created_at, saved_at, snapshot").eq("profile_id", account.id).order("created_at", { ascending: false }).order("id", { ascending: false }),
      // The fan list (ADR 0122): the confirmed addresses, as the Fans screen lists them.
      this.fanList(account.id),
      // The account's own domain (ADR 0125), with its check state. No table yet: the export names none.
      supabase
        .from("custom_domains")
        .select("hostname, status, token, vercel_records, created_at, verified_at, active_at, last_checked_at, last_error")
        .eq("profile_id", account.id)
        .maybeSingle(),
      // AI assistants (ADR 0126): the connections, ended ones too while they are kept, and the waiting suggestions. Never
      // a token: only their hashes are stored, and the owner cannot read those. No table yet: none.
      supabase.from("mcp_grants").select("client_name, redirect_host, scopes, created_at, last_used_at, revoked_at").eq("profile_id", account.id).order("created_at"),
      supabase.from("mcp_suggestions").select("client_name, ops, created_at, updated_at").eq("profile_id", account.id).order("created_at"),
    ]);
    const verifications = kept(requests) ?? [];
    const seenShows = new Map<string, { id: string; date: string; firstSeenAt: string; atConnect: boolean }[]>();
    for (const row of kept(seen) ?? []) {
      const key = `${row.event_feeds.provider}:${row.event_feeds.external_id}`;
      seenShows.set(key, [...(seenShows.get(key) ?? []), { id: row.show_id, date: row.show_date, firstSeenAt: row.first_seen_at, atConnect: row.at_connect }]);
    }
    const ownDomain = kept(domain);
    // The invite program: the people this account invited appear without names (other people's data).
    const overview = fromJson<ReferralOverview | null>(kept(program));
    const referrals = overview
      ? {
          code: overview.code,
          counted: overview.counted,
          rewards: overview.rewards,
          verifications,
          invitedBy: overview.invitedBy,
          invited: overview.invited.map(({ status, at }) => ({ status, at })),
        }
      : null;
    // Everything kept about the account, its connected artists, earlier versions of its page, its own domain, AI
    // assistants and its bookings included (GDPR Art. 15 and 20).
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        account,
        site,
        signIns: (kept(signIns) ?? []).map(toLoginEvent),
        subscription: kept(subscription),
        invoices: kept(invoices) ?? [],
        referrals,
        eventFeeds: (kept(feeds) ?? []).map((feed) => ({
          provider: feed.provider,
          id: feed.external_id,
          name: feed.name,
          url: feed.url,
          createdAt: feed.created_at,
          syncedAt: feed.synced_at,
          seenShows: seenShows.get(`${feed.provider}:${feed.external_id}`) ?? [],
        })),
        bookings,
        versions: (kept(versions) ?? []).map((version) => ({ keptAt: version.created_at, savedAt: version.saved_at, snapshot: version.snapshot })),
        fanList: fans,
        customDomain:
          ownDomain === null
            ? null
            : {
                hostname: ownDomain.hostname,
                status: ownDomain.status,
                token: ownDomain.token,
                records: ownDomain.vercel_records,
                createdAt: ownDomain.created_at,
                verifiedAt: ownDomain.verified_at,
                activeAt: ownDomain.active_at,
                lastCheckedAt: ownDomain.last_checked_at,
                lastError: ownDomain.last_error,
              },
        assistants: {
          connections: (kept(connections) ?? []).map((row) => ({
            name: row.client_name,
            returnsTo: row.redirect_host,
            scopes: row.scopes,
            connectedAt: row.created_at,
            lastUsedAt: row.last_used_at,
            endedAt: row.revoked_at,
          })),
          suggestions: (kept(suggestions) ?? []).map((row) => ({ from: row.client_name, changes: row.ops, createdAt: row.created_at, updatedAt: row.updated_at })),
        },
      },
      null,
      2,
    );
  }

  /**
   * The account's fan list for the export (ADR 0122): every confirmed address with where and when it signed up. The
   * creator is its controller, so it is theirs to take along; sign-ups not yet confirmed are not (the database never shows
   * them to the owner). Read in pages, as PostgREST hands out at most 1,000 rows at a time, up to the list's cap. Scoped
   * to this account in the query like every other table here. No table yet (the migration not applied): none.
   */
  private async fanList(account: string): Promise<{ email: string; source: string; locale: string; signedUpAt: string; confirmedAt: string | null }[]> {
    const page = 1000;
    const fans: { email: string; source: string; locale: string; signedUpAt: string; confirmedAt: string | null }[] = [];
    for (let from = 0; from < FAN_LIST_CAP; from += page) {
      const { data, error } = await this.client()
        .from("fan_subscribers")
        .select("id, email, source_block, locale, consented_at, confirmed_at")
        .eq("profile_id", account)
        .eq("status", "confirmed")
        .order("confirmed_at")
        .order("id")
        .range(from, from + page - 1);
      const rows = kept({ data, error });
      if (rows === null) return fans;
      for (const row of rows) {
        if (row.email !== null) fans.push({ email: row.email, source: row.source_block, locale: row.locale, signedUpAt: row.consented_at, confirmedAt: row.confirmed_at });
      }
      if (rows.length < page) break;
    }
    return fans;
  }

  async deleteAccount(): Promise<Result> {
    await this.settleSaves();
    const supabase = this.client();
    const token = (await supabase.auth.getSession()).data.session?.access_token ?? this.token;
    if (!token) return { ok: false, error: "serverError" };
    // Our server deletes the account as the user, then removes every file of it from Storage (GDPR Art. 17).
    try {
      const response = await fetch("/api/account/delete", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) return { ok: false, error: "serverError" };
    } catch {
      return { ok: false, error: "serverError" };
    }
    await supabase.auth.signOut({ scope: "local" });
    return { ok: true };
  }

  // ── Manual publishing (ADR 0098): through POST /api/account/publish; the store never writes the release ──

  /**
   * Makes the saved page the one visitors see. Everything waiting is saved first, and the version that save answers is
   * the one published (`expected`): the server refuses any other, so a version the creator has not seen is never put
   * up (spec §5.4):
   * - the save met a newer version from elsewhere: it was loaded (the revision moved), and nothing is posted ("stale");
   * - the version moved after the save: by this tab's own late save (enrich, a keepalive) or by the server alone
   *   (badge, address), the version it builds on now is sent once more; changed elsewhere, the newer page is loaded and
   *   nothing is published ("stale");
   * - "notManual" (switched off elsewhere): the published copy is read again.
   */
  publish = async (): Promise<PublishResult> => {
    if (!manualPublishingEnabled || this.releaseUnavailable) return fail("unavailable");
    const rev = this.revision;
    let flushed: string | null;
    try {
      flushed = (await this.flush()).updatedAt;
    } catch {
      return fail("serverError");
    }
    // The flush met a newer version from elsewhere: replace() dropped the waiting change and loaded it. The creator has
    // not seen it, so nothing is published.
    if (this.revision !== rev) return fail("stale");
    const id = this.signedInId();
    if (flushed === null || id === null) return fail("serverError");
    const { answer, sent } = await this.sendGuarded("publish", rev, flushed, id);
    if (answer.ok) {
      const publishedAt = answer.publishedAt ?? new Date().toISOString();
      this.setReleaseFrom(id, sent, publishedAt);
      return { ok: true, publishedAt };
    }
    if (answer.error === "notManual") await this.refreshRelease({ force: true });
    return answer;
  };

  /**
   * Manual publishing on or off, after saving what waits. On: the server copies the saved page (there is no version to
   * check: with the mode off, the saved page is already what visitors see). Off: the saved page goes public, so it
   * takes the same version check as `publish`; already off elsewhere ("notManual") is what was asked for.
   */
  setManualPublishing = async (on: boolean): Promise<PublishResult> => {
    if (!manualPublishingEnabled || this.releaseUnavailable) return fail("unavailable");
    const rev = this.revision;
    let flushed: string | null;
    try {
      flushed = (await this.flush()).updatedAt;
    } catch {
      return fail("serverError");
    }
    const id = this.signedInId();
    if (flushed === null || id === null) return fail("serverError");
    if (on) {
      const sent = this.baseContent;
      const answer = await this.send({ action: "start" });
      if (!answer.ok) return answer;
      const publishedAt = answer.publishedAt ?? new Date().toISOString();
      this.setReleaseFrom(id, sent, publishedAt);
      // A start is idempotent: when a release existed already (another tab or device switched on first, or this is a
      // retry of a start whose answer was lost), the server kept that one, with its own content and time. One read
      // takes the copy the server holds; a failed read leaves the saved page, until the next refresh.
      await this.refreshRelease({ force: true });
      return { ok: true, publishedAt };
    }
    // The save loaded a version from elsewhere: switching off now would put up a page the creator has not seen.
    if (this.revision !== rev) return fail("stale");
    const { answer } = await this.sendGuarded("stop", rev, flushed, id);
    if (!answer.ok && answer.error !== "notManual") return answer;
    this.setRelease(id, undefined);
    return { ok: true, publishedAt: null };
  };

  /**
   * Reads the published copy again, for a publish or a switch made in another tab or on another device: when the tab
   * comes back or the window gets focus (at most every `RELEASE_REFRESH` ms), and forced before a discard and after
   * "notManual". A failed read changes nothing; a publish or switch of this tab's own made meanwhile is newer.
   */
  refreshRelease = async (options?: { force?: boolean }): Promise<void> => {
    if (!manualPublishingEnabled || this.releaseUnavailable) return;
    const snapshot = this.snapshot;
    if (snapshot.status !== "signedIn") return;
    const startedAt = Date.now();
    if (options?.force !== true && startedAt - this.releaseReadAt < RELEASE_REFRESH) return;
    const previousRead = this.releaseReadAt;
    this.releaseReadAt = startedAt;
    const id = snapshot.account.id;
    const sets = this.releaseSets;
    const { data, error } = await this.client().from("sites").select(RELEASE_EMBED).eq("profile_id", id).maybeSingle();
    if (error?.code === "PGRST200") {
      this.publishingUnavailable();
      return;
    }
    if (error || !data || !("release" in data)) {
      // The next focus tries again.
      if (this.releaseReadAt === startedAt) this.releaseReadAt = previousRead;
      return;
    }
    const now = this.snapshot;
    if (this.releaseSets !== sets || now.status !== "signedIn" || now.account.id !== id) return;
    const release = releaseFrom(data.release);
    // Switched off elsewhere: only this tab knows of its saves since then. Still on: they were private when this was read.
    if (release === undefined) this.tellHeldBack();
    else this.heldBack = false;
    if (sameRelease(now.site.release, release)) return;
    this.set({ ...now, site: withRelease(now.site, release) });
  };

  /**
   * Sends `action` with the version `flushed` (what this tab saved last, and the creator saw). A "stale" answer means
   * the row moved after that save. One more try, on the version this tab builds on once its own saves have landed and
   * a server-only change is adopted (`adoptServerVersion`); a page changed elsewhere is loaded instead (`reload`), and
   * the answer stays "stale". `sent` is the content of the version that was sent last.
   */
  private async sendGuarded(action: "publish" | "stop", rev: number, flushed: string, id: string): Promise<{ answer: PublishResult; sent: SiteContent | null }> {
    let sent = this.baseContent;
    let answer = await this.send({ action, expected: flushed });
    if (answer.ok || answer.error !== "stale") return { answer, sent };
    try {
      await this.flush();
    } catch {
      return { answer: fail("serverError"), sent };
    }
    if (this.revision !== rev) return { answer: fail("stale"), sent };
    await this.adoptServerVersion(id);
    if (this.base !== null && this.base !== flushed) {
      sent = this.baseContent;
      answer = await this.send({ action, expected: this.base });
    }
    if (!answer.ok && answer.error === "stale") {
      await this.reload().catch(() => undefined);
      return { answer: fail("stale"), sent };
    }
    return { answer, sent };
  }

  /** One request to the publish route as the signed-in user. "unavailable" from the route hides publishing for the session. */
  private async send(body: { action: PublishAction; expected?: string }): Promise<PublishResult> {
    const token = await this.accessToken();
    // No session (it ended meanwhile): nothing to say about the database, so not "unavailable".
    if (!token) return fail("serverError");
    const answer = await postPublishing(body, { token: () => Promise.resolve(token) });
    if (!answer.ok && answer.error === "unavailable") this.publishingUnavailable();
    return answer;
  }

  /** The session's access token (refreshed by Supabase when it has expired), or the last one this store was told. */
  private async accessToken(): Promise<string | null> {
    try {
      return (await this.client().auth.getSession()).data.session?.access_token ?? this.token;
    } catch {
      return this.token;
    }
  }

  private signedInId(): string | null {
    return this.snapshot.status === "signedIn" ? this.snapshot.account.id : null;
  }

  /**
   * This tab published or switched on: the published copy is the version the server copied, `content` (what the row
   * held at the version that was sent; the page here when that is not known), without the live settings, as
   * release_copy stores it. Not the page here as such: a change made while the request was on its way is not published.
   */
  private setReleaseFrom(id: string, content: SiteContent | null, publishedAt: string) {
    const now = this.snapshot;
    const source = content ?? (now.status === "signedIn" ? toRow(now.site) : null);
    if (!source) return;
    this.setRelease(id, { page: releaseCopy(fromJson<Page>(source.page)), theme: fromJson<CreatorThemeConfig>(source.theme), publishedAt });
  }

  /** This tab published or switched: the snapshot's published copy is what the server now holds. */
  private setRelease(id: string, release: Release | undefined) {
    this.releaseSets += 1;
    // The route dropped the copies, but maybe before a save that landed while its answer was on its way.
    if (release === undefined) this.tellHeldBack();
    const now = this.snapshot;
    if (now.status !== "signedIn" || now.account.id !== id) return;
    this.set({ ...now, site: withRelease(now.site, release) });
  }

  // ── Invite program (ADR 0064): database functions only; customers never read the tables ─────

  async referrals(): Promise<ReferralOverview | null> {
    if (this.snapshot.status !== "signedIn") return null;
    const { data, error } = await this.client().rpc("my_referrals");
    // A failed load is an error on screen (with "Try again"), not an empty program.
    if (error) throw new Error(error.message);
    return fromJson<ReferralOverview | null>(data);
  }

  async requestVerification(input: { links: string[]; note?: string | undefined }): Promise<VerificationResult> {
    const { data, error } = await this.client().rpc("request_verification", { links: input.links, ...(input.note ? { note: input.note } : {}) });
    if (error) return { ok: false, error: "serverError" };
    return data === "ok" ? { ok: true } : { ok: false, error: verificationError(data) };
  }

  /** Works signed out too (the sign-up page): the function answers visitors with the public page name only. */
  referralInviter(code: string): Promise<{ name: string | null } | null> {
    return askInviter(code);
  }
}
