/**
 * Every number of the fan list (ADR 0122), in one place. SQL holds none of them but FAN_UNSUBSCRIBED_DAYS: the
 * routes pass the others into `fan_subscribe` (supabase/migrations/20261212110000_fan_list.sql), so a change here is
 * a change everywhere. limits.test.ts reads the newest migration that defines `fans_sweep` and `my_fan_counts`.
 */

/** Addresses one account's list holds at most (pending and confirmed), on every plan: generous, and a ceiling. */
export const FAN_LIST_CAP = 10_000;

/** Days a confirmation link works; an unconfirmed address is deleted after that (the nightly `fans_sweep`). */
export const FAN_CONFIRM_DAYS = 7;

/** Minutes between two confirmation e-mails to one address for one page (asking again sooner sends none). */
export const FAN_RESEND_MINUTES = 10;

/** New addresses one page takes per hour, counted in the database (every server instance shares it). */
export const FAN_PAGE_HOURLY = 100;

/** Days an unsubscribed row (no address any more, only "someone left") is kept for the creator's numbers. Mirrored in SQL. */
export const FAN_UNSUBSCRIBED_DAYS = 30;

/** The routes' first layer (ADR 0090): counted in this server instance's memory, per window of an hour. */
export const FAN_ROUTE_LIMITS = {
  /** Sign-ups from one client address (a whole household or office shares one). */
  address: 10,
  /** Sign-ups on one page (all visitors together), before the database's FAN_PAGE_HOURLY. */
  page: 60,
  /** Sign-ups of one e-mail address, on any page. */
  email: 5,
  /** Confirming and unsubscribing from one client address. */
  links: 30,
} as const;

/** The longest form a sign-up posts (one address and four short fields): anything larger is refused unread. */
export const FAN_MAX_BODY = 2 * 1024;

/** Rows the dashboard's list shows before "Show more" (the export always holds all of them). */
export const FAN_LIST_PAGE = 50;
