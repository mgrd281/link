/**
 * The slot engine (ADR 0110 §6, plan B3 slice 2). Pure: no I/O, the same on the server and in the browser. Its input
 * is one read of public.booking_availability (the account's hours, other hours on dates, time off, holidays with the
 * account's overrides, live bookings with their buffers and travel times, busy times of connected calendars, the live
 * bookings per local day and the options' durations, buffers, notice and window) for a range of the account's local
 * dates, an option, and `now`. Its output is UTC instants per creator-local day, grouped morning (before 12:00),
 * afternoon (12–17) and evening (from 17).
 *
 * Every start is judged exactly as public.booking_slot_problems judges it in SQL, problem by problem and in the same
 * order (notice; hours, time_off, holiday; window; cap; taken; busy), plus booking_create's request rule, which
 * booking_slot_allowed applies too: an option that asks for approval makes a request that lapses at
 * least(t + 24 h, start − 30 min), refused as `notice` when that is under 15 minutes away (so never a start sooner
 * than 45 minutes, BOOKING_LIMITS' request numbers):
 * - the integer hours rule: the local date and the start's wall minute come from the instant in the account's zone,
 *   the end minute is the start minute plus the elapsed minutes (never the end's wall clock), and one range of that
 *   date (the date's other hours if it has any, else its weekday's) must hold both, ending by 24:00;
 * - time off by dates covers the local dates from the start to the end; a span is a half-open overlap;
 * - a closed holiday on any of those dates;
 * - notice and window against `now` (absolute minutes and 24-hour days);
 * - the daily cap counts the start's local date;
 * - A and B fit only when B starts at or after A's end plus the larger of A's after and B's before (buffer plus travel),
 *   or the same with A and B swapped;
 * - a busy span of a connected calendar has no buffers of its own: a start fits when it lies at least the option's
 *   `before` after the span's end, or its end at least the option's `after` before the span's start (touching is free).
 *   `busyClosed` (a calendar that could not be read, while the owner wants no times then) makes every start busy.
 * The SQL side leaves `except_booking` out of the rows, so a move never collides with its own old time here either; a
 * booking's own copy in a connected calendar is dropped when that calendar is read. SQL also leaves out the all-day
 * spans the owner does not count. supabase/tests/bookings.test.sql checks the zone fixtures in SQL,
 * bookings_calendars.test.sql the busy times; slots-sql.test.ts compares the two sides on 10,000 random cases against
 * the local stack.
 *
 * Wall time to instant happens only here (lib/time/zoned.ts): a candidate in a spring-forward gap is dropped; on the
 * fall-back day both instants of the repeated hour are offered, each with its offset.
 */
import { addDays, dayIn, offsetMinutes, wallClock, wallToInstant, type Day } from "@/lib/time/zoned";

import { BOOKING_LIMITS } from "./limits";
import { isoWeekday } from "./week";

/** One option as booking_availability lists it: `before` and `after` are the service's buffer plus the place's travel. */
export interface EngineOption {
  id: string;
  serviceId: string;
  minutes: number;
  before: number;
  after: number;
  minNoticeMinutes: number;
  maxDaysAhead: number;
  /** The place's, else the service's, else the settings' approval: "manual" bookings are requests. */
  approval: "auto" | "manual";
}

/** public.booking_availability's answer (jsonb), as it arrives. */
export interface AvailabilityRows {
  timeZone: string;
  holidayRegion: string | null;
  slotStepMinutes: number | null;
  dailyCap: number | null;
  /** ISO weekday 1–7, minutes of the local day. */
  hours: readonly { weekday: number; start: number; end: number }[];
  overrides: readonly { day: Day; start: number; end: number }[];
  /** Whole local dates (both included), or an exact span. */
  timeOff: readonly ({ fromDay: Day; toDay: Day } | { from: string; to: string })[];
  holidays: readonly { day: Day; name: string; partial: boolean; closed: boolean }[];
  /** Live bookings near the range, without `except_booking`. */
  bookings: readonly { start: string; end: string; before: number; after: number }[];
  /** Busy times of connected calendars near the range, all-day ones only when the owner counts them. */
  busy?: readonly { start: string; end: string }[] | undefined;
  /** A calendar had no good read lately and the owner wants no times offered then: every start is busy. */
  busyClosed?: boolean | undefined;
  /** A calendar should be read again: the server schedules it after its answer. The engine does not use it. */
  calendarsDue?: boolean | undefined;
  counts: readonly { day: Day; count: number }[];
  options: readonly EngineOption[];
}

export type SlotProblem =
  "option" | "notice" | "hours" | "time_off" | "holiday" | "window" | "cap" | "taken" | "busy";
export type Period = "morning" | "afternoon" | "evening";

