import { createHmac, randomInt, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Page as BlocksPage } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import { test as base, type Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "../src/lib/supabase/database.types";
import { toJson } from "../src/lib/supabase/json";

import { literal, session } from "./db";

/**
 * Helpers for real-mode specs (tests tagged `@real`): a build with Supabase settings, the local stack
 * (`pnpm db:start`), the local mocks (`E2E_MOCKS=1`) and the variables of plan §0.5. Every `@real` spec
 * imports `test` from here, not from `@playwright/test`:
 *
 * - each test's browser sends its own `x-forwarded-for` to the app (`requestPlace` reads it), so the
 *   per-address limits (AI runs, contract forms) count per test, and parallel tests never share one;
 * - `tag` is a unique id for the mock Messages API (`[[fixture:<name>#<tag>]]`, `mockCalls(tag)`).
 */

/** Real-mode specs run only with E2E_SUPABASE=1 (the regular suite covers demo mode). */
export const realEnabled = process.env.E2E_SUPABASE === "1";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
// The local stack's publishable key (public by design) unless the run names another.
export const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const MOCK_ANTHROPIC_PORT = process.env.MOCK_ANTHROPIC_PORT ?? "54399";

/** The service client (bypasses row-level security): seeding and checks only, never from the app. */
export function service() {
  return createClient<Database>(SUPABASE_URL, process.env.SUPABASE_SECRET_KEY ?? "", { auth: { persistSession: false, autoRefreshToken: false } });
}

// One random third octet per worker process, the worker in the second and a counter in the fourth:
// unique within a run, and unlikely to repeat an address from an earlier run the same day.
const third = randomInt(0, 256);
let counter = 0;

function nextAddress(worker: number): string {
  counter += 1;
  return `10.${worker % 256}.${(third + Math.floor(counter / 250)) % 256}.${(counter % 250) + 1}`;
}

export const test = base.extend<{ ip: string; tag: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures take their dependencies as the first argument
  ip: async ({}, use, testInfo) => {
    await use(nextAddress(testInfo.workerIndex));
  },
  // eslint-disable-next-line no-empty-pattern -- see above
  tag: async ({}, use) => {
    await use(randomUUID().replaceAll("-", "").slice(0, 16));
  },
  // Only requests to the app carry the address (requests to the Supabase host stay untouched, so no
  // extra header triggers a CORS preflight there).
  context: async ({ context, ip, baseURL }, use) => {
    const origin = new URL(baseURL ?? "http://localhost:3100").origin;
    await context.route(
      (url) => url.origin === origin,
      (route) => route.continue({ headers: { ...route.request().headers(), "x-forwarded-for": ip } }),
    );
    await use(context);
  },
});

export { expect } from "@playwright/test";

export interface RealAccount {
  id: string;
  email: string;
  username: string;
}

