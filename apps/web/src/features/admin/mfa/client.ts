import { browserSupabase } from "@/lib/supabase/browser";

/*
 * The browser's calls for the second step (H2.1): set an authenticator app up at Supabase, check a code, and tell our
 * database which factor is the member's. Nothing here is written to a log: not the key, not the code, not an error.
 *
 * `admin_me().mfa` alone says where a member stands. Supabase's own answer in the browser may come from an old session,
 * so it is never asked, and a confirmed factor is never removed here: only a reset by an owner does that.
 */

export type CodeError = "wrong" | "tooMany" | "network" | "off" | "blocked" | "session" | "failed";

const WORDS: Partial<Record<string, CodeError>> = {
  // The session is over (ended elsewhere, or by a reset): only a new sign-in helps.
  session_not_found: "session",
  session_expired: "session",
  refresh_token_not_found: "session",
  refresh_token_already_used: "session",
  no_authorization: "session",
  bad_jwt: "session",
  user_not_found: "session",
  mfa_verification_failed: "wrong",
  over_request_rate_limit: "tooMany",
  mfa_totp_enroll_not_enabled: "off",
  mfa_totp_verify_not_enabled: "off",
  // The account already has a confirmed factor: adding another needs that one.
  insufficient_aal: "blocked",
  too_many_enrolled_mfa_factors: "blocked",
};

interface AuthFailure {
  name?: string | undefined;
  code?: string | undefined;
  status?: number | undefined;
}

/** Pure, tested: an auth-js error as our word. */
export function codeError(error: AuthFailure | null): CodeError {
  if (!error) return "failed";
  // auth-js answers the server's `session_not_found` with an error of its own, without a code.
  if (error.name === "AuthSessionMissingError") return "session";
  const known = error.code === undefined ? undefined : WORDS[error.code];
  if (known) return known;
  if (error.status === 429) return "tooMany";
  // No answer at all: offline, or the connection broke.
  return error.status ? "failed" : "network";
}

/** What was thrown instead of answered, as little of it as `codeError` reads. */
const thrown = (error: unknown): AuthFailure => (typeof error === "object" && error !== null ? (error) : {});

/** Supabase drops a factor that was not confirmed within five minutes. */
const SETUP_TIME = 5 * 60_000;

export type Setup = { ok: true; id: string; secret: string; uri: string; until: number } | { ok: false; error: CodeError };

/** A new key for an authenticator app. Set-ups left unfinished go first; a confirmed factor is never touched. */
export async function startSetup(): Promise<Setup> {
  try {
    const { mfa } = browserSupabase().auth;
    const factors = await mfa.listFactors();
    if (factors.error) return { ok: false, error: codeError(factors.error) };
    // `all`: the list by kind (`totp`) holds confirmed factors only.
    for (const factor of factors.data.all) {
      if (factor.factor_type === "totp" && factor.status === "unverified") await mfa.unenroll({ factorId: factor.id });
    }
    const until = Date.now() + SETUP_TIME;
    const { data, error } = await mfa.enroll({ factorType: "totp", friendlyName: `Linkyo ${crypto.randomUUID().slice(0, 8)}`, issuer: "Linkyo" });
    if (error) return { ok: false, error: codeError(error) };
    return { ok: true, id: data.id, secret: data.totp.secret, uri: data.totp.uri, until };
  } catch (error) {
    return { ok: false, error: codeError(thrown(error)) };
  }
}

/** The network changed between question and answer (a phone leaving the Wi-Fi), or the question got old: ask again. */
const ASK_AGAIN = new Set(["mfa_ip_address_mismatch", "mfa_challenge_expired"]);

export async function verifyCode(factorId: string, code: string): Promise<{ ok: true } | { ok: false; error: CodeError }> {
  try {
    const verify = () => browserSupabase().auth.mfa.challengeAndVerify({ factorId, code });
    let { error } = await verify();
    if (error && ASK_AGAIN.has(error.code ?? "")) ({ error } = await verify());
    return error ? { ok: false, error: codeError(error) } : { ok: true };
  } catch (error) {
    return { ok: false, error: codeError(thrown(error)) };
  }
}

export type RegisterError = "mail" | "reset" | "network" | "failed";

/** Makes the factor just confirmed the member's own (`team_mfa_register`). Safe to repeat. */
export async function register(factorId: string): Promise<{ ok: true } | { ok: false; error: RegisterError }> {
  const { error, status } = await browserSupabase().rpc("team_mfa_register", { factor: factorId });
  if (!error) return { ok: true };
  if (error.message.includes("linkyo:mailCodeRequired")) return { ok: false, error: "mail" };
  if (error.message.includes("linkyo:resetRequired")) return { ok: false, error: "reset" };
  return { ok: false, error: status === 0 ? "network" : "failed" };
}