export interface Slot {
  /** UTC instants (ISO). */
  start: string;
  end: string;
  /** The wall clock in the account's zone, "HH:MM" (formatting is format.ts's). */
  label: string;
  /** The zone's offset at the start, so the repeated hour of the fall-back day can say which one it is. */
  offsetMinutes: number;
  /** One of the two instants of a wall clock that happens twice. */
  repeated: boolean;
  period: Period;
}

export interface DaySlots {
  day: Day;
  /** open: at least one slot; full: times fit the hours but are taken, busy or capped; closed: nothing to offer. */
  state: "open" | "full" | "closed";
  slots: Slot[];
}

/** A start's local date, its last local date, and the integer rule's minutes. */
export interface LocalSpan {
  day: Day;
  lastDay: Day;
  startMinute: number;
  endMinute: number;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * booking_create's request rule for a start `from` at `now` (both ms): a request would lapse at
 * least(now + 24 h, from − 30 min), and is refused when that is under 15 minutes after `now`.
 */
const requestTooSoon = (from: number, now: number) =>
  Math.min(
    now + BOOKING_LIMITS.requestHours * HOUR_MS,
    from - BOOKING_LIMITS.requestMarginMinutes * MINUTE_MS,
  ) <
  now + BOOKING_LIMITS.requestMinMinutes * MINUTE_MS;

/** The local date and minutes of a start of `minutes` minutes in `zone`, as booking_time_problems computes them. */
export function localSpan(zone: string, start: Date, minutes: number): LocalSpan {
  const clock = wallClock(zone, start);
  const startMinute = clock.hour * 60 + clock.minute;
  const end = start.getTime() + minutes * MINUTE_MS;
  return {
    day: dayIn(zone, start),
    lastDay: dayIn(zone, new Date(end - 1)),
    startMinute,
    endMinute: startMinute + minutes,
  };
}

const periodOf = (minute: number): Period =>
  minute < 720 ? "morning" : minute < 1020 ? "afternoon" : "evening";
const label = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

interface Prepared {
  zone: string;
  step: number | null;
  cap: number | null;
  weekly: Map<number, { start: number; end: number }[]>;
  overrides: Map<Day, { start: number; end: number }[]>;
  offDays: { from: Day; to: Day }[];
  offSpans: { from: number; to: number }[];
  closedHolidays: Set<Day>;
  bookings: { start: number; end: number; before: number; after: number }[];
  busy: { start: number; end: number }[];
  busyClosed: boolean;
  counts: Map<Day, number>;
  options: Map<string, EngineOption>;
}

function prepare(rows: AvailabilityRows): Prepared {
  const weekly = new Map<number, { start: number; end: number }[]>();
  for (const row of rows.hours)
    weekly.set(row.weekday, [...(weekly.get(row.weekday) ?? []), { start: row.start, end: row.end }]);
  const overrides = new Map<Day, { start: number; end: number }[]>();
  for (const row of rows.overrides)
    overrides.set(row.day, [...(overrides.get(row.day) ?? []), { start: row.start, end: row.end }]);
  const byStart = (a: { start: number }, b: { start: number }) => a.start - b.start;
  for (const list of [...weekly.values(), ...overrides.values()]) list.sort(byStart);
  return {
    zone: rows.timeZone,
    step: rows.slotStepMinutes,
    cap: rows.dailyCap,
    weekly,
    overrides,
    offDays: rows.timeOff.flatMap((row) => ("fromDay" in row ? [{ from: row.fromDay, to: row.toDay }] : [])),
    offSpans: rows.timeOff.flatMap((row) =>
      "from" in row ? [{ from: Date.parse(row.from), to: Date.parse(row.to) }] : [],
    ),
    closedHolidays: new Set(rows.holidays.filter((row) => row.closed).map((row) => row.day)),
    bookings: rows.bookings.map((row) => ({
      start: Date.parse(row.start),
      end: Date.parse(row.end),
      before: row.before,
      after: row.after,
    })),
    busy: (rows.busy ?? []).map((row) => ({ start: Date.parse(row.start), end: Date.parse(row.end) })),
    busyClosed: rows.busyClosed ?? false,
    counts: new Map(rows.counts.map((row) => [row.day, row.count])),
    options: new Map(rows.options.map((option) => [option.id, option])),
  };
}

/** The ranges of a local date: its other hours if it has any, else its weekday's. */
const rangesOf = (rows: Prepared, day: Day) =>
  rows.overrides.get(day) ?? rows.weekly.get(isoWeekday(day)) ?? [];

export interface SlotEngine {
  /** Every reason a start of the option is not bookable at `now`, in SQL's order; [] when it is. */
  problems: (optionId: string, start: Date, now: Date) => SlotProblem[];
  /** The slots of each local date of the range. */
  days: (optionId: string, now: Date) => DaySlots[];
}

/**
 * An engine over one availability read for the local dates `fromDay` to `toDay` (the dates it was read for). A start
 * whose dates fall outside them cannot be judged from these rows: `problems` throws a RangeError, `days` leaves it out.
 */
export function slotEngine(rows: AvailabilityRows, range: { fromDay: Day; toDay: Day }): SlotEngine {
  const data = prepare(rows);
  const inRange = (day: Day) => day >= range.fromDay && day <= range.toDay;

  function judge(option: EngineOption, start: Date, now: Date, span: LocalSpan): SlotProblem[] {
    const from = start.getTime();
    const to = from + option.minutes * MINUTE_MS;
    const problems: SlotProblem[] = [];
    if (
      from < now.getTime() + option.minNoticeMinutes * MINUTE_MS ||
      (option.approval === "manual" && requestTooSoon(from, now.getTime()))
    )
      problems.push("notice");
    const fits =
      span.endMinute <= 1440 &&
      rangesOf(data, span.day).some(
        (range) => range.start <= span.startMinute && span.endMinute <= range.end,
      );
    if (!fits) problems.push("hours");
    if (
      data.offDays.some((off) => off.from <= span.lastDay && span.day <= off.to) ||
      data.offSpans.some((off) => off.from < to && from < off.to)
    )
      problems.push("time_off");
    for (let day = span.day; day <= span.lastDay; day = addDays(day, 1))
      if (data.closedHolidays.has(day)) {
        problems.push("holiday");
        break;
      }
    if (from > now.getTime() + option.maxDaysAhead * DAY_MS) problems.push("window");
    if (data.cap !== null && (data.counts.get(span.day) ?? 0) >= data.cap) problems.push("cap");
    const taken = data.bookings.some(
      (booking) =>
        !(
          from >= booking.end + Math.max(booking.after, option.before) * MINUTE_MS ||
          booking.start >= to + Math.max(option.after, booking.before) * MINUTE_MS
        ),
    );
    if (taken) problems.push("taken");
    const busy =
      data.busyClosed ||
      data.busy.some(
        (span) => span.start < to + option.after * MINUTE_MS && span.end > from - option.before * MINUTE_MS,
      );
    if (busy) problems.push("busy");
    return problems;
  }

  function problems(optionId: string, start: Date, now: Date): SlotProblem[] {
    const option = data.options.get(optionId);
    if (!option) return ["option"];
    const span = localSpan(data.zone, start, option.minutes);
    if (!inRange(span.day) || !inRange(span.lastDay))
      throw new RangeError(`${start.toISOString()} lies outside ${range.fromDay}–${range.toDay}`);
    return judge(option, start, now, span);
  }

  function days(optionId: string, now: Date): DaySlots[] {
    const option = data.options.get(optionId);
    const result: DaySlots[] = [];
    for (let day = range.fromDay; day <= range.toDay; day = addDays(day, 1)) {
      if (!option) {
        result.push({ day, state: "closed", slots: [] });
        continue;
      }
      const step = data.step ?? option.minutes;
      const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
      const slots: Slot[] = [];
      let full = false;
      for (const hours of rangesOf(data, day))
        for (let minute = hours.start; minute + option.minutes <= hours.end; minute += step) {
          const wall = wallToInstant(data.zone, year, month, date, Math.floor(minute / 60), minute % 60);
          if (wall.status === "gap") continue;
          const instants = wall.status === "overlap" ? [wall.earlier, wall.later] : [wall.instant];
          for (const start of instants) {
            const span = localSpan(data.zone, start, option.minutes);
            if (!inRange(span.lastDay)) continue;
            const found = judge(option, start, now, span);
            if (found.length === 0)
              slots.push({
                start: start.toISOString(),
                end: new Date(start.getTime() + option.minutes * MINUTE_MS).toISOString(),
                label: label(minute),
                offsetMinutes: offsetMinutes(data.zone, start),
                repeated: wall.status === "overlap",
                period: periodOf(minute),
              });
            else if (found.every((problem) => problem === "cap" || problem === "taken" || problem === "busy"))
              full = true;
          }
        }
      slots.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
      result.push({ day, state: slots.length > 0 ? "open" : full ? "full" : "closed", slots });
    }
    return result;
  }

  return { problems, days };
}

/** The slots of each local date from `fromDay` to `toDay` for one option at `now`. */
export function availableSlots(input: {
  availability: AvailabilityRows;
  optionId: string;
  now: Date;
  fromDay: Day;
  toDay: Day;
}): DaySlots[] {
  return slotEngine(input.availability, input).days(input.optionId, input.now);
}

/** A day's slots by part of the day. */
export function groupSlots(slots: readonly Slot[]): Record<Period, Slot[]> {
  return {
    morning: slots.filter((slot) => slot.period === "morning"),
    afternoon: slots.filter((slot) => slot.period === "afternoon"),
    evening: slots.filter((slot) => slot.period === "evening"),
  };
}
