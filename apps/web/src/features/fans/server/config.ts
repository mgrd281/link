import "server-only";

import { readEmailTransport } from "@/features/email/send";
import { supabaseEnabled } from "@/lib/supabase/config";

/**
 * Whether creator pages take sign-ups to a fan list (ADR 0122). Three things together:
 * - real accounts (the list lives in the database);
 * - the server switch LINKYO_FANS=on (exactly "on"; never NEXT_PUBLIC_: the browser only learns of it through the
 *   form being on a page);
 * - e-mail that really goes out: a sign-up is only complete once the visitor clicks the link we mail, so without a
 *   delivering transport the form would promise an e-mail that never comes. "tem" (Scaleway, production once the
 *   sending domain is set up) or, outside Vercel, "capture" (the tests' mailbox).
 * Off, real pages leave sign-up blocks out (public-page.ts), the dashboard's Add sheet does not offer them, and the
 * routes answer "unavailable". Unsubscribing never depends on it: a fan can always leave a list.
 */
export function fanListEnabled(env: Record<string, string | undefined> = process.env, accounts: boolean = supabaseEnabled): boolean {
  if (!accounts || env.LINKYO_FANS !== "on") return false;
  let transport: ReturnType<typeof readEmailTransport>;
  try {
    transport = readEmailTransport(env.EMAIL_TRANSPORT);
  } catch {
    return false;
  }
  if (transport === "tem") return true;
  return transport === "capture" && !env.VERCEL;
}
