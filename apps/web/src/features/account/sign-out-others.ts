import type { SupabaseClient } from "@supabase/supabase-js";

export type SignedOutOthers = { ok: true } | { ok: false; error: "signedOutHere" | "serverError" };

/** The answers with which Supabase says that this session is over: ended from another device, or the account is gone. */
const OVER = new Set([401, 403, 404]);

/**
 * Ends every other session of the account; this one stays. `signedOutHere`: this device is not signed in any more, so
 * nothing was ended. Not `auth.signOut({ scope: "others" })`: that one reports success in this very case (auth-js 2.119.0).
 */
export async function endOtherSessions(auth: SupabaseClient["auth"]): Promise<SignedOutOthers> {
  const { data, error: unread } = await auth.getSession();
  // The token had to be renewed and the server was not reached: nobody knows. Without a session there is nothing to ask with.
  if (!data.session) return { ok: false, error: unread?.name === "AuthRetryableFetchError" ? "serverError" : "signedOutHere" };
  // The member's own token and no key: the call behind `signOut`, without the word it puts over the answer.
  const { error } = await auth.admin.signOut(data.session.access_token, "others");
  if (!error) return { ok: true };
  // "session_not_found" arrives as AuthSessionMissingError, with a status of its own.
  return { ok: false, error: error.name === "AuthSessionMissingError" || OVER.has(error.status ?? 0) ? "signedOutHere" : "serverError" };
}
