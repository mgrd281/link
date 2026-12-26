import type { Day } from "@/lib/time/zoned";

import {
  CALENDAR_ERRORS,
  GATE_REASONS,
  PLACE_KINDS,
  PRICE_MODES,
  RIGHTS,
  type Agreement,
  type BookingDayStats,
  type BookingDetail,
  type BookingEvent,
  type BookingMail,
  type BookingRow,
  type BookingSettings,
  type BookingsState,
  type BookingStatus,
  type BusySpan,
  type CalendarConnection,
  type CalendarConnectionState,
  type CalendarError,
  type Currency,
  type ExportMail,
  type ExportRow,
  type GateReason,
  type NextBooking,
  type OwnerLocale,
  type PlaceKind,
  type PaidReason,
  type PriceMode,
  type Withdrawal,
} from "./types";

/*
 * The database's answers (jsonb, snake_case) read field by field into the dashboard's shapes (types.ts). Anything that
 * is not what the migration writes reads as missing: a row without an id or a time is dropped, never guessed.
 */

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const num = (value: unknown, fallback = 0): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const numOrNull = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const bool = (value: unknown, fallback = false): boolean => (typeof value === "boolean" ? value : fallback);
/** An instant as ISO (the database writes "2026-12-21T09:00:00+00:00"). */
export const instant = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
};

const STATUSES: readonly BookingStatus[] = ["pending_code", "requested", "confirmed", "cancelled_visitor", "cancelled_owner", "declined", "expired", "completed", "no_show"];
const CURRENCIES: readonly Currency[] = ["EUR", "USD", "GBP", "CHF"];
const LOCALES: readonly OwnerLocale[] = ["de", "en", "ar"];

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback);

/** The settings of an account that has saved none yet (the table's defaults, revision 0). */
export function defaultSettings(): BookingSettings {
  return {
    enabled: false,
    timeZone: "Europe/Berlin",
    holidayRegion: null,
    minNoticeMinutes: 120,
    maxDaysAhead: 60,
    slotStepMinutes: null,
    dailyCap: null,
    approval: "auto",
    cancelUntilMinutes: 1440,
    rescheduleMax: 3,
    reminderMinutes: [1440],
    phoneField: "off",
    noteField: false,
    discreetEmails: false,
    ownerLocale: "de",
    replyToVisible: false,
    policy: "",
    paymentNote: "",
    pageAction: true,
    hoursAreOpening: false,
    busyStale: "open",
    retentionDays: 90,
    healthAnswer: null,
    busyAllDay: true,
    feed: false,
    feedSince: null,
    feedIncludesNames: false,
    revision: 0,
  };
}

export function readSettings(value: unknown): BookingSettings {
  const base = defaultSettings();
  if (!isRecord(value)) return base;
  const retention = num(value.retention_days, 90);
  return {
    enabled: bool(value.enabled),
    timeZone: text(value.time_zone) ?? base.timeZone,
    holidayRegion: text(value.holiday_region),
    minNoticeMinutes: num(value.min_notice_minutes, base.minNoticeMinutes),
    maxDaysAhead: num(value.max_days_ahead, base.maxDaysAhead),
    slotStepMinutes: numOrNull(value.slot_step_minutes),
    dailyCap: numOrNull(value.daily_cap),
    approval: value.approval === "manual" ? "manual" : "auto",
    cancelUntilMinutes: num(value.cancel_until_minutes, base.cancelUntilMinutes),
    rescheduleMax: num(value.reschedule_max, base.rescheduleMax),
    reminderMinutes: Array.isArray(value.reminder_minutes) ? value.reminder_minutes.filter((entry): entry is number => typeof entry === "number") : base.reminderMinutes,
    phoneField: value.phone_field === "optional" || value.phone_field === "required" ? value.phone_field : "off",
    noteField: bool(value.note_field),
    discreetEmails: bool(value.discreet_emails),
    ownerLocale: oneOf(LOCALES, value.owner_locale, "de"),
    replyToVisible: bool(value.reply_to_visible),
    policy: text(value.policy) ?? "",
    paymentNote: text(value.payment_note) ?? "",
    pageAction: bool(value.page_action, true),
    hoursAreOpening: bool(value.hours_are_opening),
    busyStale: value.busy_stale === "closed" ? "closed" : "open",
    retentionDays: retention === 30 || retention === 365 ? retention : 90,
    healthAnswer: value.health_answer === "no" || value.health_answer === "yes" ? value.health_answer : null,
    busyAllDay: bool(value.busy_all_day, true),
    feed: bool(value.feed),
    feedSince: instant(value.feed_rotated_at),
    feedIncludesNames: bool(value.feed_includes_names),
    revision: num(value.revision),
  };
}

