import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AvailabilityRows } from "@/features/bookings/slots";

/**
 * Step 2's own read (without JavaScript, or the first week the page brings along) and connected calendars (ADR 0110
 * §13): the page is drawn from the last copy, and an old one is read again after it has gone. An example's rows are
 * fictional and never lead to a read.
 */

const queue = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
const db = vi.hoisted((): { rows: unknown; calls: [string, Record<string, unknown>][] } => ({
  rows: null,
  calls: [],
}));

vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => queue.tasks.push(task) }));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      db.calls.push([name, args]);
      return Promise.resolve({ data: name === "booking_availability" ? db.rows : [], error: null });
    },
  }),
}));

const { liveReads, rowReads } = await import("./read");
const { resetCalendarRefreshes } = await import("@/features/bookings/server/calendars");

const OPTION = "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11";
const NOW = new Date("2027-02-26T07:00:00Z");
const rows = (over: Partial<AvailabilityRows> = {}): AvailabilityRows => ({
  timeZone: "Europe/Berlin",
  holidayRegion: null,
  slotStepMinutes: null,
  dailyCap: null,
  hours: [],
  overrides: [],
  timeOff: [],
  holidays: [],
  bookings: [],
  counts: [],
  options: [
    {
      id: OPTION,
      serviceId: "s",
      minutes: 60,
      before: 0,
      after: 0,
      minNoticeMinutes: 0,
      maxDaysAhead: 60,
      approval: "auto",
    },
  ],
  ...over,
});

beforeEach(() => {
  queue.tasks = [];
  db.calls = [];
  resetCalendarRefreshes();
});

describe("the flow's reads and connected calendars", () => {
  it("draws the days from the last copy and has an old one read afterwards", async () => {
    db.rows = rows({ calendarsDue: true });
    const read = await liveReads("mila").days(OPTION, "2027-03-01", "2027-03-07", NOW);
    expect(read.kind).toBe("days");
    expect(db.calls.map(([name]) => name)).toEqual(["booking_availability"]);
    expect(queue.tasks).toHaveLength(1);
    await queue.tasks[0]?.();
    expect(db.calls[1]).toMatchObject(["booking_calendars_claim", { handle: "mila" }]);
  });

  it("asks once for one page, however many reads it takes to find the first free day", async () => {
    db.rows = rows({ calendarsDue: true });
    const found = await liveReads("mila").firstFree(OPTION, "2027-02-26", "2027-04-27", NOW);
    expect(found).toEqual({ kind: "empty" });
    expect(db.calls.length).toBeGreaterThan(1);
    expect(queue.tasks).toHaveLength(1);
  });

  it("schedules nothing for a fresh copy, an account without an offer or an example's rows", async () => {
    db.rows = rows({ calendarsDue: false });
    await liveReads("mila").days(OPTION, "2027-03-01", "2027-03-07", NOW);
    db.rows = null;
    await liveReads("mila").days(OPTION, "2027-03-01", "2027-03-07", NOW);
    await rowReads(() => rows({ calendarsDue: true })).days(OPTION, "2027-03-01", "2027-03-07", NOW);
    expect(queue.tasks).toHaveLength(0);
  });
});
