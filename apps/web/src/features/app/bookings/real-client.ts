"use client";

import type { AvailabilityRows } from "@/features/bookings/slots";
import { refreshPublicPage } from "@/features/creator/refresh";
import { accessToken } from "@/lib/supabase/access-token";
import { loadBrowserSupabase } from "@/lib/supabase/browser";
import { missingInDatabase } from "@/lib/supabase/missing";

import { defaultSettings, instant, readAgreement, readBusySpan, readCalendarRow, readDayStats, readDetail, readExportRow, readMail, readRow, readState, readWithdrawal } from "./read";
import {
  BookingsError,
  type AddInput,
  type BookingsClient,
  type BookingsErrorCode,
  type CalendarData,
  type MoveInput,
  type Offer,
  type OwnerWarning,
  type SaveAnswer,
  type TimeOff,
} from "./types";

/*
 * The real accounts' client (ADR 0110 §4, §14), loaded only with real accounts (place.tsx imports it lazily, so a demo
 * build never ships the Supabase library for it). Reads and the account's own changes go to its functions as the
 * signed-in user (Row Level Security and `booking_owner_id()` keep them to the account); the actions that send mail go
 * through `POST /api/bookings/owner`, which runs the service-role functions for the signed-in account, computes the
 * address keys and claims the e-mails it wrote. A search travels in the request body only, never in an address.
 */

interface DatabaseError {
  code?: string | undefined;
  message?: string | undefined;
  details?: string | undefined;
}

const KNOWN: readonly BookingsErrorCode[] = ["taken", "notice", "state", "option", "agreed", "limit", "agreement", "conflict", "too_late", "notFound", "invalid", "key_reuse", "busy_retry", "forbidden", "unavailable"];

/** A database refusal (`linkyo:<code>`, P0001) as the screens word it; a lock wait or a deadlock is `busy_retry`. */
export function databaseError(error: DatabaseError): BookingsError {
  if (error.code === "55P03" || error.code === "40P01") return new BookingsError("busy_retry");
  if (missingInDatabase(error)) return new BookingsError("unavailable");
  const match = error.code === "P0001" ? /^linkyo:([a-zA-Z_]+)$/.exec(error.message ?? "") : null;
  const code = match?.[1] ?? "";
  if (code === "range") return new BookingsError("invalid", error.details ?? null);
  if (code === "service") return new BookingsError("option");
  if (["busy", "closed", "cap"].includes(code)) return new BookingsError("taken");
  if (code === "window") return new BookingsError("notice");
  const known = KNOWN.find((entry) => entry === code);
  return new BookingsError(known ?? "failed", error.details ?? null);
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const db = await loadBrowserSupabase();
  // The functions' names and arguments are the migration's; their answers are read field by field (read.ts).
  const { data, error } = await (db.rpc as unknown as (fn: string, params?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DatabaseError | null }>)(name, args);
  if (error) throw databaseError(error);
  return data as T;
}

/** Nothing, on a database before 20270103100000_booking_withdrawal.sql, which has no such function. */
const orNone = <T>(read: Promise<T>): Promise<T | null> =>
  read.catch((error: unknown) => {
    if (error instanceof BookingsError && error.code === "unavailable") return null;
    throw error;
  });

interface TableQuery {
  eq: (column: string, value: string) => TableQuery;
  order: (column: string) => TableQuery;
  range: (first: number, last: number) => PromiseLike<{ data: unknown; error: DatabaseError | null }>;
}

/** The database's API answers at most this many rows at once (`max_rows` in supabase/config.toml). */
const MAX_ROWS = 1000;

/**
 * The account's rows of a table, all of them. Scoped to the account in the query itself, as every read of the data export
 * is (supabase-store.ts), not by Row Level Security alone. `order` ends in a column without ties, so no page of a long
 * list repeats or skips a row.
 */