const PAID_REASONS: readonly PaidReason[] = ["phone", "payment"];

export function readState(value: unknown): BookingsState | null {
  if (!isRecord(value)) return null;
  const dpa = isRecord(value.dpa) ? value.dpa : {};
  const notify = isRecord(value.notifyEmail) ? value.notifyEmail : {};
  const counts = isRecord(value.counts) ? value.counts : {};
  const reasons = Array.isArray(value.reasons) ? value.reasons.filter((reason): reason is GateReason => GATE_REASONS.includes(reason as GateReason)) : [];
  return {
    settings: readSettings(value.settings),
    open: bool(value.open),
    reasons,
    paid: { open: isRecord(value.paid) && bool(value.paid.open), reason: isRecord(value.paid) && PAID_REASONS.includes(value.paid.reason as PaidReason) ? (value.paid.reason as PaidReason) : null },
    dpa: { accepted: text(dpa.accepted), newest: text(dpa.newest), ok: bool(dpa.ok), graceUntil: instant(dpa.graceUntil) },
    notifyEmail: { address: text(notify.address), verified: bool(notify.verified), codePending: bool(notify.codePending) },
    counts: { requested: num(counts.requested), upcoming: num(counts.upcoming), flagged: num(counts.flagged), holds: num(counts.holds) },
    next: Array.isArray(value.next) ? value.next.flatMap((row) => readNext(row) ?? []).slice(0, 2) : [],
  };
}

function readNext(value: unknown): NextBooking | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const startsAt = instant(value.starts_at);
  const endsAt = instant(value.ends_at);
  if (!id || !startsAt || !endsAt) return null;
  return {
    id,
    reference: text(value.reference) ?? "",
    status: oneOf(STATUSES, value.status, "confirmed"),
    startsAt,
    endsAt,
    minutes: num(value.minutes),
    serviceTitle: text(value.service_title) ?? "",
    placeKind: oneOf<PlaceKind>(PLACE_KINDS, value.place_kind, "studio"),
    visitorName: text(value.visitor_name),
  };
}

export function readRow(value: unknown): BookingRow | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const startsAt = instant(value.starts_at);
  const endsAt = instant(value.ends_at);
  if (!id || !startsAt || !endsAt) return null;
  return {
    id,
    reference: text(value.reference) ?? "",
    status: oneOf(STATUSES, value.status, "confirmed"),
    source: value.source === "owner" ? "owner" : "visitor",
    startsAt,
    endsAt,
    minutes: num(value.minutes),
    serviceTitle: text(value.service_title) ?? "",
    placeKind: oneOf<PlaceKind>(PLACE_KINDS, value.place_kind, "studio"),
    placeLabel: text(value.place_label) ?? "",
    priceMode: oneOf<PriceMode>(PRICE_MODES, value.price_mode, "free"),
    priceCents: numOrNull(value.price_cents),
    currency: oneOf(CURRENCIES, value.currency, "EUR"),
    visitorName: text(value.visitor_name),
    visitorEmail: text(value.visitor_email),
    visitorPhone: text(value.visitor_phone),
    flagged: bool(value.flagged),
    expiresAt: instant(value.expires_at),
    createdAt: instant(value.created_at) ?? startsAt,
  };
}

const ACTORS: readonly BookingEvent["actor"][] = ["visitor", "owner", "system", "team"];

