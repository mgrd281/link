import type { AvailabilityRows } from "@/features/bookings/slots";
import type { Trader, WithdrawalRight } from "@/features/legal/visitor-withdrawal";
import type { Day } from "@/lib/time/zoned";

/*
 * Buchungen's data as the dashboard reads and writes it (ADR 0110 §3, §4, §14), in the browser's own shape: camelCase,
 * instants as ISO strings, local dates as `Day`. One `BookingsClient` serves it: the demo's (demo-client.ts, in memory
 * and in this browser's storage) and the real one (real-client.ts: the account's own functions through Supabase, the
 * mail-sending ones through `POST /api/bookings/owner`). Every screen of the place talks to the interface only.
 */

export type BookingStatus =
  | "pending_code"
  | "requested"
  | "confirmed"
  | "cancelled_visitor"
  | "cancelled_owner"
  | "declined"
  | "expired"
  | "completed"
  | "no_show";

/** Übersicht's filter (ADR 0110 §14): Anstehend · Anfragen · Vergangen · Abgesagt. */
export type BookingFilter = "upcoming" | "requests" | "past" | "cancelled";
export const BOOKING_FILTERS: readonly BookingFilter[] = ["upcoming", "requests", "past", "cancelled"];

export type PlaceKind = "studio" | "visit" | "video" | "phone";
export const PLACE_KINDS: readonly PlaceKind[] = ["studio", "visit", "video", "phone"];
export type PriceMode = "fixed" | "from" | "free" | "on_request";
export const PRICE_MODES: readonly PriceMode[] = ["fixed", "from", "free", "on_request"];
/** What a service can cost: a price that is not fixed cannot be booked online (ADR 0143). Older bookings may still have one. */
export type OfferPrice = Extract<PriceMode, "fixed" | "free">;
export const OFFER_PRICES: readonly OfferPrice[] = ["fixed", "free"];
export const RIGHTS: readonly WithdrawalRight[] = ["standard", "leisure", "urgent"];
export type Approval = "auto" | "manual";
export type Currency = "EUR" | "USD" | "GBP" | "CHF";
export type OwnerLocale = "de" | "en" | "ar";

/** One row of the list (`my_bookings`). */
export interface BookingRow {
  id: string;
  reference: string;
  status: BookingStatus;
  source: "visitor" | "owner";
  startsAt: string;
  endsAt: string;
  minutes: number;
  serviceTitle: string;
  placeKind: PlaceKind;
  placeLabel: string;
  priceMode: PriceMode;
  priceCents: number | null;
  currency: Currency;
  visitorName: string | null;
  visitorEmail: string | null;
  visitorPhone: string | null;
  /** Saved outside the creator's own calendar (an owner entry, or a change of hours since). */
  flagged: boolean;
  /** When a request lapses, or a held time is let go. */
  expiresAt: string | null;
  createdAt: string;
}

/** One line of the status history (`booking_events`: who, what, when). */
export interface BookingEvent {
  at: string;
  actor: "visitor" | "owner" | "system" | "team";
  action: string;
  oldStartsAt: string | null;
  newStartsAt: string | null;
}

/**
 * One e-mail of a booking (`my_booking_notifications`): waiting, sent (and what the mail service said since), failed,
 * too late, replaced, or `unknown` (an attempt nobody can settle: it may have gone out, so it is never sent again and the
 * owner is asked to check, plan B5 MAIL-1). The demo sends nothing: its e-mails wait or are replaced.
 */
export interface BookingMail {
  id: string;
  kind: string;
  recipient: "visitor" | "owner";
  state: "queued" | "sent" | "failed" | "expired" | "superseded" | "unknown";
  delivery: "accepted" | "delivered" | "undeliverable" | null;
  sequence: number;
  createdAt: string;
  expiresAt: string;
  /** When it is to go out (a reminder: its lead before the start), and when it went out (B5 review F10). */
  dueAt: string | null;
  sentAt: string | null;
}

/** The detail (`my_booking` with `my_booking_notifications`). */
export interface BookingDetail extends BookingRow {
  serviceId: string | null;
  optionId: string | null;
  placeDetail: string | null;
  visitorAddress: string | null;
  visitorNote: string | null;
  visitorTimeZone: string | null;
  visitorLocale: string | null;
  cancelReason: string | null;
  sequence: number;
  reschedules: number;
  /** The visitor's past no-shows with this creator (same address key). */
  noShows: number;
  /** Whether the visitor has had a first e-mail of this booking. */
  mailed: boolean;
  events: BookingEvent[];
  mails: BookingMail[];
  /** What was agreed when it was booked: only for a paid booking a visitor made (ADR 0143). */
  agreement: Agreement | null;
}

