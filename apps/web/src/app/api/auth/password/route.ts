import * as z from "zod";

import { deviceBody, fail, isBlocked, json, recordSignIn, sessionIdOf } from "@/features/account/server/auth";
import { ensureFirstSite } from "@/features/account/server/first-site";
import { normalizeEmail } from "@/features/account/username";
import { supabaseEnabled } from "@/lib/supabase/config";
import { anonServerSupabase, serviceSupabase } from "@/lib/supabase/server";
import { MINUTE, rateLimit, retryHeaders, valueKey, type Verdict } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { fromAnotherSite } from "@/lib/server/other-site";
import { sharedLimit } from "@/lib/server/shared-limit";

const body = z.object({ email: z.string().max(254), password: z.string().min(1).max(200) }).and(deviceBody);

/** After this many failed sign-ins within 15 minutes, an address waits (the same rule as codes). */
const MAX_FAILURES = 8;

/**
 * As for codes (/api/auth/verify): 8 tries per e-mail address and 40 per client address in 15
 * minutes, every try counted, also for addresses without an account; the client address for the whole
 * site, the e-mail address in this server's memory alone.
 */
const ADDRESS_LIMIT = sharedLimit({ name: "auth-password-address", max: 40, windowMs: 15 * MINUTE });
const EMAIL_LIMIT = rateLimit({ name: "auth-password-email", max: MAX_FAILURES, windowMs: 15 * MINUTE });

/** The sign-in screen already says "too many attempts, wait a few minutes" for this error. */
const tooMany = (verdict: Extract<Verdict, { ok: false }>) =>
  Response.json({ ok: false, error: "tooManyAttempts" }, { status: 429, headers: retryHeaders(verdict) });

/**
 * Signs in with e-mail and password, on the server like the code sign-in, so the security log
 * records it and blocked addresses and suspended accounts are refused. Only accounts made with a
 * password have one (the team, set up in the Supabase dashboard); sign-up stays passwordless.
 * A wrong e-mail and a wrong password get the same answer (no account enumeration).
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
  const byEmail = EMAIL_LIMIT.take(valueKey("email", email));
  if (!byEmail.ok) return tooMany(byEmail);
  const service = serviceSupabase();
  if (await isBlocked(service, place)) return fail("blocked");
  const { data: failures } = await service.rpc("recent_failures", { email });
  if (typeof failures === "number" && failures >= MAX_FAILURES) return fail("tooManyAttempts");

  const { data, error } = await anonServerSupabase().auth.signInWithPassword({
    email,
    password: input.password,
  });
  if (error) {
    if (error.status === 429) return fail("tooManyAttempts");
    await recordSignIn(service, { email, result: "failed", place, device: input });
    return fail("wrongPassword");
  }

  const { data: profile, error: readError } = await service
    .from("profiles")
    .select("status")
    .eq("id", data.user.id)
    .maybeSingle<{ status: string }>();
  if (readError) {
    // A failed read says nothing about the account (never "suspended"): no session, try again.
    // Only the session just opened ends (scope local): the account's other devices stay signed in.
    await service.auth.admin.signOut(data.session.access_token, "local").catch(() => undefined);
    return fail("serverError", 502);
  }
  if (profile?.status !== "active") {
    await service.auth.admin.signOut(data.session.access_token).catch(() => undefined);
    await recordSignIn(service, { email, result: "failed", place, device: input });
    return fail("suspended");
  }
  // false: whether a prepared page waits could not be told (H3.4); as for a failed read above.
  if (!(await ensureFirstSite(service, data.user))) {
    await service.auth.admin.signOut(data.session.access_token, "local").catch(() => undefined);
    return fail("serverError", 502);
  }
  await recordSignIn(service, {
    email,
    result: "success",
    place,
    device: input,
    sessionId: sessionIdOf(data.session.access_token),
  });
  return json({
    ok: true,
    session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
  });
}
