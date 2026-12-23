/**
 * What the team's side of the bookings shares between the console, its route and the database (ADR 0110 §15, programme
 * B8). Mirrors supabase/migrations/20261225100000_booking_team.sql; contract.test.ts reads it and compares. Pure: the
 * console's bundle and the route both carry it.
 */

/** Why the team opens a visitor's contact or cancels a booking: a closed list, so no personal word reaches the log. */
export const TEAM_REASONS = ["visitor_asked", "creator_asked", "abuse", "legal"] as const;
export type TeamReason = (typeof TEAM_REASONS)[number];

/** How often one member may open a contact, and search by address, in 60 minutes (`linkyo:limit`, `team_hour`). */
export const TEAM_HOUR_LIMIT = 30;
/** The longest window of `admin_bookings_summary`: older bookings are partly purged, so more days would count too few. */
export const SUMMARY_MAX_DAYS = 30;
/** How many bookings `admin_booking_find` lists (`total` says how many there are). */
export const FIND_MAX = 50;

/** The `error` words of POST /api/admin/bookings; `reason` holds the detail of `limit` and `state`, `field` that of `invalid`. */
export type TeamBookingError =
  | "invalid"
  | "tooLarge"
  | "unauthorized"
  | "forbidden"
  | "mfaRequired"
  | "stepUpRequired"
  | "notFound"
  | "notYourself"
  | "state"
  | "too_late"
  | "limit"
  | "rateLimited"
  | "busy_retry"
  | "unavailable"
  | "failed";