/** What a visitor agreed to with a paid booking (`my_booking_agreements`), kept apart from the booking. */
export interface Agreement {
  id: string;
  bookingId: string | null;
  reference: string;
  username: string;
  serviceTitle: string;
  /** What the service's description said then; null without one. */
  serviceDescription: string | null;
  place: string;
  minutes: number;
  priceCents: number;
  currency: Currency;
  startsAt: string;
  withdrawal: WithdrawalRight;
  trader: Trader;
  terms: { policy: string; paymentNote: string; cancelUntilMinutes: number };
  noticeVersion: string;
  /** The person asked for a start before the period ends: their words, and when. */
  earlyText: string | null;
  earlyAt: string | null;
  locale: string;
  visitorName: string;
  visitorEmail: string;
  agreedAt: string;
  /** When the contract came about: with a request only once it is accepted. */
  contractAt: string | null;
  /** The first moment after the right to withdraw; people see the day before it (`lastWithdrawDay`). */
  withdrawUntil: string | null;
  withdrawnAt: string | null;
}

/** A declaration of withdrawal (`my_booking_withdrawals`). */
export interface Withdrawal {
  id: string;
  receivedAt: string;
  /** As typed. */
  name: string;
  contract: string;
  email: string;
  reference: string | null;
  /** Null once the booking is gone, or where none surely matches. */
  bookingId: string | null;
  serviceTitle: string | null;
  startsAt: string | null;
  sure: boolean;
  /** The appointment was cancelled by it, was over before, still stands, or no booking surely matches. */
  outcome: "cancelled" | "already" | "recorded" | "unmatched";
  right: WithdrawalRight | null;
  /** The last day to pay back what was paid. */
  refundBy: Day;
  doneAt: string | null;
}

export interface BookingSettings {
  enabled: boolean;
  timeZone: string;
  holidayRegion: string | null;
  minNoticeMinutes: number;
  maxDaysAhead: number;
  slotStepMinutes: number | null;
  dailyCap: number | null;
  approval: Approval;
  cancelUntilMinutes: number;
  rescheduleMax: number;
  reminderMinutes: number[];
  phoneField: "off" | "optional" | "required";
  noteField: boolean;
  discreetEmails: boolean;
  ownerLocale: OwnerLocale;
  replyToVisible: boolean;
  policy: string;
  paymentNote: string;
  pageAction: boolean;
  hoursAreOpening: boolean;
  busyStale: "open" | "closed";
  retentionDays: 30 | 90 | 365;
  healthAnswer: "no" | "yes" | null;
  /** All-day events of connected calendars block their days. */
  busyAllDay: boolean;
  /** Whether a calendar feed address exists (its token is never read back). */
  feed: boolean;
  /** When the feed's address was made, null without one. */
  feedSince: string | null;
  feedIncludesNames: boolean;
  revision: number;
}

/** Why visitors cannot book now (`my_bookings_state().reasons`), each with its action in Optionen. */
export type GateReason = "disabled" | "not_public" | "paused" | "hidden" | "stopped" | "legal" | "dpa" | "health" | "services" | "phone" | "payment";
export const GATE_REASONS: readonly GateReason[] = ["disabled", "not_public", "paused", "hidden", "stopped", "legal", "dpa", "health", "services", "phone", "payment"];
/** What a paid service still waits for, while free ones may be open: the phone number in the legal notice, the words on how to pay. */
export type PaidReason = Extract<GateReason, "phone" | "payment">;

export interface BookingsState {
  settings: BookingSettings;
  /** Visitors can book now. */
  open: boolean;
  reasons: GateReason[];
  paid: { open: boolean; reason: PaidReason | null };
  dpa: { accepted: string | null; newest: string | null; ok: boolean; graceUntil: string | null };
  notifyEmail: { address: string | null; verified: boolean; codePending: boolean };
  counts: { requested: number; upcoming: number; flagged: number; holds: number };
  /** Home's card "Nächste Buchungen" (plan B6 item 4): at most two live bookings that start within seven days. */
  next: NextBooking[];
}

