import "server-only";

import type { Db } from "@/lib/supabase/server";

import { FRESH_DAYS } from "../limits";
import { freshByFeed, SEEN_COLUMNS } from "../rows";

/**
 * Tour dates from ticket providers (ADR 0104, "Follow-up: new shows"): the account's new shows, for the routes that
 * answer a FeedState (GET and POST /api/event-feeds, /api/event-feeds/sync). A show is new when a read after the
 * connect listed it for the first time (event_feed_seen, `at_connect` false) in the last FRESH_DAYS.
 *
 * Read with the client that acts as the signed-in account, so row-level security holds; the filter on the feed's
 * profile_id is needed anyway, because the team with customers.view may read every account's rows. At most the
 * account's own rows of one week, so the answer is small (5 artists, at most 100 shows each a read).
 *
 * Never fails a route: a database without the table (missingInDatabase, the hosted project before the migration) or
 * any other error reads as "nothing new", so the dashboard shows no mark rather than no tour dates.
 */
export async function readFresh(db: Db, account: string, now: Date = new Date()): Promise<Map<string, string[]>> {
  const since = new Date(now.getTime() - FRESH_DAYS * 86_400_000).toISOString();
  try {
    const { data, error } = await db
      .from("event_feed_seen")
      .select(SEEN_COLUMNS)
      .eq("event_feeds.profile_id", account)
      .eq("at_connect", false)
      .gte("first_seen_at", since);
    return error ? new Map() : freshByFeed(data);
  } catch {
    return new Map();
  }
}