async function select<T>(table: string, columns: string, ...order: string[]): Promise<T[]> {
  const db = await loadBrowserSupabase();
  const { data: signedIn } = await db.auth.getSession();
  if (!signedIn.session) throw new BookingsError("signedOut");
  const rows: T[] = [];
  for (;;) {
    let query = (db.from as unknown as (name: string) => { select: (columns: string) => TableQuery })(table).select(columns).eq("profile_id", signedIn.session.user.id);
    for (const column of order) query = query.order(column);
    const { data, error } = await query.range(rows.length, rows.length + MAX_ROWS - 1);
    if (error) throw databaseError(error);
    const page = (Array.isArray(data) ? data : []) as T[];
    rows.push(...page);
    if (page.length < MAX_ROWS) return rows;
  }
}

const TOO_SOON = "tooSoon";

/** The route's answers: `{ ok: true, … }` or `{ ok: false, error, reason? }` (the same codes as the database's). */
async function owner<T extends object>(body: Record<string, unknown>): Promise<T> {
  const token = await accessToken();
  if (!token) throw new BookingsError("signedOut");
  let response: Response;
  try {
    response = await fetch("/api/bookings/owner", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new BookingsError(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "failed");
  }
  const answer = (await response.json().catch(() => null)) as (T & { ok?: boolean; error?: string; reason?: string; field?: string }) | null;
  if (response.ok && answer?.ok === true) return answer;
  // A calendar read less than a minute ago (`calendarRead`): its own detail, so `readCalendar` can tell it apart.
  if (answer?.error === TOO_SOON) throw new BookingsError("limit", TOO_SOON);
  const known = KNOWN.find((entry) => entry === answer?.error);
  // The route's own refusals: the burst brake (429 rateLimited) waits like a limit; a lost session (401) asks to sign in,
  // a suspended account or a blocked address (403) does not.
  const code = known ?? (response.status === 429 ? "limit" : response.status === 503 ? "busy_retry" : response.status === 401 ? "signedOut" : response.status === 403 ? "forbidden" : "failed");
  throw new BookingsError(code, answer?.reason ?? answer?.field ?? null);
}

const WARNINGS: readonly OwnerWarning[] = ["notice", "window", "cap", "hours", "time_off", "holiday", "busy"];
const readWarnings = (value: unknown): OwnerWarning[] => (Array.isArray(value) ? value.filter((entry): entry is OwnerWarning => WARNINGS.includes(entry as OwnerWarning)) : []);

function saveAnswer(answer: { saved?: unknown; warnings?: unknown; mailed?: unknown; id?: unknown }): SaveAnswer {
  const warnings = readWarnings(answer.warnings);
  if (answer.saved !== true) return { saved: false, warnings };
  return { saved: true, warnings, mailed: answer.mailed === true, id: typeof answer.id === "string" ? answer.id : "" };
}

/** "[2026-12-24,2026-12-27)" → the dates both included; a span's "[from,to)" → its instants. */
function readRange(value: unknown): [string, string] | null {
  if (typeof value !== "string") return null;
  const match = /^([[(])"?([^,"]+)"?,"?([^,"\])]+)"?([\])])$/.exec(value.trim());
  if (!match) return null;
  return [match[2] ?? "", match[3] ?? ""];
}

function readTimeOff(row: { id: string; days: unknown; span: unknown; label: string | null }): TimeOff | null {
  const days = readRange(row.days);
  if (days) {
    // A daterange comes back half-open: [from, to + 1).
    const end = new Date(`${days[1]}T12:00:00Z`);
    end.setUTCDate(end.getUTCDate() - 1);
    return { id: row.id, label: row.label, fromDay: days[0], toDay: end.toISOString().slice(0, 10) };
  }
  const span = readRange(row.span);
  if (span) return { id: row.id, label: row.label, from: new Date(span[0]).toISOString(), to: new Date(span[1]).toISOString() };
  return null;
}

/** A settings patch in the database's names. */
const SETTING_COLUMNS: Readonly<Record<string, string>> = {
  enabled: "enabled",
  timeZone: "time_zone",
  holidayRegion: "holiday_region",
  minNoticeMinutes: "min_notice_minutes",
  maxDaysAhead: "max_days_ahead",
  slotStepMinutes: "slot_step_minutes",
  dailyCap: "daily_cap",
  approval: "approval",
  cancelUntilMinutes: "cancel_until_minutes",
  rescheduleMax: "reschedule_max",
  reminderMinutes: "reminder_minutes",
  phoneField: "phone_field",
  noteField: "note_field",
  discreetEmails: "discreet_emails",
  ownerLocale: "owner_locale",
  replyToVisible: "reply_to_visible",
  policy: "policy",
  paymentNote: "payment_note",
  pageAction: "page_action",
  hoursAreOpening: "hours_are_opening",
  busyStale: "busy_stale",
  busyAllDay: "busy_all_day",
  retentionDays: "retention_days",
  feedIncludesNames: "feed_includes_names",
};

export function settingsPatch(patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    const column = SETTING_COLUMNS[key];
    if (column) out[column] = value;
  }
  return out;
}

