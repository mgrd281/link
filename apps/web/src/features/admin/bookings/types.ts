import { PLACE_KINDS, type BookingEvent, type BookingMail, type BookingStatus, type PlaceKind } from "@/features/app/bookings/types";

import { fields, isCount, isFlag, isOneOf, isText, isTextOrNull, isTime, isTimeOrNull, readAll, readCalendars, readFields, readHeartbeat } from "../system/fields";
import type { Heartbeat, SystemDatabase } from "../system/state";

/*
 * What the team's functions answer (supabase/migrations/20261225100000_booking_team.sql) and how the console reads it.
 * Pure. Each reader is null for an answer that is not one: the caller then says that it failed and never shows half of
 * it. The person who booked is masked by the database; only `Contact` holds them in clear.
 */

export { TEAM_REASONS as REASONS, type TeamReason as Reason } from "./contract";

export type TeamMail = Pick<BookingMail, "id" | "kind" | "recipient" | "state" | "delivery" | "createdAt" | "dueAt" | "sentAt"> & {
  /** What the database would take for "send again" (its daily limits aside). */
  resendable: boolean;
};

export interface BookingsSummary {
  at: string;
  days: number;
  bookings: { created: number; cancelled: number; ended: number; noShow: number };
  creatorsOn: number;
  calendars: NonNullable<SystemDatabase["calendars"]>;
  mails: { failed: number; undeliverable: number; unknown: number; due: number; retrying: number };
  /** `reference` is null for a withdrawal that names no booking for sure: its e-mails hang on none. */
  problems: (Pick<TeamMail, "kind" | "recipient" | "state" | "delivery"> & { reference: string | null; at: string })[];
  heartbeats: Heartbeat[];
}

export interface AccountBookings {
  configured: boolean;
  enabled: boolean;
  hidden: boolean;
  /** Suspended, offline or hidden by the team: only then may all future bookings be cancelled. */
  stopped: boolean;
  timeZone: string | null;
  services: { title: string; active: boolean }[];
  calendars: { state: "new" | "ok" | "stale" | "broken" | "paused"; lastOkAt: string | null }[];
  upcoming: number;
  requests: number;
  created30: number;
}

/** The person who booked, as the database masks them: "J•••", "j•••@g•••". */
export interface MaskedPerson {
  name: string;
  email: string | null;
}
interface Creator {
  id: string;
  username: string;
  timeZone: string | null;
}

export interface FoundBooking {
  reference: string;
  status: BookingStatus;
  service: string;
  startsAt: string;
  creator: Creator;
  visitor: MaskedPerson;
}
/** `total` may be more than the list holds (`FIND_MAX`). */
export interface Found {
  total: number;
  bookings: FoundBooking[];
}

export interface BookingRecord {
  reference: string;
  status: BookingStatus;
  source: "visitor" | "owner";
  service: string;
  minutes: number;
  placeKind: PlaceKind | null;
  placeLabel: string | null;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  creator: Creator;
  visitor: MaskedPerson | null;
  /** Why `visitor` is null. */
  visitorGone: "forgotten" | "retention" | null;
  /** A cancellation would be mailed to the visitor. */
  visitorHears: boolean;
  events: Pick<BookingEvent, "at" | "actor" | "action" | "oldStartsAt" | "newStartsAt">[];
  mails: TeamMail[];
  resendsLeft: number;
  cancellable: boolean;
}

export interface Contact {
  name: string;
  email: string | null;
  phone: string | null;
}

// ── Reading ─────────────────────────────────────────────────────────────────────────────────────

const STATUSES = [
  "pending_code",
  "requested",
  "confirmed",
  "cancelled_visitor",
  "cancelled_owner",
  "declined",
  "expired",
  "completed",
  "no_show",
] as const satisfies readonly BookingStatus[];
const SOURCES = ["visitor", "owner"] as const;
const GONE = ["forgotten", "retention"] as const;
const ACTORS = ["visitor", "owner", "system", "team"] as const satisfies readonly BookingEvent["actor"][];
const RECIPIENTS = ["visitor", "owner"] as const;
const MAIL_STATES = ["queued", "sent", "failed", "expired", "superseded", "unknown"] as const satisfies readonly BookingMail["state"][];
const DELIVERIES = ["accepted", "delivered", "undeliverable"] as const;
const CALENDAR_STATES = ["new", "ok", "stale", "broken", "paused"] as const;

