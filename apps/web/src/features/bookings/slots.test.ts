import { describe, expect, it } from "vitest";

import { addDays, wallToInstant } from "@/lib/time/zoned";

import zonesFixture from "./__fixtures__/zones.json";
import {
  availableSlots,
  groupSlots,
  localSpan,
  slotEngine,
  type AvailabilityRows,
  type EngineOption,
} from "./slots";
import { isoWeekday } from "./week";

const OPTION: EngineOption = {
  id: "o-60",
  serviceId: "s-1",
  minutes: 60,
  before: 0,
  after: 0,
  minNoticeMinutes: 0,
  maxDaysAhead: 365,
  approval: "auto",
};
const LONG_AGO = new Date("2026-12-20T00:00:00Z");

/** Monday to Sunday the same ranges. */
const everyDay = (start: number, end: number) =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start, end }));

function rows(over: Partial<AvailabilityRows> = {}): AvailabilityRows {
  return {
    timeZone: "Europe/Berlin",
    holidayRegion: null,
    slotStepMinutes: null,
    dailyCap: null,
    hours: everyDay(540, 1020),
    overrides: [],
    timeOff: [],
    holidays: [],
    bookings: [],
    counts: [],
    options: [OPTION],
    ...over,
  };
}

/** A Berlin wall clock ("2027-03-02 10:00") as an instant (the earlier one in an overlap). */
const berlin = (local: string) => {
  const [day = "", time = ""] = local.split(" ");
  const [year, month, date] = day.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return wallToInstant("Europe/Berlin", year ?? 0, month ?? 0, date ?? 0, hour ?? 0, minute ?? 0).instant;
};

const times = (day: { slots: readonly { label: string }[] } | undefined) =>
  day?.slots.map((slot) => slot.label);

describe("the integer hours rule on the zone fixtures (ADR 0110 §6; pgTAP asserts the same rows in SQL)", () => {
  it.each(zonesFixture.slots.map((row) => [row.name, row] as const))("%s", (_name, row) => {
    const start = new Date(row.start);
    expect(localSpan(row.zone, start, row.minutes)).toMatchObject({
      day: row.day,
      startMinute: row.startMinute,
      endMinute: row.endMinute,
    });
    const availability = rows({
      timeZone: row.zone,
      hours: row.hours.map(([from = 0, to = 0]) => ({ weekday: isoWeekday(row.day), start: from, end: to })),
      options: [{ ...OPTION, minutes: row.minutes }],
    });
    const engine = slotEngine(availability, { fromDay: addDays(row.day, -1), toDay: addDays(row.day, 1) });
    const dayBefore = new Date(start.getTime() - 86_400_000);
    expect(engine.problems(OPTION.id, start, dayBefore)).toEqual(row.allowed ? [] : ["hours"]);
  });
});