const revisionOf = (answer: unknown): number => (typeof answer === "object" && answer !== null && typeof (answer as { revision?: unknown }).revision === "number" ? (answer as { revision: number }).revision : 0);
const idsOf = (answer: unknown): string[] => {
  const ids = typeof answer === "object" && answer !== null ? (answer as { ids?: unknown }).ids : null;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
};

/** The settings the page's opening line goes by (`booking_hours_for`). */
const OPENING_SETTINGS = ["timeZone", "holidayRegion", "hoursAreOpening"] as const;

/**
 * A save of what the page says about its opening hours (ADR 0110 §7). The page's copy in the cache carries the next days,
 * and the visit after a quiet night would still get the old ones: "Jetzt geöffnet" on a day the owner has just taken off.
 * So the copies are dropped with the save; a refused save drops nothing.
 */
async function saveOpening<T>(save: Promise<T>): Promise<T> {
  const answer = await save;
  void refreshPublicPage("");
  return answer;
}

export const realClient: BookingsClient = {
  mode: "real",

  async state() {
    return readState(await rpc<unknown>("my_bookings_state")) ?? { settings: defaultSettings(), open: false, reasons: ["disabled"], paid: { open: false, reason: null }, dpa: { accepted: null, newest: null, ok: false, graceUntil: null }, notifyEmail: { address: null, verified: false, codePending: false }, counts: { requested: 0, upcoming: 0, flagged: 0, holds: 0 }, next: [] };
  },

  async list({ filter, search, from, to, cursor }) {
    const answer = await rpc<{ items?: unknown; next_cursor?: unknown } | null>("my_bookings", {
      list_filter: filter,
      search: search?.trim() ? search.trim() : null,
      from_at: from ?? null,
      to_at: to ?? null,
      list_cursor: cursor ?? null,
    });
    const items = Array.isArray(answer?.items) ? answer.items.map(readRow).filter((row) => row !== null) : [];
    return { items, next: typeof answer?.next_cursor === "string" ? answer.next_cursor : null };
  },

  async span(from, to) {
    const rows = [];
    let cursor: string | null = null;
    // A week holds few bookings; ten pages of 50 are far more than any calendar can hold.
    for (let page = 0; page < 10; page++) {
      const answer: { items?: unknown; next_cursor?: unknown } | null = await rpc("my_bookings", { list_filter: "all", from_at: from, to_at: to, list_cursor: cursor });
      const items = Array.isArray(answer?.items) ? answer.items.map(readRow).filter((row) => row !== null) : [];
      rows.push(...items);
      cursor = typeof answer?.next_cursor === "string" ? answer.next_cursor : null;
      if (!cursor) break;
    }
    return rows;
  },

  async detail(id) {
    const [booking, mails, agreements] = await Promise.all([rpc<unknown>("my_booking", { booking: id }), rpc<unknown>("my_booking_notifications", { booking: id }), orNone(rpc<unknown>("my_booking_agreements", { booking: id }))]);
    const detail = readDetail(booking);
    if (!detail) return null;
    return {
      ...detail,
      mails: Array.isArray(mails) ? mails.map(readMail).filter((mail) => mail !== null) : [],
      agreement: Array.isArray(agreements) ? readAgreement(agreements[0]) : null,
    };
  },

  async offer(): Promise<Offer> {
    const [places, services, options] = await Promise.all([
      select<{ id: string; kind: Offer["places"][number]["kind"]; label: string; detail: string | null; travel_before: number; travel_after: number; approval: "auto" | "manual" | null }>(
        "booking_places",
        "id, kind, label, detail, travel_before, travel_after, approval, position",
        "position",
        "id",
      ),
      select<{ id: string; title: string; description: string; currency: Offer["services"][number]["currency"]; buffer_before: number; buffer_after: number; min_notice_minutes: number | null; max_days_ahead: number | null; approval: "auto" | "manual" | null; active: boolean; withdrawal: Offer["services"][number]["withdrawal"] }>(
        "booking_services",
        "id, title, description, currency, buffer_before, buffer_after, min_notice_minutes, max_days_ahead, approval, active, withdrawal, position",
        "position",
        "id",
      ),
      select<{ id: string; service_id: string; minutes: number; place_id: string; price_mode: Offer["services"][number]["options"][number]["priceMode"]; price_cents: number | null }>(
        "booking_service_options",
        "id, service_id, minutes, place_id, price_mode, price_cents, position",
        "position",
        "id",
      ),
    ]);
    return {
      places: places.map((row) => ({ id: row.id, kind: row.kind, label: row.label, detail: row.detail, travelBefore: row.travel_before, travelAfter: row.travel_after, approval: row.approval })),
      services: services.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        currency: row.currency,
        bufferBefore: row.buffer_before,
        bufferAfter: row.buffer_after,
        minNoticeMinutes: row.min_notice_minutes,
        maxDaysAhead: row.max_days_ahead,
        approval: row.approval,
        active: row.active,
        withdrawal: row.withdrawal,
        options: options.filter((option) => option.service_id === row.id).map((option) => ({ id: option.id, minutes: option.minutes, placeId: option.place_id, priceMode: option.price_mode, priceCents: option.price_cents })),
      })),
    };
  },

  async calendar(): Promise<CalendarData> {
    const [hours, overrides, timeOff, holidays] = await Promise.all([
      select<{ weekday: number; start_minute: number; end_minute: number }>("booking_hours", "weekday, start_minute, end_minute", "weekday", "start_minute"),
      select<{ day: string; start_minute: number; end_minute: number }>("booking_day_overrides", "day, start_minute, end_minute", "day", "start_minute"),
      select<{ id: string; days: unknown; span: unknown; label: string | null }>("booking_time_off", "id, days, span, label", "created_at", "id"),
      select<{ day: string; open: boolean }>("booking_holiday_overrides", "day, open", "day"),
    ]);
    return {
      hours: hours.map((row) => ({ weekday: row.weekday, start: row.start_minute, end: row.end_minute })).sort((a, b) => a.weekday - b.weekday || a.start - b.start),
      overrides: overrides.map((row) => ({ day: row.day, start: row.start_minute, end: row.end_minute })).sort((a, b) => (a.day === b.day ? a.start - b.start : a.day < b.day ? -1 : 1)),
      timeOff: timeOff.map(readTimeOff).filter((entry) => entry !== null),
      holidayOverrides: holidays.map((row) => ({ day: row.day, open: row.open })),
    };
  },

  async times(booking, fromDay, toDay) {
    const answer = await owner<{ rows: AvailabilityRows | null }>({ action: "times", booking, fromDay, toDay });
    return answer.rows;
  },

  async add(input: AddInput) {
    return saveAnswer(await owner({ action: "add", ...input }));
  },

  async move(input: MoveInput) {
    return saveAnswer(await owner({ action: "move", ...input }));
  },

  async cancel(booking, message) {
    const answer = await owner<{ mailed?: boolean }>({ action: "cancel", booking, message });
    return { mailed: answer.mailed === true };
  },

  async decide(booking, accept, message) {
    const answer = await owner<{ decided?: boolean; mailed?: boolean }>({ action: "decide", booking, accept, message });
    return { decided: answer.decided === true, mailed: answer.mailed === true };
  },

  async resend(notification) {
    await owner({ action: "resend", notification });
  },

  async notifyEmailStart(email) {
    await owner({ action: "notifyEmail", email });
  },

  async noShow(booking) {
    await rpc("booking_owner_no_show", { booking });
  },

  async forget(booking, allOfVisitor) {
    const answer = await rpc<{ forgotten?: unknown } | null>("booking_owner_forget", { booking, all_of_visitor: allOfVisitor });
    return typeof answer?.forgotten === "number" ? answer.forgotten : 0;
  },

  async exportRows() {
    const rows = await rpc<unknown>("my_booking_export");
    return Array.isArray(rows) ? rows.map(readExportRow).filter((row) => row !== null) : [];
  },

  async withdrawals() {
    const rows = await orNone(rpc<unknown>("my_booking_withdrawals"));
    return Array.isArray(rows) ? rows.map(readWithdrawal).filter((row) => row !== null) : [];
  },

  async withdrawalDone(withdrawal, done) {
    await rpc("booking_withdrawal_done", { withdrawal, done });
  },

  async agreements() {
    const rows = await orNone(rpc<unknown>("my_booking_agreements"));
    return Array.isArray(rows) ? rows.map(readAgreement).filter((row) => row !== null) : [];
  },

  async kept() {
    const [settings, acceptances] = await Promise.all([
      select<{ health_answered_at: string | null }>("booking_settings", "health_answered_at", "profile_id"),
      select<{ version: string; accepted_at: string; name: string | null; address: string | null }>("booking_dpa_acceptances", "version, accepted_at, name, address", "id").catch((error: unknown) => {
        // A database before 20270101100000_booking_ready.sql has no such table.
        if (error instanceof BookingsError && error.code === "unavailable") return [];
        throw error;
      }),
    ]);
    return {
      settings: settings.length > 0,
      healthAnsweredAt: instant(settings[0]?.health_answered_at),
      acceptances: acceptances.map((row) => ({ version: row.version, acceptedAt: instant(row.accepted_at), name: row.name, address: row.address })),
    };
  },

  async stats(from, to) {
    const rows = await rpc<unknown>("my_booking_stats", { from_day: from, to_day: to });
    return Array.isArray(rows) ? rows.map(readDayStats).filter((row) => row !== null) : [];
  },

  async notifyEmailConfirm(code) {
    const answer = await rpc<{ ok?: boolean; reason?: string } | null>("booking_notify_email_confirm", { code });
    if (answer?.ok === true) return { ok: true };
    const reason = answer?.reason === "expired" || answer?.reason === "tries" ? answer.reason : "wrong";
    return { ok: false, reason };
  },

  async saveSettings(patch, revision) {
    const save = rpc("booking_settings_save", { patch: settingsPatch(patch), expected_revision: revision });
    return revisionOf(await (OPENING_SETTINGS.some((key) => key in patch) ? saveOpening(save) : save));
  },

  async savePlaces(places, revision) {
    const rows = places.map((place) => ({
      ...(place.id ? { id: place.id } : {}),
      kind: place.kind,
      label: place.label,
      detail: place.detail,
      travel_before: place.travelBefore,
      travel_after: place.travelAfter,
      approval: place.approval,
    }));
    const answer = await saveOpening(rpc("booking_places_save", { places: rows, expected_revision: revision }));
    return { revision: revisionOf(answer), ids: idsOf(answer) };
  },

  async saveServices(services, revision) {
    const rows = services.map((service) => ({
      ...(service.id ? { id: service.id } : {}),
      title: service.title,
      description: service.description,
      currency: service.currency,
      buffer_before: service.bufferBefore,
      buffer_after: service.bufferAfter,
      min_notice_minutes: service.minNoticeMinutes,
      max_days_ahead: service.maxDaysAhead,
      approval: service.approval,
      active: service.active,
      withdrawal: service.withdrawal,
      options: service.options.map((option) => ({
        ...(option.id ? { id: option.id } : {}),
        minutes: option.minutes,
        place_id: option.placeId,
        price_mode: option.priceMode,
        price_cents: option.priceMode === "fixed" ? option.priceCents : null,
      })),
    }));
    const answer = await rpc("booking_services_save", { services: rows, expected_revision: revision });
    return { revision: revisionOf(answer), ids: idsOf(answer) };
  },

  async saveHours(week, revision) {
    return revisionOf(await saveOpening(rpc("booking_hours_save", { week, expected_revision: revision })));
  },

  async saveOverride(day, ranges, revision) {
    return revisionOf(await saveOpening(rpc("booking_overrides_save", { override_day: day, ranges, expected_revision: revision })));
  },

  async saveTimeOff(entry, label, revision) {
    const body =
      "fromDay" in entry
        ? { ...(entry.id ? { id: entry.id } : {}), from_day: entry.fromDay, to_day: entry.toDay, label }
        : { ...(entry.id ? { id: entry.id } : {}), starts_at: entry.from, ends_at: entry.to, label };
    const answer = await saveOpening(rpc<{ id?: unknown; revision?: unknown }>("booking_time_off_save", { entry: body, expected_revision: revision }));
    return { id: typeof answer.id === "string" ? answer.id : "", revision: revisionOf(answer) };
  },

  async deleteTimeOff(id, revision) {
    return revisionOf(await saveOpening(rpc("booking_time_off_delete", { time_off_id: id, expected_revision: revision })));
  },

  async saveHolidayOverride(day, open, revision) {
    return revisionOf(await saveOpening(rpc("booking_holiday_override_save", { override_day: day, is_open: open, expected_revision: revision })));
  },

  async acceptDpa(version) {
    try {
      await rpc("booking_dpa_accept", { accepted_version: version });
    } catch (error) {
      // A newer version came since the page was read: nothing typed is wrong, the state has to be read again.
      throw error instanceof BookingsError && error.code === "invalid" && error.detail === "version" ? new BookingsError("conflict", "version") : error;
    }
  },

  async answerHealth(answer) {
    await rpc("booking_health_answer", { answer });
  },

  async rotateFeed() {
    const token = await rpc<unknown>("booking_feed_rotate");
    return typeof token === "string" ? token : "";
  },

  async stopFeed() {
    await rpc("booking_feed_stop");
  },

  async calendars() {
    const rows = await rpc<unknown>("my_booking_calendars");
    return Array.isArray(rows) ? rows.map(readCalendarRow).filter((row) => row !== null) : [];
  },

  async addCalendar(url, label) {
    const answer = await rpc<{ id?: unknown; label?: unknown; host?: unknown } | null>("booking_calendar_add", { url, label });
    const word = (value: unknown) => (typeof value === "string" ? value : "");
    return { id: word(answer?.id), label: word(answer?.label), host: word(answer?.host) };
  },

  async removeCalendar(id) {
    await rpc("booking_calendar_remove", { connection: id });
  },

  async readCalendar(id) {
    try {
      await owner({ action: "calendarRead", connection: id });
      return "read";
    } catch (error) {
      if (error instanceof BookingsError && error.detail === TOO_SOON) return "tooSoon";
      throw error;
    }
  },

  async busy(from, to) {
    const rows = await rpc<unknown>("my_booking_busy", { from_at: from, to_at: to });
    return Array.isArray(rows) ? rows.map(readBusySpan).filter((span) => span !== null) : [];
  },
};
