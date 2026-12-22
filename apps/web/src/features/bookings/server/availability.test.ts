import { describe, expect, it, vi } from "vitest";

import type { AvailabilityRows, EngineOption } from "@/features/bookings/slots";
import type { Db } from "@/lib/supabase/server";

import {
  daysOf,
  nearestFree,
  nearRange,
  offersOption,
  readAvailability,
  readDay,
  withNearest,
} from "./availability";
import { refusal } from "./respond";

const OPTION: EngineOption = {
  id: "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11",
  serviceId: "s-1",
  minutes: 60,
  before: 0,
  after: 0,
  minNoticeMinutes: 0,
  maxDaysAhead: 365,
  approval: "auto",
};
const everyDay = (start: number, end: number) =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start, end }));
const rows = (over: Partial<AvailabilityRows> = {}): AvailabilityRows => ({
  timeZone: "Europe/Berlin",
  holidayRegion: null,
  slotStepMinutes: null,
  dailyCap: null,
  hours: everyDay(540, 720),
  overrides: [],
  timeOff: [],
  holidays: [],
  bookings: [],
  counts: [],
  options: [OPTION],
  ...over,
});
const NOW = new Date("2027-02-26T07:00:00Z");

describe("dates in the slots address", () => {
  it("reads YYYY-MM-DD calendar dates only", () => {
    expect(readDay("2027-03-02")).toBe("2027-03-02");
    for (const value of ["2027-02-31", "2027-3-2", "02.03.2027", "", undefined, 20270302, "2027-03-02T00:00"])
      expect(readDay(value), String(value)).toBeNull();
  });
});

describe("the three nearest free times (ADR 0110 §5)", () => {
  // Berlin, 9:00–12:00 every day, hour slots: 09, 10, 11 local (08, 09, 10 UTC in winter).
  it("are the three starts nearest the refused one, either side, in time order", () => {
    const taken = { start: "2027-03-02T09:00:00Z", end: "2027-03-02T10:00:00Z", before: 0, after: 0 };
    const nearest = nearestFree(rows({ bookings: [taken] }), OPTION.id, new Date(taken.start), NOW);
    expect(nearest.map((slot) => slot.start)).toEqual([
      "2027-03-01T10:00:00.000Z",
      "2027-03-02T08:00:00.000Z",
      "2027-03-02T10:00:00.000Z",
    ]);
  });

  it("are later times when the refused one is too soon, and none for an option that is gone", () => {
    const soon = nearestFree(
      rows({ options: [{ ...OPTION, minNoticeMinutes: 24 * 60 }] }),
      OPTION.id,
      new Date("2027-02-26T08:00:00Z"),
      NOW,
    );
    expect(soon.map((slot) => slot.start)).toEqual([
      "2027-02-27T08:00:00.000Z",
      "2027-02-27T09:00:00.000Z",
      "2027-02-27T10:00:00.000Z",
    ]);
    expect(
      nearestFree(rows(), "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77", new Date("2027-03-02T09:00:00Z"), NOW),
    ).toEqual([]);
  });

  it("follow the request margin of an option that asks for approval: none sooner than 45 minutes (review 8)", () => {
    // Berlin 09:00–12:00, hour slots; at 08:20 local (07:20 UTC) a request for 09:00 would lapse under 15 minutes.
    const at = new Date("2027-02-26T07:20:00Z");
    const manual = nearestFree(
      rows({ options: [{ ...OPTION, approval: "manual" }] }),
      OPTION.id,
      new Date("2027-02-26T08:00:00Z"),
      at,
    );
    expect(manual.map((slot) => slot.start)).toEqual([
      "2027-02-26T09:00:00.000Z",
      "2027-02-26T10:00:00.000Z",
      "2027-02-27T08:00:00.000Z",
    ]);
    // Confirming at once, the same time is free.
    const auto = nearestFree(rows(), OPTION.id, new Date("2027-02-26T08:00:00Z"), at);
    expect(auto.map((slot) => slot.start)).toEqual([
      "2027-02-26T08:00:00.000Z",
      "2027-02-26T09:00:00.000Z",
      "2027-02-26T10:00:00.000Z",
    ]);
  });

  it("skip the busy times of a connected calendar, and are none while busyClosed closes everything", () => {
    const start = new Date("2027-03-02T09:00:00Z");
    // Busy from 9:30 to 11:15 local: 09, 10 and 11 of that day are gone.
    const busy = [{ start: "2027-03-02T08:30:00+00:00", end: "2027-03-02T10:15:00+00:00" }];
    expect(nearestFree(rows({ busy }), OPTION.id, start, NOW).map((slot) => slot.start)).toEqual([
      "2027-03-01T09:00:00.000Z",
      "2027-03-01T10:00:00.000Z",
      "2027-03-03T08:00:00.000Z",
    ]);
    expect(nearestFree(rows({ busy: [], busyClosed: true }), OPTION.id, start, NOW)).toEqual([]);
  });

  it("are read over four UTC dates either side, inside one availability read", () => {
    expect(nearRange(new Date("2027-03-02T23:30:00Z"))).toEqual({
      fromDay: "2027-02-26",
      toDay: "2027-03-06",
    });
  });

  it("are added to a refusal from a fresh read, and an empty list when that read fails", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: rows(), error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "XX000" } });
    const client = { rpc } as unknown as Db;
    const lookup = {
      client,
      username: "mila",
      optionId: OPTION.id,
      start: new Date("2027-03-02T09:00:00Z"),
      now: NOW,
    };
    const first = await withNearest(refusal(409, "taken"), {
      ...lookup,
      exceptBooking: "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77",
    });
    expect(first).toMatchObject({ status: 409, error: "taken" });
    expect((first.extra?.nearest as unknown[]).length).toBe(3);
    expect(rpc).toHaveBeenCalledWith("booking_availability", {
      handle: "mila",
      from_day: "2027-02-26",
      to_day: "2027-03-06",
      except_booking: "0b1e7a52-63d4-4f0e-8e0b-4d9f1d3c8a77",
    });
    expect((await withNearest(refusal(409, "notice"), lookup)).extra).toEqual({ nearest: [] });
  });
});

describe("one availability read", () => {
  it("answers the rows, none (no offer or no public page) or the database error", async () => {
    const client = (answer: unknown) => ({ rpc: vi.fn().mockResolvedValue(answer) }) as unknown as Db;
    expect(
      await readAvailability(client({ data: rows(), error: null }), "mila", "2027-03-01", "2027-03-07"),
    ).toEqual({ kind: "rows", rows: rows() });
    expect(
      await readAvailability(client({ data: null, error: null }), "mila", "2027-03-01", "2027-03-07"),
    ).toEqual({ kind: "none" });
    expect(
      await readAvailability(
        client({ data: null, error: { code: "55P03" } }),
        "mila",
        "2027-03-01",
        "2027-03-07",
      ),
    ).toEqual({ kind: "error", error: { code: "55P03" } });
  });

  it("gives a day per date of the week asked for, and knows the options it lists", () => {
    const week = daysOf(rows(), OPTION.id, "2027-03-01", 7, NOW);
    expect(week.map((day) => day.day)).toEqual([
      "2027-03-01",
      "2027-03-02",
      "2027-03-03",
      "2027-03-04",
      "2027-03-05",
      "2027-03-06",
      "2027-03-07",
    ]);
    expect(week.every((day) => day.state === "open" && day.slots.length === 3)).toBe(true);
    expect(offersOption(rows(), OPTION.id)).toBe(true);
    expect(offersOption(rows(), "other")).toBe(false);
  });
});
