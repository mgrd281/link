import * as z from "zod";

import { deviceBody, fail, isBlocked, json } from "@/features/account/server/auth";
import { cleanRef } from "@/features/account/server/referrals";
import { emailLinkOrigin } from "@/features/custom-domains/server/link-origin";
import { startSchema } from "@/features/account/server/first-site";
import { emptyWord, heldWord, holds } from "@/features/account/server/held-name";
import { localUsernameStatus, normalizeEmail, normalizeUsername } from "@/features/account/username";
import { findPreparedAnywhere } from "@/features/previews/server/claim-anywhere";
import { supabaseEnabled } from "@/lib/supabase/config";
import { anonServerSupabase, serviceSupabase, type Db } from "@/lib/supabase/server";
import { MINUTE, retryHeaders, type Verdict } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { fromAnotherSite } from "@/lib/server/other-site";
import { sharedLimit } from "@/lib/server/shared-limit";

const body = z
  .object({
    email: z.string().max(254),
    locale: z.enum(["de", "en", "ar"]),
    // Someone new: the page address they chose, an invite from a prepared page, an example to start
    // from, and the code of the invite link they came through (`ref`, not the prepared-page `invite`). `earlier`: the e-mail
    // address this form asked with before, and the word it got for it (server/held-name.ts).
    signUp: z
      .object({
        username: z.string().max(40),
        invite: z.string().max(64).optional(),
        start: startSchema.optional(),
        ref: z.string().max(16).optional(),
        earlier: z.object({ email: z.string().max(254), held: z.string().max(64) }).optional(),
      })
      .optional(),
  })
  .and(deviceBody);

/**
 * An answer sends an e-mail, so all three count once for the whole site (lib/server/shared-limit.ts). A person asks for
 * a code, maybe a second one when the first is slow: 10 per e-mail address in 15 minutes, counted together with the client
 * address, so that a stranger who types somebody else's e-mail address stops only themselves. Per client address 30, room
 * for a school, an office or a mobile network behind one shared address. And 20 e-mails to one address in ten minutes, a
 * code's life, whoever asks and whether it signs up or in (`sendCode`; each further server may add one before it learns).
 *
 * They hold for whoever comes this way. Supabase Auth itself also answers anybody with the public key of our pages: what
 * holds there are the project's own limits (Supabase dashboard, Auth, Rate Limits), not these.
 */
const ADDRESS_LIMIT = sharedLimit({ name: "auth-code-address", max: 30, windowMs: 15 * MINUTE });
const PAIR_LIMIT = sharedLimit({ name: "auth-code-pair", max: 10, windowMs: 15 * MINUTE });
const EMAIL_LIMIT = sharedLimit({ name: "auth-code-email", max: 20, windowMs: 10 * MINUTE });

type Otp = Parameters<Db["auth"]["signInWithOtp"]>[0];
type OtpError = NonNullable<Awaited<ReturnType<Db["auth"]["signInWithOtp"]>>["error"]>;

/**
 * Supabase's wait between two e-mails to one mailbox. Only a mailbox that has just had one meets it, so saying so would tell
 * a stranger that the address has an account. (The project's own share of e-mails has the same code and other words.)
 */
const justSent = (error: OtpError): boolean => error.code === "over_email_send_rate_limit" && error.message.includes("only request this after");

/**
 * Has Supabase send the e-mail; what went wrong, or null for the usual answer. That one also stands when the mailbox has
 * just had an e-mail or its 20: the last one's code is still good, and nobody has to wait because a stranger typed their
 * address. Counted is what went out: a request Supabase refuses sends nothing, so it must not use up somebody's share.
 */
async function sendCode(email: string, options: Otp["options"] & object): Promise<OtpError | null> {
  const place = EMAIL_LIMIT.hold("email", email);
  if (!place) {
    console.warn("auth code: no further e-mail to one address");
    return null;
  }
  try {
    const { error } = await anonServerSupabase().auth.signInWithOtp({ email, options });
    if (!error) await place.count();
    return error && !justSent(error) ? error : null;
  } finally {
    place.release();
  }
}

