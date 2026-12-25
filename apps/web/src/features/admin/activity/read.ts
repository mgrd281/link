import { browserSupabase } from "@/lib/supabase/browser";

import { missingFunction } from "../billing";
import { FORBIDDEN, inTime, refreshLive, withTeam } from "../live";
import { mfaRefusal } from "../mfa/answers";
import { backToGate } from "../mfa/step-up";
import type { ActivityEvent } from "../types";
import { picks, searchText, type ActivityQuery } from "./groups";

/**
 * The team's activity log, page by page: `admin_activity_page` (20261228100000_activity_pages.sql). A database without it
 * gives its last 300 entries, which are searched and filtered here by the same rules, and `partial` says so.
 */

export interface ActivityRequest extends ActivityQuery {
  /** `next` of the page before this one. */
  before?: string | null | undefined;
  /** Entries on a page, 100 at most. */
  rows?: number | undefined;
}

export interface ActivityPage {
  events: ActivityEvent[];
  /** Where the next page starts; null on the last one. */
  next: string | null;
  /** How many of the newest entries were looked at when older ones exist that this database cannot give; else null. */
  partial: number | null;
}

export const PAGE_ROWS = 50;
/** What `admin_activity` is asked for in its place. */
const RECENT_ROWS = 300;

/** Known for as long as this page is loaded: a database without the function is asked for it once. */
let missing = false;

const unreadable = () => new Error("activity: not readable");

/** The entries of an answer; throws when one of them is none, so that no half-read log is shown as the log. */
function entries(rows: unknown): ActivityEvent[] {
  if (!Array.isArray(rows)) throw unreadable();
  return rows.map((row: unknown) => {
    const { id, at, actor, action, target, targetId } = (row ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || typeof at !== "string" || Number.isNaN(Date.parse(at))) throw unreadable();
    if (typeof actor !== "string" || typeof action !== "string" || typeof target !== "string") throw unreadable();
    // The database may name an action this build does not know: the screens then show its raw name.
    return { id, at, actor, action: action as ActivityEvent["action"], target, targetId: typeof targetId === "string" ? targetId : null };
  });
}

/** The database refused this member the log; the console looked once who they are by now. Over with the next answer. */
let lookedAgain = false;
// The refusal was one member's: a sign-out ends it too.
withTeam({
  refresh: () => Promise.resolve(),
  forget: () => {
    lookedAgain = false;
  },
});

/**
 * What the database refused: the gate takes over when it was for want of the second step, and when the member is not on
 * the team any more or has another role. The read has failed either way.
 */
function refused(error: { message: string; code?: string }): Error {
  // Not awaited: the gate reads the whole team again, and this answer is part of that. Once only: the log is read with it.
  if (mfaRefusal(error) === "mfaRequired") void backToGate();
  else if (error.code === FORBIDDEN && !lookedAgain) {
    lookedAgain = true;
    void refreshLive();
  }
  return unreadable();
}

/** One page of the log, newest first. Throws when it could not be read: a failure is never an empty log. */
export async function readActivity({ before, rows = PAGE_ROWS, ...query }: ActivityRequest): Promise<ActivityPage> {
  const supabase = browserSupabase();
  if (!missing) {
    const search = searchText(query.search);
    const answer = supabase.rpc("admin_activity_page", {
      max_rows: rows,
      // The id of an entry leaves the database as text; those of a log stay far below 2^53.
      ...(before ? { before_id: Number(before) } : {}),
      ...(query.kinds?.length ? { kinds: [...query.kinds] } : {}),
      ...(search ? { search_text: search } : {}),
      ...(search && query.actors?.length ? { actors: [...query.actors] } : {}),
      ...(query.about ? { about_id: query.about.id } : {}),
    });
    const { data, error } = await inTime(answer);
    if (error === null) {
      lookedAgain = false;
      const page = (data ?? {}) as { rows?: unknown; next?: unknown };
      if (page.next !== null && typeof page.next !== "string") throw unreadable();
      return { events: entries(page.rows), next: page.next, partial: null };
    }
    if (!missingFunction(error)) throw refused(error);
    missing = true;
  }
  // In the middle of the log there is no way on without the function: its entries would come from the top again.
  if (before) throw unreadable();
  const { data, error } = await inTime(supabase.rpc("admin_activity", { max_rows: RECENT_ROWS }));
  if (error) throw refused(error);
  const recent = entries(data);
  return { events: recent.filter((event) => picks(event, query)), next: null, partial: recent.length >= RECENT_ROWS ? RECENT_ROWS : null };
}