/** A unique address and username for one test ("<prefix>-<random>"). */
export function uniqueName(prefix = "real"): { username: string; email: string } {
  const username = `${prefix}-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  return { username, email: `${username}@example.com` };
}

/** A starter page for seeding: a name, an empty photo and the given blocks. */
export function seedPage(username: string, locale: "de" | "en" | "ar", overrides: Partial<BlocksPage["profile"]> = {}, blocks: BlocksPage["blocks"] = []): BlocksPage {
  return {
    profile: { username, displayName: "Real Creator", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale, ...overrides },
    blocks,
  };
}

/**
 * A confirmed account with its page, made directly in the database (no e-mail round trip): the auth
 * user (the trigger makes the profile from `user_metadata`) and its `sites` row.
 */
export async function createRealAccount(input: {
  email: string;
  username: string;
  locale: "de" | "en" | "ar";
  onboarded: boolean;
  page?: BlocksPage | undefined;
  theme?: CreatorThemeConfig | undefined;
  legal?: { name: string; address: string; email: string; phone: string } | undefined;
}): Promise<RealAccount> {
  const db = service();
  const { data, error } = await db.auth.admin.createUser({
    email: input.email,
    email_confirm: true,
    user_metadata: { username: input.username, locale: input.locale },
  });
  if (error) throw new Error(`createUser ${input.email}: ${error.message}`);
  const id = data.user.id;
  const page = input.page ?? seedPage(input.username, input.locale);
  const { error: siteError } = await db.from("sites").upsert({
    profile_id: id,
    onboarded: input.onboarded,
    page: toJson(page),
    theme: toJson(input.theme ?? { template: "nocturne" }),
    legal: toJson(input.legal ?? { name: "", address: "", email: input.email, phone: "" }),
  });
  if (siteError) throw new Error(`sites ${input.username}: ${siteError.message}`);
  return { id, email: input.email, username: input.username };
}

/**
 * Puts a picture in an account's folder of a Storage bucket (service client) and answers its path;
 * for `media`, also its public address.
 */
export async function seedMedia(
  profileId: string,
  { bucket = "media", folder = "2026", file = "src/assets/samples/mila-avatar.jpg" }: { bucket?: "media" | "briefing" | "deliverables"; folder?: string; file?: string } = {},
): Promise<{ path: string; url: string }> {
  const path = `${profileId}/${folder}/${randomUUID()}.jpg`;
  const { error } = await service().storage.from(bucket).upload(path, await readFile(file), { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error(`seedMedia ${bucket}/${path}: ${error.message}`);
  return { path, url: `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}` };
}

/** Pro for tests that need more than one AI draft: a team-granted entitlement. */
export async function grantPro(profileId: string): Promise<void> {
  const { error } = await service().from("entitlements").insert({ profile_id: profileId, product: "pro", source: "team", status: "active" });
  if (error) throw new Error(`grantPro: ${error.message}`);
}

export type TeamRole = Database["public"]["Enums"]["team_role"];

/**
 * Makes an account a team member with this role, without a second step. A spec that opens the console or acts as the
 * member takes `createTeamMember` instead, so it passes with the team's second step switched off and on.
 */
export async function addTeamMember(account: Pick<RealAccount, "id">, role: TeamRole): Promise<void> {
  const { error } = await service().from("team_members").upsert({ user_id: account.id, role });
  if (error) throw new Error(`addTeamMember: ${error.message}`);
}

/**
 * Signs the browser in without an e-mail: a magic-link token from the admin API, opened on our own
 * confirm route, which puts the session in first-party cookies and continues to `next`.
 */
export async function signIn(page: Page, email: string, next: string): Promise<void> {
  const { data, error } = await service().auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw new Error(`generateLink ${email}: ${error.message}`);
  const params = new URLSearchParams({ token_hash: data.properties.hashed_token, type: "magiclink", next });
  await page.goto(`/api/auth/confirm?${params.toString()}`);
}

/** A client of its own for one session: nothing kept, nothing refreshed behind the test's back. */
export const sessionClient = (): SupabaseClient<Database> => createClient<Database>(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

/** A database client acting as this account (row-level security and functions as that person), without a second step. */
export async function clientAs(email: string): Promise<SupabaseClient<Database>> {
  const { data, error } = await service().auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw new Error(`clientAs ${email}: ${error.message}`);
  const client = sessionClient();
  const verified = await client.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (verified.error) throw new Error(`clientAs ${email}: ${verified.error.message}`);
  return client;
}

/** The access token this client holds, for a request to our own routes. */
export async function tokenOf(client: SupabaseClient<Database>): Promise<string> {
  const token = (await client.auth.getSession()).data.session?.access_token;
  if (!token) throw new Error("tokenOf: this client has no session");
  return token;
}

/** The id of the session a client holds (`session_id` of its token). */
export async function sessionIdOf(client: SupabaseClient<Database>): Promise<string> {
  const payload = (await tokenOf(client)).split(".")[1] ?? "";
  return (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { session_id: string }).session_id;
}

// ── The team's second step (programme H2.1, ADR 0128) ───────────────────────────────────────
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** The 6-digit code an authenticator app shows for this key (RFC 6238: SHA-1, 30 s). */
export function totp(secret: string, at = Date.now()): string {
  const bits = Array.from(secret.replace(/=+$/, "").toUpperCase(), (char) => BASE32.indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = (digest.at(-1) ?? 0) & 0x0f;
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

/** A team member with an authenticator app of their own: its factor at Supabase and its key. */
export interface TeamMember extends RealAccount {
  factorId: string;
  secret: string;
}

/** Sets an authenticator app up in this client's session and types its first code: the session has the second step then. */
export async function enrolFactor(client: SupabaseClient<Database>): Promise<{ factorId: string; secret: string }> {
  const { data, error } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: `Linkyo ${randomUUID().slice(0, 8)}`, issuer: "Linkyo" });
  if (error) throw new Error(`enrolFactor: ${error.message} (is TOTP on in supabase/config.toml? restart the stack after changing it)`);
  const verified = await client.auth.mfa.challengeAndVerify({ factorId: data.id, code: totp(data.totp.secret) });
  if (verified.error) throw new Error(`enrolFactor: ${verified.error.message}`);
  return { factorId: data.id, secret: data.totp.secret };
}

/**
 * `clientAs` for a member of the team, with the proof that they typed the code from their mailbox in this session: the
 * server keeps it on /api/auth/verify (the browser's own way is `typedSignIn` in e2e/mailpit.ts); a link does not count.
 */
export async function mailboxClient(account: RealAccount): Promise<SupabaseClient<Database>> {
  const client = await clientAs(account.email);
  const kept = await service().rpc("team_mail_proof", { member: account.id, signed_in_session: await sessionIdOf(client) });
  if (kept.error || !kept.data) throw new Error(`mailboxClient ${account.email}: ${kept.error?.message ?? "no proof kept (is this account on the team?)"}`);
  return client;
}

/** Gives a member of the team their second step: the proof, an authenticator app and its registration. */
export async function enrolTeamMember(account: RealAccount): Promise<TeamMember> {
  const client = await mailboxClient(account);
  const factor = await enrolFactor(client);
  const { error } = await client.rpc("team_mfa_register", { factor: factor.factorId });
  if (error) throw new Error(`enrolTeamMember ${account.email}: ${error.message}`);
  return { ...account, ...factor };
}

/** A new account on the team with its second step set up ("<prefix>-<random>"). */
export async function createTeamMember(prefix: string, role: TeamRole, locale: "de" | "en" | "ar" = "de"): Promise<TeamMember> {
  const account = await createRealAccount({ ...uniqueName(prefix), locale, onboarded: true });
  await addTeamMember(account, role);
  return enrolTeamMember(account);
}

/**
 * A database client acting as this member with the second step: what `clientAs` gives, and the code from their app.
 * `minutesAgo` makes that code older (in the database, then in the token through a refresh), for the step-up.
 *
 * Every typed code ends the member's sessions without one, so never mix `clientAs` and `teamClientAs` of one member.
 */
export async function teamClientAs(member: TeamMember, { minutesAgo = 0 }: { minutesAgo?: number } = {}): Promise<SupabaseClient<Database>> {
  const client = await clientAs(member.email);
  const { error } = await client.auth.mfa.challengeAndVerify({ factorId: member.factorId, code: totp(member.secret) });
  if (error) throw new Error(`teamClientAs ${member.email}: ${error.message}`);
  if (minutesAgo > 0) {
    const aged = await session(
      `update auth.mfa_amr_claims set updated_at = now() - ${literal(`${String(minutesAgo)} minutes`)}::interval where session_id = ${literal(await sessionIdOf(client))} and authentication_method = 'totp' returning 'aged', session_id;`,
    );
    if (aged.code !== 0 || aged.rows.length !== 1) throw new Error(`teamClientAs ${member.email}: the code could not be made older; ${aged.messages}`);
    const refreshed = await client.auth.refreshSession();
    if (refreshed.error) throw new Error(`teamClientAs ${member.email}: ${refreshed.error.message}`);
  }
  return client;
}

/** The access token of a session with the second step, for a request to our own routes. */
export const teamTokenOf = async (member: TeamMember): Promise<string> => tokenOf(await teamClientAs(member));

/** Puts a client's session into the browser's first-party cookies, as the app's own sign-in does, and opens `next`. */
export async function openAs(page: Page, client: SupabaseClient<Database>, next: string): Promise<void> {
  const { data } = await client.auth.getSession();
  if (!data.session) throw new Error("openAs: this client has no session");
  const cookies: { name: string; value: string }[] = [];
  const browser = createServerClient<Database>(SUPABASE_URL, PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => [],
      setAll: (list) => {
        cookies.push(...list.map(({ name, value }) => ({ name, value })));
      },
    },
  });
  const { error } = await browser.auth.setSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
  if (error) throw new Error(`openAs: ${error.message}`);
  const origin = new URL(base.info().project.use.baseURL ?? "http://localhost:3100").origin;
  // A session of somebody else in this browser goes first (its value may span more cookies than the new one's).
  await page.context().clearCookies({ name: /^sb-/ });
  await page.context().addCookies(cookies.filter(({ value }) => value !== "").map((cookie) => ({ ...cookie, url: origin, sameSite: "Lax" as const })));
  await page.goto(next);
}

/** Signs the browser in as this member with the second step and opens `next`; `minutesAgo` as in `teamClientAs`. */
export async function signInTeam(page: Page, member: TeamMember, next: string, options: { minutesAgo?: number } = {}): Promise<void> {
  await openAs(page, await teamClientAs(member, options), next);
}

/**
 * The team's second step as a must, for everybody at once: `@global` specs only, one worker, and off again in
 * `afterAll`. Written past `team_mfa_require()`, which refuses while a member of another spec has none.
 */
export async function setMfaRequired(on: boolean): Promise<void> {
  const { code, rows, messages } = await session(`update public.team_settings set mfa_required = ${String(on)}, updated_at = now() where id returning 'required', mfa_required;`);
  if (code !== 0 || rows[0] !== `required|${on ? "t" : "f"}`) throw new Error(`setMfaRequired: ${messages}`);
}

/** How many calls the mock Messages API got for this tag. */
export async function mockCalls(tag: string): Promise<number> {
  const response = await fetch(`http://127.0.0.1:${MOCK_ANTHROPIC_PORT}/__calls?tag=${encodeURIComponent(tag)}`);
  const { count } = (await response.json()) as { count: number };
  return count;
}