/** An answer other than the usual one, with a line for the log: never Supabase's own words, some of them repeat the address. */
function failed(what: "sign-up" | "sign-in", error: OtpError) {
  console.error(`${what} code failed`, error.code, error.status);
  return fail(error.status === 429 ? "tooManyAttempts" : "serverError");
}

/** The sign-in screens already say "too many attempts, wait a few minutes" for this error. */
const tooMany = (verdict: Extract<Verdict, { ok: false }>) =>
  Response.json({ ok: false, error: "tooManyAttempts" }, { status: 429, headers: retryHeaders(verdict) });

/** Who has a taken name: a sign-up that waits for its first page, or anybody else (no word about whom). Null: the database could not say. */
type Holder = { id: string; email: string; confirmed: boolean } | "else" | null;

/**
 * Whether a taken name is held by a sign-up that was never finished. The first code already makes the account with its
 * name, so "send a new code", or the form filled in once more, meets one's own name. Only an account without a page
 * counts: a finished one keeps the answer "taken", so nobody learns which address stands behind a name.
 */
async function holderOf(service: Db, username: string): Promise<Holder> {
  const holder = await service.from("profiles").select("id").eq("username", username).maybeSingle();
  if (holder.error) return null;
  if (!holder.data) return "else";
  const { id } = holder.data;
  const [site, account] = await Promise.all([service.from("sites").select("profile_id").eq("profile_id", id).maybeSingle(), service.auth.admin.getUserById(id)]);
  if (site.error || account.error) return null;
  return site.data === null ? { id, email: normalizeEmail(account.data.user.email ?? ""), confirmed: Boolean(account.data.user.email_confirmed_at) } : "else";
}

/**
 * Frees a name that this form gave to a sign-up with another e-mail address, mistyped and now put right: nobody has
 * confirmed it, and the word proves who made it (server/held-name.ts). That account waits on under a neutral name, as the
 * database gives one to an account made without (`handle_new_user`). False: it is not theirs to free. Null: no answer.
 */
async function freeOwnName(service: Db, username: string, holder: Exclude<Holder, null>, earlier: { email: string; held: string } | undefined): Promise<boolean | null> {
  if (holder === "else" || !earlier || holder.confirmed || holder.email !== normalizeEmail(earlier.email) || !holds(earlier.held, holder.email, username)) return false;
  const { error } = await service.from("profiles").update({ username: `user-${holder.id.replaceAll("-", "").slice(0, 10)}` }).eq("id", holder.id).eq("username", username);
  if (error) console.error("held name not freed", error.code);
  return error ? null : true;
}

/** Whether this e-mail address may sign up with this name. `known`: its own unfinished sign-up has it already. */
async function mayHave(service: Db, email: string, username: string, earlier: { email: string; held: string } | undefined): Promise<{ known: boolean } | { error: Parameters<typeof fail>[0] }> {
  const local = localUsernameStatus(username);
  if (local !== "ok") return { error: local };
  const { data: status, error: unknown } = await service.rpc("username_status", { candidate: username });
  // No answer is not "taken": nobody should give up their name because the database was busy.
  if (unknown) return { error: "serverError" };
  if (status === "ok") return { known: false };
  if (status === "reservedUsername" || status === "invalidUsername") return { error: status };
  const holder = await holderOf(service, username);
  if (holder === null) return { error: "serverError" };
  if (holder !== "else" && holder.email === email) return { known: true };
  const freed = await freeOwnName(service, username, holder, earlier);
  if (freed === null) return { error: "serverError" };
  return freed ? { known: false } : { error: "usernameTaken" };
}

/**
 * Sends a 6-digit code and a one-click link (valid 10 minutes). Someone new is checked first (blocked
 * address, page address, a page the team prepared for this email) and the account is created with
 * that address; it counts once the code is entered. The answer is the same whether or not the email
 * has an account (no account enumeration).
 */