function readEvent(value: unknown): BookingEvent | null {
  if (!isRecord(value)) return null;
  const at = instant(value.at);
  if (!at) return null;
  return { at, actor: oneOf(ACTORS, value.actor, "system"), action: text(value.action) ?? "", oldStartsAt: instant(value.old_starts_at), newStartsAt: instant(value.new_starts_at) };
}

export function readDetail(value: unknown): BookingDetail | null {
  const row = readRow(value);
  if (!row || !isRecord(value)) return null;
  return {
    ...row,
    serviceId: text(value.service_id),
    optionId: text(value.option_id),
    placeDetail: text(value.place_detail),
    visitorAddress: text(value.visitor_address),
    visitorNote: text(value.visitor_note),
    visitorTimeZone: text(value.visitor_time_zone),
    visitorLocale: text(value.visitor_locale),
    cancelReason: text(value.cancel_reason),
    sequence: num(value.sequence),
    reschedules: num(value.reschedules),
    noShows: num(value.no_shows),
    mailed: bool(value.mailed),
    events: Array.isArray(value.events) ? value.events.map(readEvent).filter((event) => event !== null) : [],
    mails: [],
    agreement: null,
  };
}

const MAIL_STATES: readonly BookingMail["state"][] = ["queued", "sent", "failed", "expired", "superseded", "unknown"];

export function readMail(value: unknown): BookingMail | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  if (!id) return null;
  const delivery = value.delivery === "accepted" || value.delivery === "delivered" || value.delivery === "undeliverable" ? value.delivery : null;
  return {
    id,
    kind: text(value.kind) ?? "",
    recipient: value.recipient === "owner" ? "owner" : "visitor",
    state: oneOf(MAIL_STATES, value.state, "queued"),
    delivery,
    sequence: num(value.sequence),
    createdAt: instant(value.created_at) ?? new Date(0).toISOString(),
    expiresAt: instant(value.expires_at) ?? new Date(0).toISOString(),
    dueAt: instant(value.due_at),
    sentAt: instant(value.sent_at),
  };
}

function readExportMail(value: unknown): ExportMail | null {
  const mail = readMail(value);
  if (!mail || !isRecord(value)) return null;
  return { ...mail, attempts: num(value.attempts), lastError: text(value.last_error), permanent: bool(value.permanent), nth: num(value.nth), finishedAt: instant(value.finished_at) };
}

export function readExportRow(value: unknown): ExportRow | null {
  const row = readRow({ ...(isRecord(value) ? value : {}), id: isRecord(value) ? (text(value.reference) ?? "") : "" });
  if (!row || !isRecord(value)) return null;
  return {
    reference: row.reference,
    status: row.status,
    source: row.source,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    minutes: row.minutes,
    serviceTitle: row.serviceTitle,
    priceMode: row.priceMode,
    priceCents: row.priceCents,
    currency: row.currency,
    placeKind: row.placeKind,
    placeLabel: row.placeLabel,
    visitorName: row.visitorName,
    visitorEmail: row.visitorEmail,
    visitorPhone: row.visitorPhone,
    visitorAddress: text(value.visitor_address),
    visitorNote: text(value.visitor_note),
    cancelReason: text(value.cancel_reason),
    createdAt: row.createdAt,
    confirmedAt: instant(value.confirmed_at),
    cancelledAt: instant(value.cancelled_at),
    // A database before 20270101100000_booking_ready.sql answers without these four.
    visitorLocale: text(value.visitor_locale),
    visitorTimeZone: text(value.visitor_time_zone),
    events: Array.isArray(value.events) ? value.events.map(readEvent).filter((event) => event !== null) : [],
    mails: Array.isArray(value.mails) ? value.mails.map(readExportMail).filter((mail) => mail !== null) : [],
  };
}

const CALENDAR_STATES: readonly CalendarConnectionState[] = ["new", "ok", "stale", "broken"];

