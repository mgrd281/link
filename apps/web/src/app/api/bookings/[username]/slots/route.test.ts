import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as CalendarFetch from "@/features/bookings/server/calendar-fetch";
import type { AvailabilityRows } from "@/features/bookings/slots";
import type * as Flags from "@/lib/flags";

/**
 * The slots route and connected calendars (ADR 0110 §13, EG16c): a slot request never fetches a calendar. An old copy is
 * served as it is, and one read is scheduled for after the answer, at most once a minute per account. The route's other
 * answers are in app/api/bookings/routes.test.ts.
 */

const queue = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
const db = vi.hoisted((): { rows: unknown; calls: string[] } => ({ rows: null, calls: [] }));
const fetcher = vi.hoisted(() => vi.fn(() => Promise.resolve({ ok: false, reason: "timeout" })));

vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => queue.tasks.push(task) }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/flags", async (original) => ({ ...(await original<typeof Flags>()), bookingsEnabled: true }));
vi.mock("@/features/bookings/server/calendar-fetch", async (original) => ({
  ...(await original<typeof CalendarFetch>()),
  calendarFetcher: () => fetcher,
}));
vi.mock("@/lib/supabase/server", () => ({
  serviceSupabase: () => ({
    rpc: (name: string) => {
      db.calls.push(name);
      const claimed = {
        id: "1c7f0b52-0000-4000-8000-000000000001",
        claim: "1c7f0b52-0000-4000-8000-000000000002",
        url: "https://calendar.example.org/geheim.ics",
        etag: null,
        last_modified: null,
        time_zone: "Europe/Berlin",
        window_from: "2027-02-25T07:00:00Z",
        window_to: "2027-05-09T07:00:00Z",
        own_ids: [],
      };
      const data = { booking_availability: db.rows, booking_calendars_claim: [claimed] }[name] ?? null;
      return Promise.resolve({ data, error: null });
    },
  }),
}));

const route = await import("./route");
const { resetBrakes } = await import("@/features/bookings/server/guard");
const { resetCalendarRefreshes } = await import("@/features/bookings/server/calendars");

const OPTION = "5f0c2f39-8f5e-4d38-9a43-0e7d5b1d2c11";
const rows = (over: Partial<AvailabilityRows> = {}): AvailabilityRows => ({
  timeZone: "Europe/Berlin",
  holidayRegion: null,
  slotStepMinutes: null,
  dailyCap: null,
  hours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: 540, end: 720 })),
  overrides: [],
  timeOff: [],
  holidays: [],
  bookings: [],
  busy: [{ start: "2027-03-02T08:00:00Z", end: "2027-03-02T09:00:00Z" }],
  busyClosed: false,
  calendarsDue: false,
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
const ask = (username = "mila", option = OPTION) =>
  route.GET(
    new Request(`http://localhost/api/bookings/${username}/slots?option=${option}&from=2027-03-02&days=1`),
    {
      params: Promise.resolve({ username }),
    },
  );

beforeEach(() => {
  resetBrakes();
  resetCalendarRefreshes();
  queue.tasks = [];
  db.rows = rows();
  db.calls = [];
  fetcher.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-26T07:00:00Z") });
  vi.stubEnv("BOOKING_TOKEN_SECRET", "a-booking-secret-for-the-route-tests-000001");
  return () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  };
});

describe("GET /api/bookings/<username>/slots with connected calendars", () => {
  it("leaves busy times out and schedules nothing while the copy is fresh", async () => {
    const response = await ask();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { days: { slots: { label: string }[] }[] };
    // Busy from 09:00 to 10:00 in Berlin.
    expect(body.days[0]?.slots.map((slot) => slot.label)).not.toContain("09:00");
    expect(body.days[0]?.slots.map((slot) => slot.label)).toContain("10:00");
    // The visitor sees free times only: nothing of the calendar, not even that there is one.
    expect(JSON.stringify(body)).not.toMatch(/busy|calendar/i);
    expect(queue.tasks).toHaveLength(0);
  });

  it("answers an old copy as it is and reads the calendar once, after the answer", async () => {
    db.rows = rows({ calendarsDue: true });
    const response = await ask();
    expect(response.status).toBe(200);
    expect(((await response.json()) as { ok: boolean }).ok).toBe(true);
    expect(queue.tasks).toHaveLength(1);
    expect(fetcher).not.toHaveBeenCalled();
    expect(db.calls).toEqual(["booking_availability"]);
    await queue.tasks[0]?.();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(db.calls).toEqual(["booking_availability", "booking_calendars_claim", "booking_calendar_failed"]);
  });

  it("asks again only a minute later for the same account", async () => {
    db.rows = rows({ calendarsDue: true });
    await ask();
    await ask();
    expect(queue.tasks).toHaveLength(1);
    await ask("noah");
    expect(queue.tasks).toHaveLength(2);
    vi.setSystemTime(new Date("2027-02-26T07:01:00Z"));
    await ask();
    expect(queue.tasks).toHaveLength(3);
  });

  it("schedules nothing for an option that is gone or an account without an offer", async () => {
    db.rows = rows({ calendarsDue: true });
    expect((await ask("mila", "00000000-0000-4000-8000-000000000000")).status).toBe(410);
    db.rows = null;
    expect((await ask()).status).toBe(404);
    expect(queue.tasks).toHaveLength(0);
  });
});