describe("the slots of a day", () => {
  const day = "2027-03-02"; // a Tuesday

  it("steps by the duration unless the settings name a step", () => {
    const hours = everyDay(540, 720);
    expect(
      times(
        availableSlots({
          availability: rows({ hours }),
          optionId: OPTION.id,
          now: LONG_AGO,
          fromDay: day,
          toDay: day,
        })[0],
      ),
    ).toEqual(["09:00", "10:00", "11:00"]);
    expect(
      times(
        availableSlots({
          availability: rows({ hours, slotStepMinutes: 30 }),
          optionId: OPTION.id,
          now: LONG_AGO,
          fromDay: day,
          toDay: day,
        })[0],
      ),
    ).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00"]);
  });

  it("UTC instants, grouped morning (before 12), afternoon (12–17) and evening (from 17)", () => {
    const [today] = availableSlots({
      availability: rows({ hours: everyDay(660, 1140) }),
      optionId: OPTION.id,
      now: LONG_AGO,
      fromDay: day,
      toDay: day,
    });
    expect(today?.slots[0]).toMatchObject({
      start: "2027-03-02T10:00:00.000Z",
      end: "2027-03-02T11:00:00.000Z",
      label: "11:00",
      offsetMinutes: 60,
      repeated: false,
      period: "morning",
    });
    const groups = groupSlots(today?.slots ?? []);
    expect(groups.morning.map((slot) => slot.label)).toEqual(["11:00"]);
    expect(groups.afternoon.map((slot) => slot.label)).toEqual(["12:00", "13:00", "14:00", "15:00", "16:00"]);
    expect(groups.evening.map((slot) => slot.label)).toEqual(["17:00", "18:00"]);
  });

  it("a break is a gap between ranges; a slot must fit in one range (touching ranges do not join)", () => {
    const hours = [
      { weekday: 2, start: 540, end: 720 },
      { weekday: 2, start: 780, end: 900 },
    ];
    expect(
      times(
        availableSlots({
          availability: rows({ hours, slotStepMinutes: 30 }),
          optionId: OPTION.id,
          now: LONG_AGO,
          fromDay: day,
          toDay: day,
        })[0],
      ),
    ).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00", "13:00", "13:30", "14:00"]);
    const engine = slotEngine(
      rows({
        hours: [
          { weekday: 2, start: 540, end: 600 },
          { weekday: 2, start: 600, end: 660 },
        ],
      }),
      { fromDay: day, toDay: day },
    );
    expect(engine.problems(OPTION.id, berlin("2027-03-02 09:30"), LONG_AGO)).toEqual(["hours"]);
  });

  it("other hours on a date replace the weekday's", () => {
    const availability = rows({ overrides: [{ day, start: 600, end: 660 }] });
    expect(
      times(
        availableSlots({
          availability,
          optionId: OPTION.id,
          now: LONG_AGO,
          fromDay: day,
          toDay: addDays(day, 1),
        })[0],
      ),
    ).toEqual(["10:00"]);
    expect(
      times(
        availableSlots({
          availability,
          optionId: OPTION.id,
          now: LONG_AGO,
          fromDay: day,
          toDay: addDays(day, 1),
        })[1],
      ),
    ).toHaveLength(8);
  });

  it("a slot ending at 24:00 is offered, one crossing midnight is not", () => {
    const [today] = availableSlots({
      availability: rows({
        hours: everyDay(1320, 1440),
        options: [{ ...OPTION, minutes: 90 }],
        slotStepMinutes: 30,
      }),
      optionId: OPTION.id,
      now: LONG_AGO,
      fromDay: day,
      toDay: day,
    });
    expect(times(today)).toEqual(["22:00", "22:30"]);
  });
});

describe("daylight saving: gaps dropped, the repeated hour offered twice with its offset", () => {
  it("Berlin, 28 March 2027: 02:00 and 02:30 do not exist", () => {
    const [today] = availableSlots({
      availability: rows({ hours: everyDay(0, 300), options: [{ ...OPTION, minutes: 30 }] }),
      optionId: OPTION.id,
      now: LONG_AGO,
      fromDay: "2027-03-28",
      toDay: "2027-03-28",
    });
    expect(times(today)).toEqual(["00:00", "00:30", "01:00", "01:30", "03:00", "03:30", "04:00", "04:30"]);
  });

  it("Berlin, 31 October 2027: 02:00 and 02:30 happen twice, each with its own offset, in the order they happen", () => {
    const [today] = availableSlots({
      availability: rows({ hours: everyDay(60, 240), options: [{ ...OPTION, minutes: 30 }] }),
      optionId: OPTION.id,
      now: LONG_AGO,
      fromDay: "2027-10-31",
      toDay: "2027-10-31",
    });
    expect(
      today?.slots.map(
        (slot) => `${slot.label} ${String(slot.offsetMinutes)}${slot.repeated ? " repeated" : ""}`,
      ),
    ).toEqual([
      "01:00 120",
      "01:30 120",
      "02:00 120 repeated",
      "02:30 120 repeated",
      "02:00 60 repeated",
      "02:30 60 repeated",
      "03:00 60",
      "03:30 60",
    ]);
    expect(today?.slots.map((slot) => slot.start)).toContain("2027-10-31T01:30:00.000Z");
  });

  it("Cairo, 30 April 2027: the day begins at 01:00", () => {
    const [today] = availableSlots({
      availability: rows({ timeZone: "Africa/Cairo", hours: everyDay(0, 180) }),
      optionId: OPTION.id,
      now: LONG_AGO,
      fromDay: "2027-04-30",
      toDay: "2027-04-30",
    });
    expect(times(today)).toEqual(["01:00", "02:00"]);
  });

  it("Lord Howe, 3 October 2027: the 30-minute gap", () => {
    const [today] = availableSlots({
      availability: rows({
        timeZone: "Australia/Lord_Howe",
        hours: everyDay(60, 240),
        options: [{ ...OPTION, minutes: 30 }],
      }),
      optionId: OPTION.id,
      now: LONG_AGO,
      fromDay: "2027-10-03",
      toDay: "2027-10-03",
    });
    expect(times(today)).toEqual(["01:00", "01:30", "02:30", "03:00", "03:30"]);
  });
});

