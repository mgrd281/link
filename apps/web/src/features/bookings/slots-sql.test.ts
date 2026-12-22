import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { addDays, dayIn, offsetMinutes, startOfDayIn, wallToInstant, type Day } from "@/lib/time/zoned";

import { field, literal, session } from "../../../e2e/db";
import { HOLIDAY_REGIONS, holidaysBetween } from "./holidays";
import {
  slotEngine,
  type AvailabilityRows,
  type EngineOption,
  type SlotEngine,
  type SlotProblem,
} from "./slots";

/**
 * The engine against SQL (ADR 0110 §6, plan B3 slice 2): random accounts (zones with summer time, half-hour and
 * recently changed rules; hours with breaks and touching ranges; other hours on dates; time off by dates and spans;
 * German holidays opened and closed; buffers, travel, notice, window, step and cap; approval by place, service or
 * settings; live and ended bookings; a moved booking left out; for half of them a connected calendar with one to six
 * busy spans, a quarter all-day, read lately or not, with either answer to busy_stale and busy_all_day) are written to
 * the local stack inside a transaction that is rolled back. booking_availability is read once per account at the
 * account's fixed clock, the engine judges random starts (offered slots, starts only the calendar refuses, grid times
 * and any minute), and booking_slot_allowed and booking_slot_problems judge the same starts at the same clock, the
 * latter with booking_create's request rule for options that ask for approval (as booking_slot_allowed applies it).
 * Every answer must agree: 40 accounts × 250 starts = 10,000 cases, plus each option's edges (review finding 12): one
 * minute before and at the clock plus its notice (and plus 45 minutes for an option that asks for approval), at and one
 * minute after the clock plus its days ahead × 24 hours, and, around up to two busy spans, the last start that fits
 * before and the first after (its buffer and travel kept) and a minute further in, each judged from a read of its own
 * around its day.
 *
 * Needs the local stack (`pnpm db:start`) and `psql`: LINKYO_LOCAL_DB=1 pnpm --filter @linkyo/web exec vitest run
 * src/features/bookings/slots-sql.test.ts. SLOT_PARITY_SEED repeats a run (each run prints its seed).
 */

const ENABLED = process.env.LINKYO_LOCAL_DB === "1";
const ACCOUNTS = 40;
const CASES_PER_ACCOUNT = 250;
const SEED = Number(process.env.SLOT_PARITY_SEED ?? Math.floor(Math.random() * 2 ** 31));

