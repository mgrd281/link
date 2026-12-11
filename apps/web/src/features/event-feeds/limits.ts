/**
 * Tour dates from ticket providers (ADR 0104): every number of the feature in one place. The server passes most of them
 * to the SQL functions of supabase/migrations/20261207100000_event_feeds.sql as arguments, so SQL holds no copy of them.
 * Two are mirrored in SQL and compared by limits.test.ts, which reads the newest migration that defines each function:
 * FEED_SWEEP_DAYS (`interval '7 days'` in event_feeds_sweep) and FEED_STALE_DAYS (the upper bound of the clamp in
 * public_event_feeds, which a caller can only shorten). Safe for client code: plain numbers, no server import.
 */

/** A feed is read again after 6 hours (event_feed_store adds up to 30 minutes, so feeds spread over the hours). */
export const FEED_INTERVAL_HOURS = 6;
/** Connected artists per account, on every plan (an abuse and quota cap, not a plan limit; the answer `tooMany` names it). */
export const FEEDS_PER_ACCOUNT = 5;
/** A connect not yet on the saved page counts towards the cap this long (an open sheet, a cancelled try). */
export const FEED_RECENT_MINUTES = 60;
/** Passed to public_event_feeds: older reads are not shown. Mirrored: SQL clamps the argument to 1–14 days. */
export const FEED_STALE_DAYS = 14;
/** Mirrored: event_feeds_sweep deletes a feed no page has named for this long (`interval '7 days'`). */
export const FEED_SWEEP_DAYS = 7;
/** The sync share of the provider's daily quota (5,000 calls a day by default; unverified, blocker E7). */
export const SYNC_DAILY_CALLS = 4_000;
/** The interactive share: lookups, connects and "update now". Both shares together stay 500 under the quota. */
export const INTERACTIVE_DAILY_CALLS = 500;
/** Per account and UTC day, interactive calls and the refresh on open together. */
export const ACCOUNT_DAILY_CALLS = 100;
/** The most feeds one run of the job takes (a ceiling, not a promise). */
export const SYNC_BATCH = 150;
/** Feeds claimed at a time, so nothing is leased that the run cannot reach. */
export const SYNC_CHUNK = 12;
/** Calls to the provider in flight at once. */
export const SYNC_CONCURRENCY = 3;
/** One token bucket for the whole run (the provider allows 5 a second; unverified, blocker E7). */
export const SYNC_RATE_PER_SECOND = 4;
/** The job claims no new chunk after this (the route's maxDuration is 60 s). */
export const SYNC_BUDGET_MS = 45_000;
/** How long a claimed feed is leased to one run or one tap. */
export const LEASE_SECONDS = 300;
/** "Update now" at most every 5 minutes per feed (failures count too). */
export const SYNC_NOW_GAP_SECONDS = 300;
/** A provider call that takes longer than this fails as `timeout`. */
export const UPSTREAM_TIMEOUT_MS = 8_000;
/** The dashboard refreshes an older feed once on open (6 h, plus up to 30 min, plus slack). */
export const STALE_REFRESH_HOURS = 8;
/**
 * A show a read after the connect listed for the first time is "new" this long (the creator's mark in the feed panel;
 * ADR 0104, "Follow-up: new shows"). The routes pass the bound when they read event_feed_seen; SQL holds no copy.
 */
export const FRESH_DAYS = 7;