describe("notice, window, cap, bookings with buffers and travel", () => {
  const day = "2027-03-02";

  it("notice: nothing that starts sooner than the option's notice", () => {
    const engine = slotEngine(
      rows({ slotStepMinutes: 30, options: [{ ...OPTION, minNoticeMinutes: 120 }] }),
      { fromDay: day, toDay: day },
    );
    const now = berlin("2027-03-02 09:30");
    expect(engine.days(OPTION.id, now)[0]?.slots[0]?.label).toBe("11:30");
    expect(engine.problems(OPTION.id, berlin("2027-03-02 11:00"), now)).toEqual(["notice"]);
    expect(engine.problems(OPTION.id, berlin("2027-03-02 11:30"), now)).toEqual([]);
  });

  it("an option that asks for approval: no start sooner than 45 minutes, booking_create's request margin (review 8)", () => {
    const manual = { ...OPTION, approval: "manual" as const };
    const engine = slotEngine(rows({ slotStepMinutes: 5, options: [manual] }), { fromDay: day, toDay: day });
    const now = berlin("2027-03-02 09:00");
    // A request lapses at least(now + 24 h, start − 30 min) and is refused under 15 minutes: 09:44 is refused, 09:45 not.
    expect(engine.problems(OPTION.id, berlin("2027-03-02 09:44"), now)).toEqual(["notice"]);
    expect(engine.problems(OPTION.id, berlin("2027-03-02 09:45"), now)).toEqual([]);
    expect(engine.days(OPTION.id, now)[0]?.slots[0]?.label).toBe("09:45");
    // The same option confirming at once offers 09:00 already; a longer notice of its own still wins.
    expect(
      slotEngine(rows({ slotStepMinutes: 5 }), { fromDay: day, toDay: day }).days(OPTION.id, now)[0]?.slots[0]
        ?.label,
    ).toBe("09:00");
    const longer = slotEngine(rows({ slotStepMinutes: 5, options: [{ ...manual, minNoticeMinutes: 120 }] }), {
      fromDay: day,
      toDay: day,
    });
    expect(longer.problems(OPTION.id, berlin("2027-03-02 10:55"), now)).toEqual(["notice"]);
    expect(longer.days(OPTION.id, now)[0]?.slots[0]?.label).toBe("11:00");
  });

  it("window: nothing later than the option's days ahead", () => {
    const engine = slotEngine(rows({ options: [{ ...OPTION, maxDaysAhead: 1 }] }), {
      fromDay: day,
      toDay: addDays(day, 1),
    });
    const now = berlin("2027-03-02 10:00");
    expect(engine.problems(OPTION.id, berlin("2027-03-03 10:00"), now)).toEqual([]);
    expect(engine.problems(OPTION.id, berlin("2027-03-03 11:00"), now)).toEqual(["window"]);
    expect(engine.days(OPTION.id, now)[1]?.slots.map((slot) => slot.label)).toEqual(["09:00", "10:00"]);
  });

  it("the daily cap counts the local day's live bookings", () => {
    const engine = slotEngine(rows({ dailyCap: 2, counts: [{ day, count: 2 }] }), {
      fromDay: day,
      toDay: addDays(day, 1),
    });
    const [capped, next] = engine.days(OPTION.id, LONG_AGO);
    expect(capped).toMatchObject({ day, state: "full", slots: [] });
    expect(next?.state).toBe("open");
    expect(engine.problems(OPTION.id, berlin("2027-03-02 10:00"), LONG_AGO)).toEqual(["cap"]);
  });

  it("A and B fit only when B starts after A ends plus the larger of A's after and B's before", () => {
    const availability = rows({
      slotStepMinutes: 30,
      bookings: [
        {
          start: berlin("2027-03-02 10:00").toISOString(),
          end: berlin("2027-03-02 11:00").toISOString(),
          before: 0,
          after: 15,
        },
      ],
      options: [{ ...OPTION, before: 30, after: 0 }],
    });
    const engine = slotEngine(availability, { fromDay: day, toDay: day });
    expect(engine.problems(OPTION.id, berlin("2027-03-02 09:00"), LONG_AGO)).toEqual([]);
    expect(engine.problems(OPTION.id, berlin("2027-03-02 09:30"), LONG_AGO)).toEqual(["taken"]);
    expect(engine.problems(OPTION.id, berlin("2027-03-02 11:00"), LONG_AGO)).toEqual(["taken"]);
    expect(engine.problems(OPTION.id, berlin("2027-03-02 11:30"), LONG_AGO)).toEqual([]);
  });

  it("travel after a home visit keeps the next start away (the booking's own before and after)", () => {
    const availability = rows({
      bookings: [
        {
          start: berlin("2027-03-02 12:00").toISOString(),
          end: berlin("2027-03-02 13:00").toISOString(),
          before: 45,
          after: 45,
        },
      ],
    });
    const engine = slotEngine(availability, { fromDay: day, toDay: day });
    expect(engine.problems(OPTION.id, berlin("2027-03-02 11:00"), LONG_AGO)).toEqual(["taken"]);
    expect(engine.problems(OPTION.id, berlin("2027-03-02 10:15"), LONG_AGO)).toEqual([]);
    expect(engine.problems(OPTION.id, berlin("2027-03-02 13:45"), LONG_AGO)).toEqual([]);
    expect(engine.problems(OPTION.id, berlin("2027-03-02 13:30"), LONG_AGO)).toEqual(["taken"]);
  });

  it("except_booking: SQL leaves the moved booking out, so a 15-minute move onto its own time is allowed", () => {
    const own = {
      start: berlin("2027-03-02 10:00").toISOString(),
      end: berlin("2027-03-02 11:00").toISOString(),
      before: 0,
      after: 0,
    };
    const at = berlin("2027-03-02 10:15");
    expect(
      slotEngine(rows({ bookings: [own] }), { fromDay: day, toDay: day }).problems(OPTION.id, at, LONG_AGO),
    ).toEqual(["taken"]);
    expect(
      slotEngine(rows({ bookings: [] }), { fromDay: day, toDay: day }).problems(OPTION.id, at, LONG_AGO),
    ).toEqual([]);
  });

  it("problems come in SQL's order: notice, the calendar's, window, cap, taken", () => {
    const availability = rows({
      dailyCap: 1,
      counts: [{ day, count: 1 }],
      timeOff: [{ fromDay: day, toDay: day }],
      bookings: [
        {
          start: berlin("2027-03-02 20:00").toISOString(),
          end: berlin("2027-03-02 21:00").toISOString(),
          before: 0,
          after: 0,
        },
      ],
      options: [{ ...OPTION, minNoticeMinutes: 600, maxDaysAhead: 1 }],
    });
    const engine = slotEngine(availability, { fromDay: day, toDay: day });
    expect(engine.problems(OPTION.id, berlin("2027-03-02 20:00"), berlin("2027-03-01 08:00"))).toEqual([
      "hours",
      "time_off",
      "window",
      "cap",
      "taken",
    ]);
    expect(engine.problems(OPTION.id, berlin("2027-03-02 20:00"), berlin("2027-03-02 19:00"))).toEqual([
      "notice",
      "hours",
      "time_off",
      "cap",
      "taken",
    ]);
  });

  it("an option the account does not have", () => {
    expect(
      slotEngine(rows(), { fromDay: day, toDay: day }).problems("nope", berlin("2027-03-02 10:00"), LONG_AGO),
    ).toEqual(["option"]);
    expect(
      availableSlots({ availability: rows(), optionId: "nope", now: LONG_AGO, fromDay: day, toDay: day }),
    ).toEqual([{ day, state: "closed", slots: [] }]);
  });
});