/** mulberry32: small, fast and the same everywhere, so a seed repeats a run. */
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const chance = (p: number) => next() < p;
  const uuid = () => {
    const hex = createHash("sha256").update(String(next())).update(String(next())).digest("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
  return { next, int, pick, chance, uuid };
}
type Random = ReturnType<typeof random>;

const ZONES = [
  "Europe/Berlin",
  "Europe/London",
  "America/New_York",
  "America/Sao_Paulo",
  "America/Nuuk",
  "America/Asuncion",
  "America/Santiago",
  "Africa/Cairo",
  "Asia/Kolkata",
  "Asia/Kathmandu",
  "Asia/Almaty",
  "Asia/Dubai",
  "Asia/Tehran",
  "Australia/Lord_Howe",
  "Australia/Adelaide",
  "Pacific/Auckland",
  "Europe/Kyiv",
  "UTC",
] as const;
const MINUTES = [5, 15, 20, 30, 45, 60, 75, 90, 120, 180, 240, 480] as const;
const REFERENCE = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

interface Ranged {
  start: number;
  end: number;
}

/** Up to `count` ranges of a day, sorted, never overlapping (touching allowed), on a random grid of minutes. */
function ranges(r: Random, count: number): Ranged[] {
  const grid = r.pick([1, 5, 15, 30, 60]);
  const points = Array.from({ length: count * 2 }, () =>
    Math.min(1440, Math.round(r.int(0, 1440) / grid) * grid),
  ).sort((a, b) => a - b);
  const found: Ranged[] = [];
  for (let index = 0; index + 1 < points.length; index += 2) {
    const start = points[index] ?? 0;
    const end = points[index + 1] ?? 0;
    if (start < end && start <= 1439) found.push({ start, end });
  }
  return found;
}

/** A day near one of the zone's offset changes in 2027–2028, or any day of those years. */
function rangeStart(r: Random, zone: string): Day {
  if (r.chance(0.6)) {
    const changes: Day[] = [];
    for (let day: Day = "2027-01-01"; day < "2028-12-31"; day = addDays(day, 1)) {
      const noon = new Date(`${day}T12:00:00Z`);
      if (offsetMinutes(zone, noon) !== offsetMinutes(zone, new Date(noon.getTime() + 86_400_000)))
        changes.push(addDays(day, 1));
    }
    if (changes.length > 0) return addDays(r.pick(changes), -r.int(0, 6));
  }
  return addDays("2027-01-01", r.int(0, 720));
}

interface Account {
  index: number;
  id: string;
  handle: string;
  zone: string;
  fromDay: Day;
  toDay: Day;
  now: Date;
  options: string[];
  liveBookings: string[];
  /** What the account's connected calendar was made as (null without one); the first two accounts cover both answers. */
  calendar: { stale: boolean; closed: boolean } | null;
  sql: string;
}

function account(r: Random, index: number): Account {
  const id = r.uuid();
  const handle = `sp-${id.slice(0, 8)}`;
  const zone = r.pick(ZONES);
  const fromDay = rangeStart(r, zone);
  const toDay = addDays(fromDay, r.int(3, 12));
  const start = startOfDayIn(zone, fromDay).getTime();
  // The clock: up to two days before the range, or inside it (notice cuts into the first days).
  const now = new Date(Math.floor((start - r.int(-3 * 1440, 2 * 1440) * 60_000) / 60_000) * 60_000);
  const user = literal(id);
  const region = r.chance(0.6) ? r.pick(HOLIDAY_REGIONS) : null;
  // The first account's calendar is stale and closes every time, the second's is stale and does not; the rest vary.
  const calendar =
    index < 2
      ? { stale: true, closed: index === 0 }
      : r.chance(0.5)
        ? { stale: r.chance(0.25), closed: r.chance(0.5) }
        : null;
  const busyStale = (calendar ? calendar.closed : r.chance(0.5)) ? "closed" : "open";
  const lines: string[] = [
    `insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at)
  values (${user}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', ${literal(`${handle}@example.com`)},
    jsonb_build_object('username', ${literal(handle)}, 'locale', 'de'), '{}', now(), now(), now());`,
    `insert into public.sites (profile_id, onboarded, theme, page, legal) values (${user}, true, '{}', jsonb_build_object(
  'profile', jsonb_build_object('displayName', 'Parität', 'visibility', jsonb_build_object('paused', false)),
  'blocks', jsonb_build_array(jsonb_build_object('id', 'web', 'type', 'link', 'title', 'Web', 'url', 'https://example.com/p'))),
  jsonb_build_object('name', 'Parität Muster', 'address', 'Musterstraße 1, 10115 Berlin', 'email', ${literal(`${handle}@example.com`)}));`,
    `insert into public.booking_settings (profile_id, enabled, time_zone, holiday_region, min_notice_minutes, max_days_ahead, slot_step_minutes,
    daily_cap, busy_stale, busy_all_day, dpa_version, dpa_accepted_at, health_answer, approval)
  values (${user}, true, ${literal(zone)}, ${region ? literal(region) : "null"}, ${String(r.pick([0, 0, 30, 120, 1440, r.int(0, 2880)]))},
    ${String(r.int(1, 30))}, ${r.chance(0.5) ? "null" : String(r.pick([5, 10, 15, 20, 30, 60]))}, ${r.chance(0.6) ? "null" : String(r.int(1, 4))},
    ${literal(busyStale)}, ${String(r.chance(0.5))}, (select v.version from public.booking_dpa_versions v where v.published_at <= now() order by v.published_at desc, v.version desc limit 1), now(), 'no',
    ${literal(r.pick(["auto", "manual"]))});`,
  ];
  // Approval: the place's, else the service's, else the settings'.
  const approval = (p: number) => (r.chance(p) ? "null" : literal(r.pick(["auto", "manual"])));
  // Places, services and options.
  const options: string[] = [];
  const places = Array.from({ length: r.int(1, 2) }, () => {
    const place = r.uuid();
    const visit = r.chance(0.4);
    lines.push(
      `insert into public.booking_places (id, profile_id, kind, label, detail, travel_before, travel_after, approval) values (${literal(place)}, ${user}, ${visit ? "'visit'" : "'studio'"}, 'Ort', 'Hauptstraße 2', ${visit ? String(r.int(0, 12) * 5) : "0"}, ${visit ? String(r.int(0, 12) * 5) : "0"}, ${approval(0.7)});`,
    );
    return place;
  });
  for (let service = 0; service < r.int(1, 2); service++) {
    const serviceId = r.uuid();
    lines.push(
      `insert into public.booking_services (id, profile_id, title, buffer_before, buffer_after, min_notice_minutes, max_days_ahead, position, approval)
  values (${literal(serviceId)}, ${user}, 'Leistung', ${String(r.int(0, 12) * 5)}, ${String(r.int(0, 12) * 5)}, ${r.chance(0.6) ? "null" : String(r.int(0, 1440))},
    ${r.chance(0.6) ? "null" : String(r.int(1, 20))}, ${String(service)}, ${approval(0.6)});`,
    );
    const used = new Set<string>();
    for (let option = 0; option < r.int(1, 3); option++) {
      const minutes = r.chance(0.8) ? r.pick(MINUTES) : r.int(5, 480);
      const place = r.pick(places);
      if (used.has(`${String(minutes)}|${place}`)) continue;
      used.add(`${String(minutes)}|${place}`);
      const optionId = r.uuid();
      options.push(optionId);
      lines.push(
        `insert into public.booking_service_options (id, service_id, profile_id, minutes, place_id, price_mode, position) values (${literal(optionId)}, ${literal(serviceId)}, ${user}, ${String(minutes)}, ${literal(place)}, 'free', ${String(option)});`,
      );
    }
  }
  // The week, other hours on a few dates, time off.
  for (let weekday = 1; weekday <= 7; weekday++)
    for (const range of ranges(r, r.pick([0, 1, 1, 2, 2, 3])))
      lines.push(
        `insert into public.booking_hours (profile_id, weekday, start_minute, end_minute) values (${user}, ${String(weekday)}, ${String(range.start)}, ${String(range.end)});`,
      );
  for (let count = r.int(0, 3), done = new Set<Day>(); done.size < count;) {
    const day = addDays(fromDay, r.int(-1, 13));
    if (done.has(day)) continue;
    done.add(day);
    const list = ranges(r, r.int(1, 2));
    for (const range of list.length > 0 ? list : [{ start: 600, end: 660 }])
      lines.push(
        `insert into public.booking_day_overrides (profile_id, day, start_minute, end_minute) values (${user}, ${literal(day)}, ${String(range.start)}, ${String(range.end)});`,
      );
  }
  for (let count = r.int(0, 2); count > 0; count--) {
    const first = addDays(fromDay, r.int(-1, 12));
    lines.push(
      `insert into public.booking_time_off (profile_id, days) values (${user}, daterange(${literal(first)}, ${literal(addDays(first, r.int(1, 3)))}, '[)'));`,
    );
  }
  for (let count = r.int(0, 2); count > 0; count--) {
    const from = start + r.int(-1440, 12 * 1440) * 60_000;
    const to = from + r.int(15, 2 * 1440) * 60_000;
    lines.push(
      `insert into public.booking_time_off (profile_id, span) values (${user}, tstzrange(${literal(new Date(from).toISOString())}, ${literal(new Date(to).toISOString())}, '[)'));`,
    );
  }
  for (const day of new Set(
    holidaysBetween(region, addDays(fromDay, -1), addDays(toDay, 1)).map((holiday) => holiday.day),
  ))
    if (r.chance(0.4))
      lines.push(
        `insert into public.booking_holiday_overrides (profile_id, day, open) values (${user}, ${literal(day)}, ${String(r.chance(0.5))});`,
      );
  // Bookings: live ones never overlap each other (bookings_no_overlap); ended ones may.
  const liveBookings: string[] = [];
  const taken: Ranged[] = [];
  for (let count = r.int(0, 10); count > 0; count--) {
    const from = Math.floor((start + r.int(-1440, 13 * 1440) * 60_000) / 300_000) * 300_000;
    const minutes = r.pick([15, 30, 45, 60, 90, 120, 180]);
    const to = from + minutes * 60_000;
    const status = r.pick([
      "confirmed",
      "confirmed",
      "requested",
      "pending_code",
      "cancelled_owner",
      "declined",
      "completed",
    ]);
    const live = ["confirmed", "requested", "pending_code"].includes(status);
    if (live && taken.some((other) => from < other.end && other.start < to)) continue;
    const bookingId = r.uuid();
    if (live) {
      taken.push({ start: from, end: to });
      liveBookings.push(bookingId);
    }
    const reference = `LY-${Array.from({ length: 6 }, () => REFERENCE.charAt(r.int(0, REFERENCE.length - 1))).join("")}`;
    lines.push(
      `insert into public.bookings (id, reference, profile_id, service_title, minutes, price_mode, currency, place_kind, place_label, buffer_before,
    buffer_after, travel_before, travel_after, starts_at, ends_at, status, source, idempotency_key, request_hash)
  values (${literal(bookingId)}, ${literal(reference)}, ${user}, 'Leistung', ${String(minutes)}, 'free', 'EUR', 'studio', 'Ort', ${String(r.int(0, 6) * 5)},
    ${String(r.int(0, 6) * 5)}, ${String(r.chance(0.3) ? r.int(0, 6) * 10 : 0)}, ${String(r.chance(0.3) ? r.int(0, 6) * 10 : 0)},
    ${literal(new Date(from).toISOString())}, ${literal(new Date(to).toISOString())}, ${literal(status)}, 'visitor', ${literal(r.uuid())}, ${literal("a".repeat(64))});`,
    );
  }
  if (calendar)
    lines.push(...calendarOf(r, { user, fromDay, toDay, zone, now, start, stale: calendar.stale }));
  return {
    index,
    id,
    handle,
    zone,
    fromDay,
    toDay,
    now,
    options,
    liveBookings,
    calendar,
    sql: lines.join("\n"),
  };
}

/**
 * A connected calendar with one to six busy spans in the range: a quarter all-day (whole local dates), the rest timed,
 * some to the second, overlapping each other as events do. Its last good read (or, never read, its making) lies well
 * away from the 30 minutes that make it stale: at most 20 minutes old, or 45 minutes to two days.
 */
function calendarOf(
  r: Random,
  {
    user,
    fromDay,
    toDay,
    zone,
    now,
    start,
    stale,
  }: { user: string; fromDay: Day; toDay: Day; zone: string; now: Date; start: number; stale: boolean },
): string[] {
  const id = r.uuid();
  const ago = (minutes: number) => literal(new Date(now.getTime() - minutes * MINUTE_MS).toISOString());
  const age = stale ? r.int(45, 2 * 1440) : r.int(0, 20);
  const neverRead = r.chance(0.2);
  const lines = [
    `insert into public.connections (id, profile_id, provider, vault_secret_id, label, host, url_hash, state, last_read_at, last_ok_at, created_at)
  select ${literal(id)}, ${user}, 'ics', vault.create_secret('https://example.org/p.ics', ${literal(`calendar:${id}`)}), 'Kalender', 'example.org',
    ${literal(createHash("sha256").update(id).digest("hex"))}, ${literal(neverRead ? "new" : stale ? "stale" : "ok")}, ${neverRead ? "null" : ago(r.int(0, age))},
    ${neverRead ? "null" : ago(age)}, ${ago(neverRead ? age : age + r.int(1, 10_000))};`,
  ];
  const days = Math.round((Date.parse(toDay) - Date.parse(fromDay)) / DAY_MS) + 1;
  for (let count = r.int(1, 6); count > 0; count--) {
    const allDay = r.chance(0.25);
    const first = addDays(fromDay, r.int(-1, days - 1));
    const from = allDay
      ? startOfDayIn(zone, first).getTime()
      : start + r.int(-24 * 12, days * 24 * 12) * 5 * MINUTE_MS + (r.chance(0.2) ? r.int(1, 59) * 1000 : 0);
    const to = allDay
      ? startOfDayIn(zone, addDays(first, r.int(1, 2))).getTime()
      : from + r.pick([10, 15, 25, 30, 45, 60, 90, 120, 240, 600]) * MINUTE_MS;
    lines.push(
      `insert into public.booking_busy (profile_id, connection_id, span, all_day) values (${user}, ${literal(id)}, tstzrange(${literal(new Date(from).toISOString())}, ${literal(new Date(to).toISOString())}, '[)'), ${String(allDay)});`,
    );
  }
  return lines;
}

interface Case {
  account: Account;
  option: string;
  start: Date;
  except: string | null;
  /** Which edge of the option the start sits on, for a random start null. */
  edge: string | null;
}

/**
 * Each option's edges at the account's clock: notice and window (absolute minutes and 24-hour days, as SQL counts
 * them), and the request margin of an option that asks for approval (booking_create refuses a request that would lapse
 * under 15 minutes from now, so a start under 45 minutes away). Then the edges of up to two busy times: the last start
 * that ends early enough before, the first late enough after, and both a minute further in. A busy time given to the
 * second has its fitting starts rounded outwards to whole minutes.
 */
function edgesOf(
  option: EngineOption,
  now: Date,
  busy: NonNullable<AvailabilityRows["busy"]>,
): { edge: string; start: Date }[] {
  const at = (ms: number) => new Date(now.getTime() + ms);
  const notice = option.minNoticeMinutes * MINUTE_MS;
  const window = option.maxDaysAhead * DAY_MS;
  return [
    { edge: "notice − 1 min", start: at(notice - MINUTE_MS) },
    { edge: "notice", start: at(notice) },
    { edge: "window", start: at(window) },
    { edge: "window + 1 min", start: at(window + MINUTE_MS) },
    ...(option.approval === "manual"
      ? [
          { edge: "request − 1 min", start: at(44 * MINUTE_MS) },
          { edge: "request", start: at(45 * MINUTE_MS) },
        ]
      : []),
    ...busy.slice(0, 2).flatMap((span) => {
      const before =
        Math.floor(Date.parse(span.start) / MINUTE_MS) * MINUTE_MS -
        (option.after + option.minutes) * MINUTE_MS;
      const after = Math.ceil(Date.parse(span.end) / MINUTE_MS) * MINUTE_MS + option.before * MINUTE_MS;
      return [
        { edge: "before busy", start: new Date(before) },
        { edge: "before busy + 1 min", start: new Date(before + MINUTE_MS) },
        { edge: "after busy − 1 min", start: new Date(after - MINUTE_MS) },
        { edge: "after busy", start: new Date(after) },
      ];
    }),
  ];
}

/** The clock every booking function judges by, fixed per call (booking_clock reads `test.clock` in this transaction). */
const FIXED_CLOCK = `create or replace function public.booking_clock() returns timestamptz
language sql volatile set search_path = '' as $$
  select coalesce(nullif(current_setting('test.clock', true), '')::timestamptz, pg_catalog.clock_timestamp());
$$;
create function pg_temp.parity(at timestamptz, handle text, slot_option uuid, slot_start timestamptz, except_booking uuid, account uuid)
returns text language plpgsql as $$
declare
  problems text[];
begin
  perform set_config('test.clock', at::text, true);
  problems := public.booking_slot_problems(account, slot_option, slot_start, at, except_booking);
  -- booking_create's request rule for an option that asks for approval: 'notice' when the request would lapse under
  -- 15 minutes from now (booking_slot_allowed applies the same rule).
  if not 'notice' = any(problems) and exists (select 1 from public.booking_service_options so
      join public.booking_services v on v.id = so.service_id
      join public.booking_places p on p.id = so.place_id
      join public.booking_settings s on s.profile_id = so.profile_id
      where so.id = slot_option and so.profile_id = account and coalesce(p.approval, v.approval, s.approval) = 'manual')
    and least(at + make_interval(hours => public.booking_limit('request_hours')),
      slot_start - make_interval(mins => public.booking_limit('request_margin_minutes')))
      < at + make_interval(mins => public.booking_limit('request_min_minutes')) then
    problems := array['notice'] || problems;
  end if;
  return public.booking_slot_allowed(handle, slot_option, slot_start, except_booking)::text || '|' || array_to_string(problems, ',');
end;
$$;
-- The engine's read at the same clock, so a calendar's age is judged alike on both sides.
create function pg_temp.availability(at timestamptz, handle text, from_day date, to_day date, except_booking uuid)
returns jsonb language plpgsql as $$
begin
  perform set_config('test.clock', at::text, true);
  return public.booking_availability(handle, from_day, to_day, except_booking);
end;
$$;`;

describe.skipIf(!ENABLED)("the slot engine and SQL agree (property test, local stack)", () => {
  it(
    `10,000 random starts and every option's edges: the same answer from slots.ts, booking_slot_allowed and booking_slot_problems (seed ${String(SEED)})`,
    { timeout: 600_000 },
    async () => {
      const r = random(SEED);
      const accounts = Array.from({ length: ACCOUNTS }, (_, index) => account(r, index));
      const exceptOf = new Map(
        accounts.map((entry) => [
          entry.id,
          entry.liveBookings.length > 0 && r.chance(0.3) ? r.pick(entry.liveBookings) : null,
        ]),
      );
      const seed = accounts.map((entry) => entry.sql).join("\n");

      // 1. The engine's read, in a transaction of its own that is rolled back.
      const read = await session(`begin;
${seed}
${FIXED_CLOCK}
${accounts
  .map((entry) => {
    const except = exceptOf.get(entry.id);
    return `select 'avail-${String(entry.index)}', pg_temp.availability(${literal(entry.now.toISOString())}, ${literal(entry.handle)}, ${literal(addDays(entry.fromDay, -1))}, ${literal(addDays(entry.toDay, 1))}, ${except ? literal(except) : "null"});`;
  })
  .join("\n")}
rollback;`);
      expect(read.code, read.messages).toBe(0);

      // 2. The engine judges random starts.
      const cases: Case[] = [];
      const expected: SlotProblem[][] = [];
      let offered = 0;
      for (const entry of accounts) {
        const rows = JSON.parse(field(read, `avail-${String(entry.index)}`)) as AvailabilityRows | null;
        expect(rows, `account ${String(entry.index)} has an offer`).not.toBeNull();
        if (!rows) continue;
        const range = { fromDay: addDays(entry.fromDay, -1), toDay: addDays(entry.toDay, 1) };
        const engine = slotEngine(rows, range);
        const except = exceptOf.get(entry.id) ?? null;
        const offers = (from: SlotEngine, option: string) =>
          from
            .days(option, entry.now)
            .filter((day) => day.day >= entry.fromDay && day.day <= entry.toDay)
            .flatMap((day) => day.slots);
        const listed = new Map(entry.options.map((option) => [option, offers(engine, option)]));
        // What the account would offer without its calendar and does not: starts that only a busy time refuses.
        const withoutBusy = slotEngine({ ...rows, busy: [], busyClosed: false }, range);
        const hidden = new Map(
          entry.options.map((option) => {
            const free = new Set(listed.get(option)?.map((slot) => slot.start));
            return [option, offers(withoutBusy, option).filter((slot) => !free.has(slot.start))];
          }),
        );
        for (let count = 0; count < CASES_PER_ACCOUNT; count++) {
          // Unknown options are part of the answer map too, once in a while.
          const option = r.chance(0.01) ? r.uuid() : r.pick(entry.options);
          const slots = listed.get(option) ?? [];
          const kept = hidden.get(option) ?? [];
          let start: Date;
          const kind = r.next();
          if (kind < 0.1 && kept.length > 0) start = new Date(r.pick(kept).start);
          else if (kind < 0.35 && slots.length > 0) start = new Date(r.pick(slots).start);
          else if (kind < 0.7) {
            // A wall time on a step of 5 minutes, either instant of a repeated hour.
            const day = addDays(
              entry.fromDay,
              r.int(0, Math.round((Date.parse(entry.toDay) - Date.parse(entry.fromDay)) / 86_400_000)),
            );
            const minute = r.int(0, 287) * 5;
            const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
            const wall = wallToInstant(entry.zone, year, month, date, Math.floor(minute / 60), minute % 60);
            start = r.chance(0.5) ? wall.earlier : wall.later;
          } else {
            const from = startOfDayIn(entry.zone, entry.fromDay).getTime();
            const to = startOfDayIn(entry.zone, addDays(entry.toDay, 1)).getTime();
            start = new Date(Math.floor((from + r.next() * (to - from)) / 60_000) * 60_000);
          }
          const day = dayIn(entry.zone, start);
          if (day < entry.fromDay || day > entry.toDay) {
            count--;
            continue;
          }
          const problems = engine.problems(option, start, entry.now);
          if (problems.length === 0) offered++;
          cases.push({ account: entry, option, start, except, edge: null });
          expected.push(problems);
        }
      }
      expect(cases).toHaveLength(ACCOUNTS * CASES_PER_ACCOUNT);

      // The calendars' rows arrive as they were made: spans only from the accounts that have a calendar, closed only when
      // it is stale and its owner wants that.
      for (const entry of accounts) {
        const rows = JSON.parse(field(read, `avail-${String(entry.index)}`)) as AvailabilityRows;
        expect(rows.busyClosed, `account ${String(entry.index)} closed`).toBe(
          entry.calendar !== null && entry.calendar.stale && entry.calendar.closed,
        );
        if (entry.calendar === null)
          expect(rows.busy, `account ${String(entry.index)} without a calendar`).toEqual([]);
      }

      // 2b. Every option's edges, each judged from a read of the three local dates around it (the edges of the window lie
      // beyond the random range), in another transaction over the same writes.
      const edges: { entry: Account; option: EngineOption; edge: string; start: Date; day: Day }[] = [];
      for (const entry of accounts) {
        const rows = JSON.parse(field(read, `avail-${String(entry.index)}`)) as AvailabilityRows;
        for (const option of rows.options)
          for (const { edge, start } of edgesOf(option, entry.now, rows.busy ?? []))
            edges.push({ entry, option, edge, start, day: dayIn(entry.zone, start) });
      }
      const readKey = (entry: Account, day: Day) => `edge-${String(entry.index)}-${day}`;
      const edgeReads = new Map(edges.map((edge) => [readKey(edge.entry, edge.day), edge]));
      const edgeRead = await session(`begin;
${seed}
${FIXED_CLOCK}
${[...edgeReads.entries()]
  .map(([key, { entry, day }]) => {
    const except = exceptOf.get(entry.id);
    return `select ${literal(key)}, pg_temp.availability(${literal(entry.now.toISOString())}, ${literal(entry.handle)}, ${literal(addDays(day, -1))}, ${literal(addDays(day, 1))}, ${except ? literal(except) : "null"});`;
  })
  .join("\n")}
rollback;`);
      expect(edgeRead.code, edgeRead.messages).toBe(0);
      const edgeEngines = new Map(
        [...edgeReads.entries()].map(([key, { day }]) => [
          key,
          slotEngine(JSON.parse(field(edgeRead, key)) as AvailabilityRows, {
            fromDay: addDays(day, -1),
            toDay: addDays(day, 1),
          }),
        ]),
      );
      const edgeKinds = new Map<string, number>();
      for (const { entry, option, edge, start, day } of edges) {
        const engine = edgeEngines.get(readKey(entry, day));
        if (!engine) throw new Error(`no read for ${readKey(entry, day)}`);
        cases.push({
          account: entry,
          option: option.id,
          start,
          except: exceptOf.get(entry.id) ?? null,
          edge,
        });
        expected.push(engine.problems(option.id, start, entry.now));
        edgeKinds.set(edge, (edgeKinds.get(edge) ?? 0) + 1);
      }
      // Every option has its four edges, and some options ask for approval.
      expect(edgeKinds.get("notice"), "notice edges").toBeGreaterThanOrEqual(ACCOUNTS);
      expect(edgeKinds.get("window + 1 min"), "window edges").toBe(edgeKinds.get("notice"));
      expect(edgeKinds.get("request") ?? 0, "request edges").toBeGreaterThan(0);
      expect(edgeKinds.get("after busy") ?? 0, "busy edges").toBeGreaterThan(20);

      // 3. SQL judges the same starts at the same clock, after the same writes, rolled back again.
      const judged = await session(`begin;
${seed}
${FIXED_CLOCK}
${cases
  .map(
    (entry, index) =>
      `select 'case-${String(index)}', pg_temp.parity(${literal(entry.account.now.toISOString())}, ${literal(entry.account.handle)}, ${literal(entry.option)}, ${literal(entry.start.toISOString())}, ${entry.except ? literal(entry.except) : "null"}, ${literal(entry.account.id)});`,
  )
  .join("\n")}
rollback;`);
      expect(judged.code, judged.messages).toBe(0);

      const answers = new Map(
        judged.rows.map((row) => [row.slice(0, row.indexOf("|")), row.slice(row.indexOf("|") + 1)]),
      );
      const differences: string[] = [];
      cases.forEach((entry, index) => {
        const answer = answers.get(`case-${String(index)}`);
        expect(answer, `case ${String(index)} has an answer`).toBeDefined();
        const [allowed = "", problems = ""] = (answer ?? "").split("|");
        const sql = problems === "" ? [] : problems.split(",");
        const engine = expected[index] ?? [];
        // booking_slot_problems answers 'option' alone for an unknown option, as the engine does.
        if (sql.join(",") !== engine.join(",") || (allowed === "true") !== (engine.length === 0))
          differences.push(
            `account ${String(entry.account.index)} (${entry.account.zone}, clock ${entry.account.now.toISOString()}) option ${entry.option} at ${entry.start.toISOString()}${entry.edge ? ` (${entry.edge})` : ""}: engine [${engine.join(",")}], SQL ${allowed} [${sql.join(",")}]`,
          );
      });
      const drawn = expected.slice(0, ACCOUNTS * CASES_PER_ACCOUNT);
      const busyCases = drawn.filter((problems) => problems.includes("busy")).length;
      const onlyBusy = drawn.filter((problems) => problems.join() === "busy").length;
      process.stdout.write(
        `slot parity, seed ${String(SEED)}: ${String(ACCOUNTS * CASES_PER_ACCOUNT)} random cases (${String(offered)} bookable, ${String(busyCases)} busy, ${String(onlyBusy)} only for that) and ${String(edges.length)} edges, ${String(differences.length)} differ\n`,
      );
      // Both kinds of answer must be well represented, or the test proves little.
      expect(offered, "bookable starts among the cases").toBeGreaterThan(1000);
      expect(cases.length - offered, "refused starts among the cases").toBeGreaterThan(1000);
      expect(busyCases, "busy starts among the cases").toBeGreaterThan(500);
      expect(onlyBusy, "starts refused for busy alone among the cases").toBeGreaterThan(100);
      expect(
        differences.slice(0, 20),
        `seed ${String(SEED)}: ${String(differences.length)} of ${String(cases.length)} differ`,
      ).toEqual([]);
      // And the edges decide (both sides agree, so either may be asked): a minute before the notice edge is refused for
      // notice, a minute after the window edge for window, the window edge itself is inside the window; a minute further
      // into a busy time is busy.
      cases.forEach((entry, index) => {
        if (entry.edge === "notice − 1 min" || entry.edge === "request − 1 min")
          expect(expected[index], `${entry.edge} of ${entry.option}`).toContain("notice");
        if (entry.edge === "window + 1 min")
          expect(expected[index], `${entry.edge} of ${entry.option}`).toContain("window");
        if (entry.edge === "window")
          expect(expected[index], `${entry.edge} of ${entry.option}`).not.toContain("window");
        if (entry.edge === "before busy + 1 min" || entry.edge === "after busy − 1 min")
          expect(expected[index], `${entry.edge} of ${entry.option}`).toContain("busy");
      });
    },
  );
});