export interface NextBooking {
  id: string;
  reference: string;
  status: BookingStatus;
  startsAt: string;
  endsAt: string;
  minutes: number;
  serviceTitle: string;
  placeKind: PlaceKind;
  visitorName: string | null;
}

export interface Place {
  id: string;
  kind: PlaceKind;
  label: string;
  /** A studio's address and a visit's area (public), a video link (private; null: "Link schicke ich selbst"). */
  detail: string | null;
  travelBefore: number;
  travelAfter: number;
  /** Null: the service's, then the settings'. A new visit place asks for approval (ADR 0110 §3). */
  approval: Approval | null;
}

export interface ServiceOption {
  id: string;
  minutes: number;
  placeId: string;
  priceMode: PriceMode;
  priceCents: number | null;
}

export interface Service {
  id: string;
  title: string;
  description: string;
  currency: Currency;
  bufferBefore: number;
  bufferAfter: number;
  minNoticeMinutes: number | null;
  maxDaysAhead: number | null;
  approval: Approval | null;
  active: boolean;
  /** What the owner states about the right to withdraw from its paid options. */
  withdrawal: WithdrawalRight;
  options: ServiceOption[];
}

export interface Offer {
  places: Place[];
  services: Service[];
}

export interface HoursRange {
  /** ISO weekday 1–7. */
  weekday: number;
  /** Minutes of the local day. */
  start: number;
  end: number;
}

export interface DayRange {
  day: Day;
  start: number;
  end: number;
}

/** Time off by whole local dates (both included) or an exact span. */
export type TimeOff = { id: string; label: string | null } & ({ fromDay: Day; toDay: Day } | { from: string; to: string });

export interface CalendarData {
  hours: HoursRange[];
  overrides: DayRange[];
  timeOff: TimeOff[];
  /** The creator's choice per holiday date: true opens a statewide one, false closes a partial one. */
  holidayOverrides: { day: Day; open: boolean }[];
}

/** One saved place or service as the save functions take it: no id for a new one. */
export type PlaceInput = Omit<Place, "id"> & { id?: string | undefined };
export type ServiceInput = Omit<Service, "id" | "options"> & {
  id?: string | undefined;
  options: (Omit<ServiceOption, "id"> & { id?: string | undefined })[];
};

/** The owner's own rules (ADR 0110 §5): only the overlap and the buffers are hard; these come back as warnings. */
export type OwnerWarning = "notice" | "window" | "cap" | "hours" | "time_off" | "holiday" | "busy";

/** A move or an entry: saved, or the warnings to confirm with "Trotzdem …". */
export type SaveAnswer = { saved: false; warnings: OwnerWarning[] } | { saved: true; warnings: OwnerWarning[]; mailed: boolean; id: string };

export interface MoveInput {
  booking: string;
  startsAt: string;
  optionId: string;
  /** The idempotency key of this move (a retry after a lost answer sends the same). */
  key: string;
  override: boolean;
}

export interface AddInput {
  optionId: string;
  startsAt: string;
  name: string;
  email?: string | undefined;
  phone?: string | undefined;
  address?: string | undefined;
  note?: string | undefined;
  locale?: OwnerLocale | undefined;
  override: boolean;
  key: string;
}

/** An e-mail as the export has it: with the attempts, the last refusal's code, a reminder's number and the end. */
export interface ExportMail extends BookingMail {
  attempts: number;
  lastError: string | null;
  permanent: boolean;
  nth: number;
  finishedAt: string | null;
}

/** One booking of the exports, the CSV and "Meine Daten exportieren" (`my_booking_export`, Art. 15 and 20 GDPR). */
export interface ExportRow {
  reference: string;
  status: BookingStatus;
  source: "visitor" | "owner";
  startsAt: string;
  endsAt: string;
  minutes: number;
  serviceTitle: string;
  priceMode: PriceMode;
  priceCents: number | null;
  currency: Currency;
  placeKind: PlaceKind;
  placeLabel: string;
  visitorName: string | null;
  visitorEmail: string | null;
  visitorPhone: string | null;
  visitorAddress: string | null;
  visitorNote: string | null;
  cancelReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  /** The language and the zone the person booked in; what happened to the booking, and the proofs of its e-mails. */
  visitorLocale: string | null;
  visitorTimeZone: string | null;
  events: BookingEvent[];
  mails: ExportMail[];
}

