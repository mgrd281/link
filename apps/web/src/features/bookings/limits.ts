/**
 * The numbers of bookings (ADR 0110 §3, §5, §8, §10–§12, §17): caps, windows and lifetimes. The database enforces
 * them; its function public.booking_limit(name) holds the same table under the same names in snake_case
 * (supabase/migrations/20261220100000_bookings.sql, last replaced in 20270103100000_booking_withdrawal.sql). The app reads
 * them from here, never from a literal of its own: the forms' counters, the routes' limits that only the server counts
 * (`manageCodeTriesHour`), the words that name a time ("the code is valid for 10 minutes"). limits.test.ts compares
 * this table with the newest migration that defines booking_limit, so a change lands in both in one commit.
 */
export const BOOKING_LIMITS = {
  // Who may book without a code (§10). Above these the booking becomes a hold that the e-mailed code confirms.
  /** Bookings a day (Berlin) from one IP key at one account. */
  ipAccountDay: 5,
  /** Bookings a day from one IP key across all accounts. */
  ipGlobalDay: 15,
  /** Upcoming bookings of one e-mail address at one account. */
  emailAccountUpcoming: 3,
  /** Bookings a day at one account. */
  accountDay: 100,
  // Refused outright (`linkyo:limit`, 429).
  /** Open holds of one IP key at one account. */
  openHoldsIpAccount: 3,
  /** Open holds at one account: the sixth is refused. */
  openHoldsAccount: 5,
  /** Bookings a day of one e-mail address across all accounts (the global per-address cap). */
  emailGlobalDay: 10,
  /** E-mails a day to the people an owner enters by hand (§5). */
  ownerEmailsDay: 20,
  /** The same for an account younger than `ownerNewAccountDays`. */
  ownerEmailsDayNew: 5,
  ownerNewAccountDays: 7,
  /** The owner's "Erneut senden" of one booking's e-mails a day (Berlin); each send counts against `emailGlobalDay`. */
  ownerResendsBookingDay: 3,
  /** "Send my link again": e-mails a day to one address, and requests an hour from one IP key (§9). */
  linkResendEmailDay: 3,
  linkResendIpHour: 10,
  /** Manage-code tries an hour for one reference (§9; counted by the route through booking_limit_take). */
  manageCodeTriesHour: 5,
  // The hold's code (§8).
  /** How long a code is valid. */
  holdCodeMinutes: 10,
  /** Wrong tries, kept across resends. */
  holdCodeTries: 5,
  /** Sends of one hold's code: the first and three resends. */
  holdCodeSends: 4,
  /** "Mehr Zeit": once, for this many minutes. */
  holdExtensions: 1,
  holdExtensionMinutes: 10,
  // The owner's notification address (§11).
  notifyCodeMinutes: 10,
  notifyCodeTries: 5,
  notifyCodeSendsDay: 3,
  // Sizes of the offer (§3).
  maxPlaces: 6,
  maxServices: 20,
  /** Durations of one service. */
  maxOptions: 8,
  /** Ranges of one weekday or one date. */
  maxRangesPerDay: 6,
  // Requests (§5): a request lapses at least(t + 24 h, start − 30 min) and is refused under 15 minutes.
  requestHours: 24,
  requestMarginMinutes: 30,
  requestMinMinutes: 15,
  // The outbox (§12).
  /** A first send is leased to its route this long before the job may take it. */
  firstSendLeaseSeconds: 120,
  /** A reminder is written only when it is due at least this far ahead. */
  reminderLeadMinutes: 5,
  /** And sent no later than this before the start. */
  reminderCutoffMinutes: 15,
  /** The visitor may correct the e-mail address this long after booking. */
  correctMinutes: 15,
  /** At most this many tries of one e-mail; a transient failure waits 1, 5, 15, 60 and 60 minutes in between. */
  sendTries: 6,
  /** A resent link's e-mail expires after this. */
  linkResendExpiryMinutes: 60,
  /** One availability request spans fewer days than this. */
  availabilityMaxDays: 31,
  // Privacy (§17).
  /** Days the offer stays up after a new AVV version until the owner accepts it. */
  dpaGraceDays: 30,
  /** The purge: never-confirmed holds after 1 day, closed bookings after 30, finished outbox rows after 7, counters after 1. */
  purgeHoldDays: 1,
  purgeClosedDays: 30,
  purgeOutboxDays: 7,
  purgeLimitsDays: 1,
  // Busy calendars and the feed (§13).
  /** Calendars of one account. */
  maxCalendars: 3,
  /** Calendars added a day (24 hours) by one account, removals or not. */
  calendarAddsDay: 10,
  /** The job reads every calendar this often; a visitor's slot read schedules a refresh once it is this old. */
  calendarReadMinutes: 15,
  /** A calendar without a good read this long is stale (the note; with busy_stale "closed" every slot closes). */
  calendarStaleMinutes: 30,
  /** The owner gets one e-mail a day once a calendar has had no good read this long. */
  calendarAlertHours: 6,
  /** The owner's "Neu lesen" of one calendar at most this often. */
  calendarManualReadSeconds: 60,
  /** Busy times kept of one calendar. */
  calendarMaxSpans: 5000,
  /** The read window reaches this many days past the furthest bookable day. */
  calendarWindowExtraDays: 8,
  /** The feed holds everything upcoming and the bookings of this many past days. */
  feedPastDays: 30,
  // "Vertrag widerrufen" (§§ 355, 356a BGB). The six limits a day count declarations that fit no booking surely.
  /** The right to withdraw ends with this day after the contract, or the next working day (booking_withdraw_until). */
  withdrawDays: 14,
  /** Declarations from one IP key. */
  withdrawIpDay: 20,
  /** Wrong addresses for one booking number: after these nothing is sure by the number that day. */
  withdrawNumberDay: 5,
  /** Texts from one connection with one address whose numbers are none of its bookings: after these nothing is sure by a
   * number that day, from there and with that address. */
  withdrawMissDay: 20,
  /** Booking numbers read from one text. */
  withdrawTextNumbers: 10,
  /** Acknowledgements to one address that is not the booking's. */
  withdrawReceiptEmailDay: 5,
  /** E-mails to one creator; the others stand in the dashboard. */
  withdrawOwnerUnsureDay: 10,
  /** Declarations whose form named no active creator, all together. */
  withdrawUnknownDay: 100,
  /** What was agreed for a paid booking, and every withdrawal, is kept this long as proof. */
  purgeProofMonths: 13,
} as const satisfies Record<string, number>;

export type BookingLimit = keyof typeof BOOKING_LIMITS;
