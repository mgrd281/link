"use client";

import { loadBrowserSupabase } from "./browser";
import { supabaseEnabled } from "./config";
import { hasSessionCookie } from "./session-cookie";

/**
 * The signed-in user's access token, for our own API routes (sent as `Authorization: Bearer …`).
 * Null in demo mode and when nobody is signed in; without the session cookie at once, with no library loaded (ADR 0137).
 */
export async function accessToken(): Promise<string | null> {
  if (!supabaseEnabled || !hasSessionCookie()) return null;
  const { data } = await (await loadBrowserSupabase()).auth.getSession();
  return data.session?.access_token ?? null;
}