describe("busy times of connected calendars (ADR 0110 §5 step 7, EG16e; bookings_calendars.test.sql has the same grid)", () => {
  const day = "2027-03-02";
  const span = (from: string, to: string) => ({
    start: berlin(`${day} ${from}`).toISOString(),
    end: berlin(`${day} ${to}`).toISOString(),
  });
  /** 60 minutes, 15 after, 30 of travel before, a start every 15 minutes, 08:00 to 20:00. */
  const travels = { ...OPTION, before: 30, after: 15 };
  const with15 = (over: Partial<AvailabilityRows>) =>
    rows({ hours: everyDay(480, 1200), slotStepMinutes: 15, options: [travels], ...over });
  const problemsAt = (over: Partial<AvailabilityRows>, local: string) =>
    slotEngine(with15(over), { fromDay: day, toDay: day }).problems(
      OPTION.id,
      berlin(`${day} ${local}`),
      LONG_AGO,
    );

  it("a busy 10:00–11:00 keeps the option's buffers and travel: 09:00, 09:45 and 11:00 are busy, 08:45 and 11:30 free", () => {
    const busy = [span("10:00", "11:00")];
    for (const local of ["09:00", "09:45", "10:15", "11:00", "11:15"])
      expect(problemsAt({ busy }, local), local).toEqual(["busy"]);
    for (const local of ["08:45", "11:30"]) expect(problemsAt({ busy }, local), local).toEqual([]);
    const [today] = slotEngine(with15({ busy }), { fromDay: day, toDay: day }).days(OPTION.id, LONG_AGO);
    expect(times(today)?.slice(0, 5)).toEqual(["08:00", "08:15", "08:30", "08:45", "11:30"]);
  });

  it("touching edges are free, a minute further in is not", () => {
    const busy = [span("10:00", "11:00")];
    expect(problemsAt({ busy }, "08:46")).toEqual(["busy"]);
    expect(problemsAt({ busy }, "11:29")).toEqual(["busy"]);
    // Without buffers and travel the edges are the event's own: 09:00–10:00 and 11:00–12:00 fit around it.
    const plain = { busy, options: [OPTION] };
    for (const local of ["09:00", "11:00"]) expect(problemsAt(plain, local), local).toEqual([]);
    for (const local of ["09:01", "10:59"]) expect(problemsAt(plain, local), local).toEqual(["busy"]);
  });

  it("a busy time has no buffers of its own: a booking at the same time keeps more away", () => {
    const booked = { ...span("10:00", "11:00"), before: 60, after: 60 };
    expect(problemsAt({ bookings: [booked] }, "11:45")).toEqual(["taken"]);
    expect(problemsAt({ busy: [span("10:00", "11:00")] }, "11:45")).toEqual([]);
  });

  it("comes last, after taken", () => {
    const both = {
      bookings: [{ ...span("10:00", "11:00"), before: 0, after: 0 }],
      busy: [span("10:30", "11:00")],
    };
    expect(problemsAt(both, "10:00")).toEqual(["taken", "busy"]);
    expect(problemsAt({ ...both, dailyCap: 1, counts: [{ day, count: 1 }] }, "10:00")).toEqual([
      "cap",
      "taken",
      "busy",
    ]);
  });

  it("a day whose times are only busy, taken or capped is full; one without hours stays closed", () => {
    const allDay = {
      start: berlin(`${day} 00:00`).toISOString(),
      end: berlin("2027-03-03 00:00").toISOString(),
    };
    expect(
      slotEngine(with15({ busy: [allDay] }), { fromDay: day, toDay: day }).days(OPTION.id, LONG_AGO),
    ).toEqual([{ day, state: "full", slots: [] }]);
    const mixed = with15({
      hours: everyDay(600, 780),
      bookings: [{ ...span("10:00", "11:30"), before: 0, after: 0 }],
      busy: [span("11:00", "13:00")],
    });
    expect(slotEngine(mixed, { fromDay: day, toDay: day }).days(OPTION.id, LONG_AGO)).toEqual([
      { day, state: "full", slots: [] },
    ]);
    expect(
      slotEngine(with15({ hours: [], busy: [allDay] }), { fromDay: day, toDay: day }).days(
        OPTION.id,
        LONG_AGO,
      ),
    ).toEqual([{ day, state: "closed", slots: [] }]);
  });

  it("busyClosed: a calendar that could not be read closes every time while the owner wants it so", () => {
    for (const local of ["08:00", "12:00", "19:00"])
      expect(problemsAt({ busy: [], busyClosed: true }, local), local).toEqual(["busy"]);
    expect(
      slotEngine(with15({ busyClosed: true }), { fromDay: day, toDay: addDays(day, 1) })
        .days(OPTION.id, LONG_AGO)
        .map((entry) => entry.state),
    ).toEqual(["full", "full"]);
    expect(problemsAt({ busy: [], busyClosed: false }, "12:00")).toEqual([]);
  });

  it("rows without the calendars' fields offer what they did, and calendarsDue changes no answer", () => {
    expect(problemsAt({}, "10:00")).toEqual([]);
    expect(problemsAt({ busy: [], calendarsDue: true }, "10:00")).toEqual([]);
  });
});