const orNull = <T>(value: unknown, is: (value: unknown) => value is T): value is T | null => value === null || is(value);
const oneOf =
  <T extends string>(known: readonly T[]) =>
  (value: unknown): value is T =>
    isOneOf(known, value);

function readCreator(value: unknown): Creator | null {
  const { id, username, timeZone } = fields(value) ?? {};
  return isText(id) && isText(username) && isTextOrNull(timeZone) ? { id, username, timeZone } : null;
}
function readPerson(value: unknown): MaskedPerson | null {
  const { name, email } = fields(value) ?? {};
  return isText(name) && isTextOrNull(email) ? { name, email } : null;
}

/** What an e-mail's row and a problem share. Any `kind` passes: the screen has a word for the ones it does not know. */
function readMailState(value: unknown): Pick<TeamMail, "kind" | "recipient" | "state" | "delivery"> | null {
  const { kind, recipient, state, delivery } = fields(value) ?? {};
  return isText(kind) && isOneOf(RECIPIENTS, recipient) && isOneOf(MAIL_STATES, state) && orNull(delivery, oneOf(DELIVERIES)) ? { kind, recipient, state, delivery } : null;
}
function readMail(value: unknown): TeamMail | null {
  const mail = readMailState(value);
  const { id, createdAt, dueAt, sentAt, resendable } = fields(value) ?? {};
  if (mail === null || !isText(id) || !isTime(createdAt) || !isTimeOrNull(dueAt) || !isTimeOrNull(sentAt) || !isFlag(resendable)) return null;
  return { id, ...mail, createdAt, dueAt, sentAt, resendable };
}
function readProblem(value: unknown): BookingsSummary["problems"][number] | null {
  const mail = readMailState(value);
  const { reference, at } = fields(value) ?? {};
  return mail !== null && isTextOrNull(reference) && isTime(at) ? { reference, ...mail, at } : null;
}
function readEvent(value: unknown): BookingRecord["events"][number] | null {
  const { at, actor, action, oldStartsAt, newStartsAt } = fields(value) ?? {};
  return isTime(at) && isOneOf(ACTORS, actor) && isText(action) && isTimeOrNull(oldStartsAt) && isTimeOrNull(newStartsAt) ? { at, actor, action, oldStartsAt, newStartsAt } : null;
}

export function readSummary(value: unknown): BookingsSummary | null {
  const { at, days, creatorsOn, ...from } = fields(value) ?? {};
  const bookings = readFields(from.bookings, ["created", "cancelled", "ended", "noShow"], isCount);
  const calendars = readCalendars(from.calendars);
  const mails = readFields(from.mails, ["failed", "undeliverable", "unknown", "due", "retrying"], isCount);
  const problems = readAll(from.problems, readProblem);
  const heartbeats = readAll(from.heartbeats, readHeartbeat);
  if (!isTime(at) || !isCount(days) || !isCount(creatorsOn)) return null;
  if (bookings === null || calendars === null || mails === null || problems === null || heartbeats === null) return null;
  return { at, days, bookings, creatorsOn, calendars, mails, problems, heartbeats };
}

function readService(value: unknown): AccountBookings["services"][number] | null {
  const { title, active } = fields(value) ?? {};
  return isText(title) && isFlag(active) ? { title, active } : null;
}
function readCalendar(value: unknown): AccountBookings["calendars"][number] | null {
  const { state, lastOkAt } = fields(value) ?? {};
  return isOneOf(CALENDAR_STATES, state) && isTimeOrNull(lastOkAt) ? { state, lastOkAt } : null;
}
export function readAccount(value: unknown): AccountBookings | null {
  const flags = readFields(value, ["configured", "enabled", "hidden", "stopped"], isFlag);
  const counts = readFields(value, ["upcoming", "requests", "created30"], isCount);
  const { timeZone, ...from } = fields(value) ?? {};
  const services = readAll(from.services, readService);
  const calendars = readAll(from.calendars, readCalendar);
  if (flags === null || counts === null || !isTextOrNull(timeZone) || services === null || calendars === null) return null;
  return { ...flags, timeZone, services, calendars, ...counts };
}

