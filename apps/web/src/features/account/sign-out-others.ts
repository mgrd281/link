import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * `signedOutHere`: this device is not signed in any more, so nothing was ended. `sessionGone`: the same, and the library has
 * already forgotten the session, so nothing on the page can be saved: say so, then `logOut`. `serverError`: nobody knows; try
 * again.
 */
export type SignedOutOthers = { ok: true } | { ok: false; error: "signedOutHere" | "sessionGone" | "serverError" };

/** The answers with which Supabase says that this session is over: ended from another device, or the account is gone. */
const OVER = new Set([401, 403, 404]);
/** How long the button may be busy. The library itself waits for a silent server without end, and for a renewal half a minute. */
const ANSWER_MS = 8_000;

async function ask(auth: SupabaseClient["auth"]): Promise<SignedOutOthers> {
  // After half a minute without a renewal the library keeps that failure for a minute and asks nobody (auth-js 2.119.0). Whoever
  // presses wants to know now: it forgets the failure and asks again. Under another name one day, this does nothing.
  (auth as unknown as { lastRefreshFailure: null }).lastRefreshFailure = null;
  const { data, error: unread } = await auth.getSession();
  if (!data.session) {
    // The token had to be renewed and the server was not reached: nobody knows. Refused, or nothing kept here: over.
    return { ok: false, error: unread?.name === "AuthRetryableFetchError" ? "serverError" : "sessionGone" };
  }
  // The member's own token and no key: the call behind `signOut`, without the word it puts over the answer.
  const { error } = await auth.admin.signOut(data.session.access_token, "others");
  if (!error) return { ok: true };
  // "session_not_found" arrives as AuthSessionMissingError, with a status of its own.
  return { ok: false, error: error.name === "AuthSessionMissingError" || OVER.has(error.status ?? 0) ? "signedOutHere" : "serverError" };
}

/**
 * Ends every other session of the account; this one stays. An answer after `ANSWER_MS` is not waited for: asking again does
 * no harm. Not `auth.signOut({ scope: "others" })`: that one reports success also when this device's own session is over and
 * nothing was ended (auth-js 2.119.0).
 */
export async function endOtherSessions(auth: SupabaseClient["auth"]): Promise<SignedOutOthers> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<SignedOutOthers>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: "serverError" }), ANSWER_MS);
  });
  try {
    return await Promise.race([ask(auth), late]);
  } finally {
    clearTimeout(timer);
  }
}