/** One acceptance of the contract for data processing (`booking_dpa_acceptances`); the demo's older ones know no time. */
export interface DpaAcceptance {
  version: string;
  acceptedAt: string | null;
  /** The legal notice's, null while it has none. */
  name: string | null;
  address: string | null;
}

/** What the account has on record that no screen shows (`kept()`). */
export interface BookingsKept {
  /** False: the account has stored no settings, and `state()` answers the defaults. */
  settings: boolean;
  healthAnsweredAt: string | null;
  /** Oldest first. */
  acceptances: DpaAcceptance[];
}

/**
 * One day of Stats' panel "Buchungen" (`my_booking_stats`): the visitors' bookings made on that day of the creator's zone
 * (held times that lapsed left out), and what became of them. `confirmed` stays counted after a cancellation.
 */
export interface BookingDayStats {
  day: Day;
  booked: number;
  confirmed: number;
  cancelled: number;
  declined: number;
}

export interface ListQuery {
  filter: BookingFilter;
  /** The visitor's name or e-mail, the reference or the service: sent in the request body, never in an address. */
  search?: string | undefined;
  /** Starts from here on ("Gehe zu Datum"). */
  from?: string | undefined;
  to?: string | undefined;
  cursor?: string | null | undefined;
}

export interface BookingPage {
  items: BookingRow[];
  next: string | null;
}

/** Why a calendar's last read failed (`connections.last_error`), each with its words in Optionen › Kalender. */
export type CalendarError = "blocked" | "not_found" | "gone" | "not_calendar" | "too_large" | "timeout" | "http_error" | "parse_timeout";
export const CALENDAR_ERRORS: readonly CalendarError[] = ["blocked", "not_found", "gone", "not_calendar", "too_large", "timeout", "http_error", "parse_timeout"];

export type CalendarConnectionState = "new" | "ok" | "stale" | "broken";

/** A calendar whose busy times close the page's times (`my_booking_calendars`): never its address. */
export interface CalendarConnection {
  id: string;
  label: string;
  host: string;
  /** The last read: none yet, a good one, one that may work the next time, one that needs a new address. */
  state: CalendarConnectionState;
  /** 30 minutes without a good read. */
  stale: boolean;
  lastReadAt: string | null;
  lastOkAt: string | null;
  lastError: CalendarError | null;
  /** How many busy times the last good read found. */
  events: number | null;
  createdAt: string;
}

/** A busy time from a connected calendar (`my_booking_busy`): when, never what. */
export interface BusySpan {
  start: string;
  end: string;
  allDay: boolean;
}

/** An account holds at most this many calendars (the database's `max_calendars`). */
export const MAX_CALENDARS = 3;

/** A refusal the screens word: the database's code (`linkyo:<code>`), the route's error, or the network. */
export type BookingsErrorCode =
  | "taken"
  /** A request moved so close that it could no longer be decided in time (accept it first). */
  | "notice"
  | "state"
  | "option"
  /** A move that would change what was agreed for a paid booking: service, length and price stay. */
  | "agreed"
  | "limit"
  /** An own entry or a calendar before the contract for data processing ("dpa") and the health question ("health"). */
  | "agreement"
  | "conflict"
  | "too_late"
  | "notFound"
  | "invalid"
  | "key_reuse"
  | "busy_retry"
  | "unavailable"
  /** No session any more (a 401, or no token): only here signing in again helps. */
  | "signedOut"
  /** A suspended account or a blocked address (a 403): signing in changes nothing. */
  | "forbidden"
  | "offline"
  | "failed";

export class BookingsError extends Error {
  readonly code: BookingsErrorCode;
  /** The limit's reason ("email", "resend", "notify_code", "calendars", "calendar_adds"), what is not agreed yet
   * ("dpa", "health") or the invalid field. */
  readonly detail: string | null;
  constructor(code: BookingsErrorCode, detail: string | null = null) {
    // Only a word of our own: the detail can be Postgres' DETAIL with a person's data, and a message can end in a
    // failure report (ADR 0128). The field keeps it all.
    super(`bookings: ${code}${detail && /^[A-Za-z_]+$/.test(detail) ? ` (${detail})` : ""}`);
    this.name = "BookingsError";
    this.code = code;
    this.detail = detail;
  }
}

