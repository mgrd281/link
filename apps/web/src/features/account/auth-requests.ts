import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabase/config";

import type { CodeRequest, DeviceInfo, Result } from "./types";

/**
 * What sign-up and sign-in ask the server for, without the Supabase library (ADR 0137): the deferred store asks these
 * while nobody is signed in, the real one all the time, so there is one way to ask.
 */

/** Our routes' answer: a correct code or password brings the session the browser then takes over. */
export type ServerResult = Result & { session?: { access_token: string; refresh_token: string } };
export type DeviceContext = () => Promise<{ device: DeviceInfo; deviceId: string; signature?: string }>;

export async function postAuth(path: string, body: object, device: DeviceContext): Promise<ServerResult> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, ...(await device()) }),
    });
    return (await response.json()) as ServerResult;
  } catch {
    return { ok: false, error: "serverError" };
  }
}

/** What our server needs to know about a new account (the page itself is built there). */
export function codeBody(input: CodeRequest) {
  return {
    email: input.email,
    locale: input.locale,
    signUp: input.signUp ? { username: input.signUp.username, invite: input.signUp.invite, start: input.signUp.start, ref: input.signUp.ref, earlier: input.signUp.earlier } : undefined,
  };
}

/**
 * Who invited this visitor: the public page name behind a code, which the database tells anybody who asks with it
 * (`referral_inviter`). Null for a code nobody has, and when nobody could say.
 */
export async function askInviter(code: string): Promise<{ name: string | null } | null> {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/referral_inviter`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        // The older kind of key is a token and is sent as one too, as supabase-js does; the new kind is not.
        ...(SUPABASE_PUBLISHABLE_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}` }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code }),
    });
    const data: unknown = response.ok ? await response.json() : null;
    if (typeof data !== "object" || data === null) return null;
    const { name } = data as { name?: unknown };
    return { name: typeof name === "string" && name ? name : null };
  } catch {
    return null;
  }
}
