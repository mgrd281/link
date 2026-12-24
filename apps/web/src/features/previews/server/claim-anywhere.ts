import "server-only";

import { parsePage, parseTheme } from "@/features/creator/public-page";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

import { emailHash, findPrepared, forClaim, type ClaimResult } from "../claim";

/**
 * Who may take a prepared page over, asked of the code first and then of the database (H3.4). The database gets the
 * e-mail address only as its hash. "unanswered" is its own answer and never "none": an invited person must not end up
 * with an empty page because the database was busy.
 */
type Wanted = Parameters<typeof findPrepared>[0];
export type AnywhereClaim = ClaimResult | { kind: "unanswered" };

const UNANSWERED = { kind: "unanswered" } as const;
const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The page of a match, in the asked language or the first there is; "unanswered" when nothing of it can be read. */
function matched(found: Record<string, unknown>, locale: string): AnywhereClaim {
  const { slug, username } = found;
  if (typeof slug !== "string" || typeof username !== "string") return UNANSWERED;
  const pages = record(found.pages);
  const first = [locale, "de", "en", "ar"].find((known) => Object.hasOwn(pages, known));
  const page = first ? parsePage(pages[first]) : null;
  if (!page) return UNANSWERED;
  return {
    kind: "match",
    slug,
    username,
    theme: parseTheme(found.theme),
    page: forClaim({ ...page, profile: { ...page.profile, username } }, { verified: found.verified === true }),
  };
}

/** What the pages in the database say; "none" on a database without them. `signal`: when to stop waiting (default 4 s). */
export async function claimInDatabase(input: Wanted, signal: AbortSignal = AbortSignal.timeout(4000)): Promise<AnywhereClaim> {
  try {
    const { data, error } = await serviceSupabase()
      .rpc("prepared_claim", { invite: input.invite ?? "", email_sha256: emailHash(input.email), wanted: input.username })
      .abortSignal(signal);
    if (error) return missingInDatabase(error) ? { kind: "none" } : UNANSWERED;
    const found = record(data);
    if (found.kind === "none" || found.kind === "reserved" || found.kind === "mismatch") return { kind: found.kind };
    return found.kind === "match" ? matched(found, input.locale) : UNANSWERED;
  } catch {
    return UNANSWERED;
  }
}

/** The code's pages first, then the database's. */
export async function findPreparedAnywhere(input: Wanted): Promise<AnywhereClaim> {
  const own = findPrepared(input);
  if (own.kind !== "none" || !supabaseEnabled) return own;
  return claimInDatabase(input);
}