/** An attachment the capture sender wrote beside the message (features/email/capture-sender.ts), with its bytes. */
export interface CapturedMailAttachment {
  name: string;
  type: string;
  file: string;
  size: number;
  content: Buffer;
}

export interface CapturedMail {
  to: string;
  subject: string;
  text: string;
  html: string;
  locale: "de" | "en" | "ar";
  tag: string;
  fromName?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachments: CapturedMailAttachment[];
  file: string;
}

/** E-mails the capture sender wrote (EMAIL_CAPTURE_DIR), oldest first, filtered by recipient and tag; attachments with their bytes. */
export async function readCapturedMail({ to, tag }: { to?: string | undefined; tag?: string | undefined } = {}): Promise<CapturedMail[]> {
  const dir = process.env.EMAIL_CAPTURE_DIR ?? join(process.cwd(), ".mail");
  const files = await readdir(dir).catch(() => [] as string[]);
  const mails = await Promise.all(
    files
      .filter((file) => file.endsWith(".json"))
      .sort()
      .map(async (file) => {
        const record = JSON.parse(await readFile(join(dir, file), "utf8")) as Omit<CapturedMail, "file" | "attachments"> & { attachments?: Omit<CapturedMailAttachment, "content">[] };
        const attachments = await Promise.all((record.attachments ?? []).map(async (attachment) => ({ ...attachment, content: await readFile(join(dir, attachment.file)) })));
        return { ...record, attachments, file };
      }),
  );
  return mails.filter((mail) => (to === undefined || mail.to.toLowerCase() === to.toLowerCase()) && (tag === undefined || mail.tag === tag));
}

/** The AI kill switch (only `@global` tests call it, and they restore it in afterAll). */
export async function setAiEnabled(on: boolean): Promise<void> {
  const { error } = await service().from("ai_settings").update({ enabled: on }).eq("id", true);
  if (error) throw new Error(`setAiEnabled: ${error.message}`);
}

/**
 * Manual publishing on for a seeded account (ADR 0098): its saved page and theme become the published copy
 * (`site_releases`), as start_manual_publishing() stores it, without the settings that always apply at once
 * (`visibility`, `mediaKit`; release_copy() in the migration).
 */
export async function seedRelease(profileId: string): Promise<void> {
  const db = service();
  const { data, error } = await db.from("sites").select("page, theme").eq("profile_id", profileId).single();
  if (error) throw new Error(`seedRelease ${profileId}: ${error.message}`);
  const page = data.page as { profile?: Record<string, unknown> } & Record<string, unknown>;
  const { visibility: _visibility, mediaKit: _mediaKit, ...profile } = page.profile ?? {};
  const { error: releaseError } = await db.from("site_releases").upsert({ profile_id: profileId, page: toJson({ ...page, profile }), theme: data.theme });
  if (releaseError) throw new Error(`seedRelease ${profileId}: ${releaseError.message}`);
}
