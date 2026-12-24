"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config";
import type { Database } from "./database.types";

/** Logging out may be followed at once by a page that loads itself anew (components/own-document.tsx): the request that ends the session on the server outlives it. */
const fetchToTheEnd: typeof fetch = (input, init) => fetch(input, typeof input === "string" && input.includes("/auth/v1/logout") ? { ...init, keepalive: true } : init);

/**
 * The browser's Supabase client: the session lives in first-party cookies (strictly necessary). In a
 * module of its own so that `./browser.ts` loads it, and Supabase's library with it, only with real
 * accounts (ADR 0008).
 */
export function createBrowserSupabase(): SupabaseClient<Database> {
  return createBrowserClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: { sameSite: "lax", secure: window.location.protocol === "https:", path: "/" },
    global: { fetch: fetchToTheEnd },
  });
}