describe("time off and holidays", () => {
  const day = "2027-03-02";

  it("time off by dates closes whole local days; a span closes what it touches", () => {
    const availability = rows({
      timeOff: [
        { fromDay: day, toDay: day },
        { from: berlin("2027-03-03 10:30").toISOString(), to: berlin("2027-03-03 12:00").toISOString() },
      ],
    });
    const days = availableSlots({
      availability,
      optionId: OPTION.id,
      now: LONG_AGO,
      fromDay: day,
      toDay: "2027-03-03",
    });
    expect(days[0]).toMatchObject({ state: "closed", slots: [] });
    expect(times(days[1])).toEqual(["09:00", "12:00", "13:00", "14:00", "15:00", "16:00"]);
  });

  it("a closed holiday closes the day; an open one does not", () => {
    const availability = rows({
      holidays: [
        { day: "2027-03-26", name: "karfreitag", partial: false, closed: true },
        { day: "2027-03-29", name: "ostermontag", partial: false, closed: false },
      ],
    });
    const engine = slotEngine(availability, { fromDay: "2027-03-26", toDay: "2027-03-29" });
    expect(engine.problems(OPTION.id, berlin("2027-03-26 10:00"), LONG_AGO)).toEqual(["holiday"]);
    expect(engine.problems(OPTION.id, berlin("2027-03-29 10:00"), LONG_AGO)).toEqual([]);
    expect(engine.days(OPTION.id, LONG_AGO).map((entry) => entry.state)).toEqual([
      "closed",
      "open",
      "open",
      "open",
    ]);
  });

  it("a day without hours is closed", () => {
    const [today] = availableSlots({
      availability: rows({ hours: [] }),
      optionId: OPTION.id,
      now: LONG_AGO,
      fromDay: day,
      toDay: day,
    });
    expect(today).toEqual({ day, state: "closed", slots: [] });
  });

  it("an instant outside the days the rows were read for is refused, not guessed", () => {
    const engine = slotEngine(rows(), { fromDay: day, toDay: day });
    expect(() => engine.problems(OPTION.id, berlin("2027-03-03 10:00"), LONG_AGO)).toThrow(RangeError);
  });
});
