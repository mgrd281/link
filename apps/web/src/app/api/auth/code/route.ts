import * as z from "zod";

import { deviceBody, fail, isBlocked, json } from "@/features/account/server/auth";
import { cleanRef } from "@/features/account/server/referrals";
import { startSchema } from "@/features/account/server/first-site";
import { localUsernameStatus, normalizeEmail, normalizeUsername } from "@/features/account/username";
import { findPrepared } from "@/features/previews/claim";
import { supabaseEnabled } from "@/lib/supabase/config";
import { anonServerSupabase, serviceSupabase } from "@/lib/supabase/server";
import { MINUTE, retryHeaders, type Verdict } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { sharedLimit } from "@/lib/server/shared-limit";

const body = z
  .object({
    email: z.string().max(254),
    locale: z.enum(["de", "en", "ar"]),
    // Someone new: the page address they chose, an invite from a prepared page, an example to start
    // from, and the code of the invite link they came through (`ref`, not the prepared-page `invite`).
    signUp: z
      .object({ username: z.string().max(40), invite: z.string().max(64).optional(), start: startSchema.optional(), ref: z.string().max(16).optional() })
      .optional(),
  })
  .and(deviceBody);

/**
 * Each answer sends an e-mail, so all three count once for the whole site (lib/server/shared-limit.ts). A person asks for
 * a code, maybe a second one when the first is slow: 10 per e-mail address in 15 minutes, counted together with the client
 * address, so that a stranger who types somebody else's e-mail address stops only themselves (Supabase Auth adds its own
 * wait per mailbox). Per client address 30, room for a school, an office or a mobile network behind one shared address.
 * And 20 e-mails to one address in ten minutes, a code's life, whoever asks (`hadEnough`).
 */
const ADDRESS_LIMIT = sharedLimit({ name: "auth-code-address", max: 30, windowMs: 15 * MINUTE });
const PAIR_LIMIT = sharedLimit({ name: "auth-code-pair", max: 10, windowMs: 15 * MINUTE });
const EMAIL_LIMIT = sharedLimit({ name: "auth-code-email", max: 20, windowMs: 10 * MINUTE });

/**
 * Whether an address has had its e-mails, whoever asked for them. The answer is then the usual one: the last e-mail's code
 * is still good, and nobody has to wait because a stranger typed their address. Sign-ups and sign-ins count apart: a
 * sign-in for an address without an account sends nothing, so it must not use up what somebody's first code needs.
 */
async function hadEnough(email: string, asked: "sign-up" | "sign-in"): Promise<boolean> {
  const verdict = await EMAIL_LIMIT.take("email", `${asked}\n${email}`);
  if (!verdict.ok) console.warn("auth code: no further e-mail to one address");
  return !verdict.ok;
}

/** The sign-in screens already say "too many attempts, wait a few minutes" for this error. */
const tooMany = (verdict: Extract<Verdict, { ok: false }>) =>
  Response.json({ ok: false, error: "tooManyAttempts" }, { status: 429, headers: retryHeaders(verdict) });

/**
 * Sends a 6-digit code and a one-click link (valid 10 minutes). Someone new is checked first (blocked
 * address, page address, a page the team prepared for this email) and the account is created with
 * that address; it counts once the code is entered. The answer is the same whether or not the email
 * has an account (no account enumeration).
 */
export async function POST(request: Request) {
  if (!supabaseEnabled) return fail("serverError", 404);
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
  const origin = new URL(request.url).origin;
  const auth = anonServerSupabase().auth;

  if (input.signUp) {
    let username = normalizeUsername(input.signUp.username);
    // A page the team prepared for this address wins over the typed name (the email decides).
    const claim = findPrepared({ email, username, invite: input.signUp.invite, locale: input.locale });
    if (claim.kind === "mismatch") return fail("inviteMismatch");
    if (claim.kind === "reserved") return fail("reservedForCreator");
    if (claim.kind === "match") username = claim.username;
    const local = localUsernameStatus(username);
    if (local !== "ok") return fail(local);
    const { data: status, error: unknown } = await service.rpc("username_status", { candidate: username });
    // No answer is not "taken": nobody should give up their name because the database was busy.
    if (unknown) return fail("serverError");
    if (status !== "ok") return fail(status === "reservedUsername" || status === "invalidUsername" ? status : "usernameTaken");

    // An invite link's code: a malformed one is dropped and never fails the sign-up. The database
    // attributes the account only if the code belongs to someone (handle_new_user).
    const ref = cleanRef(input.signUp.ref);
    if (await hadEnough(email, "sign-up")) return json({ ok: true, pending: "code" });
    const { error } = await auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        data: { username, locale: input.locale, invite: input.signUp.invite, start: input.signUp.start, ref },
        // The emailed link carries the code too: the invite settles only where it was asked for.
        emailRedirectTo: `${origin}/api/auth/confirm?next=/${input.locale}/app/welcome${ref ? `&ref=${ref}` : ""}`,
      },
    });
    if (error) {
      if (error.status === 429) return fail("tooManyAttempts");
      // The database refuses names that became taken a moment ago (see handle_new_user).
      if (error.message.includes("Database error")) return fail("usernameTaken");
      console.error("sign-up code failed", error.code, error.message);
      return fail("serverError");
    }
    return json({ ok: true, pending: "code" });
  }

  if (await hadEnough(email, "sign-in")) return json({ ok: true, pending: "code" });
  const { error } = await auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}/api/auth/confirm?next=/${input.locale}/app` },
  });
  if (error?.status === 429) return fail("tooManyAttempts");
  // No account for this address: say the same as for one (no account enumeration).
  if (error && error.code !== "otp_disabled" && error.code !== "user_not_found") {
    console.error("sign-in code failed", error.code, error.message);
    return fail("serverError");
  }
  return json({ ok: true, pending: "code" });
}