/** One of `my_booking_calendars`' rows. */
export function readCalendarRow(value: unknown): CalendarConnection | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const createdAt = instant(value.created_at);
  if (!id || !createdAt) return null;
  const host = text(value.host) ?? "";
  return {
    id,
    label: text(value.label) ?? host,
    host,
    state: oneOf(CALENDAR_STATES, value.state, "new"),
    stale: bool(value.stale),
    lastReadAt: instant(value.last_read_at),
    lastOkAt: instant(value.last_ok_at),
    lastError: CALENDAR_ERRORS.includes(value.last_error as CalendarError) ? (value.last_error as CalendarError) : null,
    events: numOrNull(value.events),
    createdAt,
  };
}

/** One of `my_booking_busy`'s rows. */
export function readBusySpan(value: unknown): BusySpan | null {
  if (!isRecord(value)) return null;
  const start = instant(value.start_at);
  const end = instant(value.end_at);
  return start && end ? { start, end, allDay: bool(value.all_day) } : null;
}

/** A local date from a database `date` ("2026-12-24"). */
export const readDay = (value: unknown): Day | null => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);

/** One day of `my_booking_stats`: the four counts Stats shows. */
export function readDayStats(value: unknown): BookingDayStats | null {
  if (!isRecord(value)) return null;
  const day = readDay(value.day);
  if (!day) return null;
  return { day, booked: num(value.booked), confirmed: num(value.confirmed), cancelled: num(value.cancelled), declined: num(value.declined) };
}

/** One of `my_booking_agreements`' rows. */
export function readAgreement(value: unknown): Agreement | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const startsAt = instant(value.startsAt);
  const agreedAt = instant(value.agreedAt);
  if (!id || !startsAt || !agreedAt) return null;
  const trader = isRecord(value.trader) ? value.trader : {};
  const terms = isRecord(value.terms) ? value.terms : {};
  return {
    id,
    bookingId: text(value.bookingId),
    reference: text(value.reference) ?? "",
    username: text(value.username) ?? "",
    serviceTitle: text(value.serviceTitle) ?? "",
    serviceDescription: text(value.serviceDescription),
    place: text(value.place) ?? "",
    minutes: num(value.minutes),
    priceCents: num(value.priceCents),
    currency: oneOf(CURRENCIES, value.currency, "EUR"),
    startsAt,
    withdrawal: oneOf(RIGHTS, value.withdrawal, "standard"),
    trader: { name: text(trader.name) ?? "", address: text(trader.address) ?? "", phone: text(trader.phone) ?? "", email: text(trader.email) ?? "" },
    terms: { policy: text(terms.policy) ?? "", paymentNote: text(terms.paymentNote) ?? "", cancelUntilMinutes: num(terms.cancelUntilMinutes) },
    noticeVersion: text(value.noticeVersion) ?? "",
    earlyText: text(value.earlyText),
    earlyAt: instant(value.earlyAt),
    locale: text(value.locale) ?? "de",
    visitorName: text(value.visitorName) ?? "",
    visitorEmail: text(value.visitorEmail) ?? "",
    agreedAt,
    contractAt: instant(value.contractAt),
    withdrawUntil: instant(value.withdrawUntil),
    withdrawnAt: instant(value.withdrawnAt),
  };
}

const OUTCOMES: readonly Withdrawal["outcome"][] = ["cancelled", "already", "recorded", "unmatched"];

/** One of `my_booking_withdrawals`' rows. */
export function readWithdrawal(value: unknown): Withdrawal | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const receivedAt = instant(value.receivedAt);
  const refundBy = readDay(value.refundBy);
  if (!id || !receivedAt || !refundBy) return null;
  return {
    id,
    receivedAt,
    name: text(value.name) ?? "",
    contract: text(value.contract) ?? "",
    email: text(value.email) ?? "",
    reference: text(value.reference),
    bookingId: text(value.bookingId),
    serviceTitle: text(value.serviceTitle),
    startsAt: instant(value.startsAt),
    sure: bool(value.sure),
    outcome: oneOf(OUTCOMES, value.outcome, "unmatched"),
    right: RIGHTS.includes(value.right as Withdrawal["right"] & string) ? (value.right as Withdrawal["right"]) : null,
    refundBy,
    doneAt: instant(value.doneAt),
  };
}