export async function POST(request: Request) {
  if (!supabaseEnabled) return fail("serverError", 404);
  if (fromAnotherSite(request)) return fail("serverError", 403);
  const place = requestPlace(request.headers);
  const byAddress = await ADDRESS_LIMIT.take("address", place.ip);
  if (!byAddress.ok) return tooMany(byAddress);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("serverError", 400);
  const input = parsed.data;
  const email = normalizeEmail(input.email);
  if (!z.email().safeParse(email).success) return fail("invalidEmail");
  const byPair = await PAIR_LIMIT.take("pair", email, place.ip);
  if (!byPair.ok) return tooMany(byPair);
  const service = serviceSupabase();
  if (await isBlocked(service, place)) return fail("blocked");
  // The e-mail's link leads back here only on Linkyo's own hosts; from a creator's domain it leads to the site (ADR 0125).
  const origin = emailLinkOrigin(request);

  if (input.signUp) {
    const typed = normalizeUsername(input.signUp.username);
    let username = typed;
    // A page the team prepared for this address wins over the typed name (the email decides).
    const claim = await findPreparedAnywhere({ email, username, invite: input.signUp.invite, locale: input.locale });
    // Nobody knows whether a page waits for this address: nothing is sent, try again.
    if (claim.kind === "unanswered") return fail("serverError");
    if (claim.kind === "mismatch") return fail("inviteMismatch");
    if (claim.kind === "reserved") return fail("reservedForCreator");
    if (claim.kind === "match") username = claim.username;
    let name = await mayHave(service, email, username, input.signUp.earlier);
    if ("error" in name && name.error === "usernameTaken" && username !== typed) {
      // Somebody else has the address the team prepared: the typed one counts, unless it waits for another creator. (Asked
      // without the e-mail address, whose own page is the answer otherwise.)
      const { kind } = await findPreparedAnywhere({ email: "", username: typed, locale: input.locale });
      if (kind !== "none") return fail(kind === "reserved" ? "reservedForCreator" : "serverError");
      username = typed;
      name = await mayHave(service, email, username, input.signUp.earlier);
    }
    if ("error" in name) return fail(name.error);
    const { known } = name;

    // An invite link's code: a malformed one is dropped and never fails the sign-up. The database
    // attributes the account only if the code belongs to someone (handle_new_user).
    const ref = cleanRef(input.signUp.ref);
    const error = await sendCode(email, {
      // An account that waits for its first code gets another one; its name and its start are kept from the first time.
      shouldCreateUser: !known,
      ...(known ? {} : { data: { username, locale: input.locale, invite: input.signUp.invite, start: input.signUp.start, ref } }),
      // The emailed link carries the code too: the invite settles only where it was asked for.
      emailRedirectTo: `${origin}/api/auth/confirm?next=/${input.locale}/app/welcome${ref ? `&ref=${ref}` : ""}`,
    });
    if (error) {
      // The database refuses names that became taken a moment ago (see handle_new_user): by somebody else, or by the same
      // form sent twice at once, whose first request made the account and sent its code. Nobody could say: try again.
      if (error.status !== 429 && error.message.includes("Database error")) {
        const holder = await holderOf(service, username);
        if (holder === null) return fail("serverError");
        return holder !== "else" && holder.email === email ? json({ ok: true, pending: "code", held: emptyWord() }) : fail("usernameTaken");
      }
      return failed("sign-up", error);
    }
    return json({ ok: true, pending: "code", held: known ? emptyWord() : heldWord(email, username) });
  }

  const error = await sendCode(email, { shouldCreateUser: false, emailRedirectTo: `${origin}/api/auth/confirm?next=/${input.locale}/app` });
  // No account for this address: say the same as for one (no account enumeration).
  if (error && error.code !== "otp_disabled" && error.code !== "user_not_found") return failed("sign-in", error);
  return json({ ok: true, pending: "code" });
}
