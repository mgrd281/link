import { supabaseEnabled } from "@/lib/supabase/config";

import type { KnownUsername, UsernameStatus } from "./types";
import { localUsernameStatus, normalizeUsername } from "./username";

/** How long typing rests before the server is asked. */
export const CHECK_DELAY = 400;

const ANSWERS: readonly unknown[] = ["ok", "usernameTaken", "reservedUsername", "invalidUsername"] satisfies UsernameStatus[];

/**
 * Asks whether an address is free (`GET /api/username`, ADR 0130). Format and reserved names are known here, without a
 * question. "unknown" is no error: nothing is shown, the form goes on, and the server decides when it is sent. Loads no
 * Supabase client, so the home page may use it.
 */
export async function checkUsername(input: string, signal?: AbortSignal): Promise<KnownUsername> {
  const local = localUsernameStatus(input);
  if (local !== "ok") return local;
  if (!supabaseEnabled) return "unknown";
  try {
    const response = await fetch(`/api/username?name=${encodeURIComponent(normalizeUsername(input))}`, signal ? { signal } : {});
    if (!response.ok) return "unknown";
    const { status } = (await response.json()) as { status?: unknown };
    return ANSWERS.includes(status) ? (status as UsernameStatus) : "unknown";
  } catch {
    return "unknown";
  }
}