export function readBooking(value: unknown): BookingRecord | null {
  const from = fields(value) ?? {};
  const { reference, status, source, service, minutes, placeKind, placeLabel, visitorGone, visitorHears, resendsLeft, cancellable } = from;
  const times = readFields(value, ["startsAt", "endsAt", "createdAt"], isTime);
  const creator = readCreator(from.creator);
  const visitor = readPerson(from.visitor);
  const events = readAll(from.events, readEvent);
  const mails = readAll(from.mails, readMail);
  if (!isText(reference) || !isOneOf(STATUSES, status) || !isOneOf(SOURCES, source) || !isText(service) || !isCount(minutes)) return null;
  if (!isTextOrNull(placeKind) || !isTextOrNull(placeLabel) || !orNull(visitorGone, oneOf(GONE))) return null;
  if (visitor === null && from.visitor !== null) return null;
  if (!isFlag(visitorHears) || !isCount(resendsLeft) || !isFlag(cancellable)) return null;
  if (times === null || creator === null || events === null || mails === null) return null;
  return {
    reference,
    status,
    source,
    service,
    minutes,
    // A kind of place from a newer database: its own name still says where.
    placeKind: isOneOf(PLACE_KINDS, placeKind) ? placeKind : null,
    placeLabel,
    ...times,
    creator,
    visitor,
    visitorGone,
    visitorHears,
    events,
    mails,
    resendsLeft,
    cancellable,
  };
}

function readFoundBooking(value: unknown): FoundBooking | null {
  const { reference, status, service, startsAt, ...from } = fields(value) ?? {};
  const creator = readCreator(from.creator);
  const visitor = readPerson(from.visitor);
  if (!isText(reference) || !isOneOf(STATUSES, status) || !isText(service) || !isTime(startsAt) || creator === null || visitor === null) return null;
  return { reference, status, service, startsAt, creator, visitor };
}
export function readFound(value: unknown): Found | null {
  const { total, ...from } = fields(value) ?? {};
  const bookings = readAll(from.bookings, readFoundBooking);
  return isCount(total) && bookings !== null ? { total, bookings } : null;
}

export function readContact(value: unknown): Contact | null {
  const { name, email, phone } = fields(value) ?? {};
  return isText(name) && isTextOrNull(email) && isTextOrNull(phone) ? { name, email, phone } : null;
}

// ── Deciding ────────────────────────────────────────────────────────────────────────────────────

/**
 * "Erneut senden" stands at the newest e-mail of its kind to the visitor, never at one that waits or was replaced. Unlike
 * the creator (`canResend`), the team also answers "I never got it": one that went out may go again.
 */
export function mayResend(mail: TeamMail, mails: readonly TeamMail[]): boolean {
  if (!mail.resendable || mail.recipient !== "visitor" || mail.state === "queued" || mail.state === "superseded") return false;
  const place = mails.indexOf(mail);
  const written = Date.parse(mail.createdAt);
  return !mails.some((other, index) => {
    if (other === mail || other.kind !== mail.kind || other.recipient !== "visitor") return false;
    const later = Date.parse(other.createdAt) - written;
    return later > 0 || (later === 0 && index > place);
  });
}

/**
 * Whether a page takes bookings, as the team reads it: what the team did comes before what the creator chose. She may
 * have them on, and still nobody can book on a suspended account.
 */
export function intakeOf({ hidden, stopped, enabled }: Pick<AccountBookings, "hidden" | "stopped" | "enabled">): "hidden" | "stopped" | "on" | "off" {
  if (hidden) return "hidden";
  if (stopped) return "stopped";
  return enabled ? "on" : "off";
}

/** Which of the three texts the cancel dialog shows: a hold's person never typed the code, so nobody is written to. */
export function cancelText(record: Pick<BookingRecord, "status" | "visitorHears">): "askHold" | "askMail" | "askNoMail" {
  if (record.status === "pending_code") return "askHold";
  return record.visitorHears ? "askMail" : "askNoMail";
}
