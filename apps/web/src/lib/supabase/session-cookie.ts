/**
 * Real accounts keep their session in a first-party cookie (`sb-<project>-auth-token`, split into `.0`, `.1` when long),
 * written by Supabase's own library and by our routes. Where it is missing nobody is signed in, and none of the account's
 * code has to load to find that out (ADR 0137).
 */
export const SESSION_COOKIE = /(?:^|;\s*)sb-[^=;]+-auth-token(?:\.\d+)?=/;

const readable = (): string => {
  try {
    return document.cookie;
  } catch {
    // A frame that may not read cookies has no session either.
    return "";
  }
};

/** Whether this browser holds a session: it may be over, which only the account's code can tell. */
export const hasSessionCookie = (cookie: string = readable()): boolean => SESSION_COOKIE.test(cookie);