/** The error's code, for any thrown value: a `BookingsError`'s own, `offline` when the browser is, else `failed`. */
export function errorCode(error: unknown): BookingsErrorCode {
  if (error instanceof BookingsError) return error.code;
  if (typeof navigator !== "undefined" && !navigator.onLine) return "offline";
  return "failed";
}

export interface BookingsClient {
  readonly mode: "demo" | "real";
  /** The switch, the gate's reasons and the counts (`my_bookings_state()`): read on focus and every 2 minutes. */
  state(): Promise<BookingsState>;
  list(query: ListQuery): Promise<BookingPage>;
  /** Every live booking that starts in [from, to): the week view. */
  span(from: string, to: string): Promise<BookingRow[]>;
  detail(id: string): Promise<BookingDetail | null>;
  offer(): Promise<Offer>;
  calendar(): Promise<CalendarData>;
  /** The account's calendar for the move's days, without the booking itself (the slot engine's input), or null. */
  times(booking: string, fromDay: Day, toDay: Day): Promise<AvailabilityRows | null>;

  // Through POST /api/bookings/owner (they send mail): add, move, cancel, decide, resend, the notification address.
  add(input: AddInput): Promise<SaveAnswer>;
  move(input: MoveInput): Promise<SaveAnswer>;
  cancel(booking: string, message: string | null): Promise<{ mailed: boolean }>;
  decide(booking: string, accept: boolean, message: string | null): Promise<{ decided: boolean; mailed: boolean }>;
  resend(notification: string): Promise<void>;
  notifyEmailStart(email: string): Promise<void>;

  // The account's own functions.
  noShow(booking: string): Promise<void>;
  forget(booking: string, allOfVisitor: boolean): Promise<number>;
  exportRows(): Promise<ExportRow[]>;
  /** The declarations of withdrawal, open ones first; "Als erledigt markieren", and back. */
  withdrawals(): Promise<Withdrawal[]>;
  withdrawalDone(withdrawal: string, done: boolean): Promise<void>;
  /** What was agreed for the paid bookings, the newest first. */
  agreements(): Promise<Agreement[]>;
  /** For "Meine Daten exportieren" alone (`account-export.ts`). */
  kept(): Promise<BookingsKept>;
  /** The visitors' bookings by the day they were made, both days included, at most 366; a day without one has no row. */
  stats(from: Day, to: Day): Promise<BookingDayStats[]>;
  notifyEmailConfirm(code: string): Promise<{ ok: true } | { ok: false; reason: "expired" | "tries" | "wrong" }>;
  saveSettings(patch: Partial<Omit<BookingSettings, "revision" | "feed" | "feedSince" | "healthAnswer">>, revision: number): Promise<number>;
  savePlaces(places: PlaceInput[], revision: number): Promise<{ revision: number; ids: string[] }>;
  saveServices(services: ServiceInput[], revision: number): Promise<{ revision: number; ids: string[] }>;
  saveHours(week: HoursRange[], revision: number): Promise<number>;
  saveOverride(day: Day, ranges: { start: number; end: number }[], revision: number): Promise<number>;
  saveTimeOff(entry: { id?: string | undefined; fromDay: Day; toDay: Day } | { id?: string | undefined; from: string; to: string }, label: string | null, revision: number): Promise<{ id: string; revision: number }>;
  deleteTimeOff(id: string, revision: number): Promise<number>;
  saveHolidayOverride(day: Day, open: boolean | null, revision: number): Promise<number>;
  acceptDpa(version: string): Promise<void>;
  answerHealth(answer: "no" | "yes"): Promise<void>;
  /** A new calendar feed address (the old one stops working); answers its token once. */
  rotateFeed(): Promise<string>;
  /** Ends the feed: its address stops working. */
  stopFeed(): Promise<void>;

  // The owner's own calendars, whose busy times close the page's times (ADR 0110 §13).
  calendars(): Promise<CalendarConnection[]>;
  /** Adds one by its secret iCal address, which is never read back; its first read is `readCalendar`'s. */
  addCalendar(url: string, label: string | null): Promise<{ id: string; label: string; host: string }>;
  removeCalendar(id: string): Promise<void>;
  /** Reads one now, at most once a minute. A read that fails is "read" too: the calendar's state says how it went. */
  readCalendar(id: string): Promise<"read" | "tooSoon">;
  /** The busy times that touch [from, to), at most 31 days: the week view. All-day ones too, counted or not. */
  busy(from: string, to: string): Promise<BusySpan[]>;
}
