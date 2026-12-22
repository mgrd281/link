import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SafeFetch, SafeFetchResult } from "@/features/ai/server/safe-fetch";
import type { AvailabilityRows } from "@/features/bookings/slots";
import type { Db } from "@/lib/supabase/server";

import { CALENDAR_FETCH_MS } from "./calendar-fetch";
import { CALENDAR_PARSE_MS } from "./ical-import";

/**
 * Who reads the creators' calendars and when (ADR 0110 §13; plan B7 item 2), over a database that is a list here: what
 * is claimed, what is written for each kind of answer, how many are read at once, when a run stops, and what a log
 * line holds. The parser and the answers' meaning have their own tests (ical-import, calendar-fetch).
 */

const scheduled = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[], outside: false }));
vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => {
    if (scheduled.outside) throw new Error("`after` was called outside a request scope");
    scheduled.tasks.push(task);
  },
}));
const seams = vi.hoisted((): { db: unknown; fetcher: unknown } => ({ db: null, fetcher: null }));
vi.mock("@/lib/supabase/server", () => ({ serviceSupabase: () => seams.db }));
vi.mock("./calendar-fetch", async (original) => ({
  ...(await original<object>()),
  calendarFetcher: () => seams.fetcher,
}));

const {
  CALENDAR_CLAIM_BUDGET_MS,
  CALENDAR_JOB_MIN_AGE_SECONDS,
  CALENDAR_LEASE_SECONDS,
  CALENDAR_PARALLEL,
  CALENDAR_VISITOR_MAX,
  CalendarDatabaseError,
  readOneForOwner,
  refreshForVisitor,
  resetCalendarRefreshes,
  runCalendarJob,
  scheduleCalendarRefresh,
} = await import("./calendars");
const slotsRoute = await import("@/app/api/bookings/[username]/slots/route");
const jobRoute = await import("@/app/api/maintenance/booking-calendars/route");

const ACCOUNT = "6a1f3c7e-2b4d-4e8f-9a0b-1c2d3e4f5a6b";
const OWN = "7b2e4d8f-3c5e-4f90-8b1c-2d3e4f5a6b7c";
const SECRET = "https://p42-caldav.secret-host.example.org/private-7f3a9c";
const LEAKS = ["secret-host", "private-7f3a9c", "Zahnarzt", ACCOUNT, OWN, "calendar-", "claim-"];

const event = (lines: string[]) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");
const DENTIST = event([
  "UID:zahnarzt@example.org",
  "DTSTART:20270301T090000Z",
  "DTEND:20270301T100000Z",
  "SUMMARY:Zahnarzt",
]);
const calendar = (...events: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR", ""].join("\r\n");
const body = (text: string, extra: { etag?: string; lastModified?: string } = {}): SafeFetchResult => ({
  ok: true,
  url: SECRET,
  status: 200,
  contentType: "text/calendar",
  body: text,
  ...extra,
});
const NOT_MODIFIED: SafeFetchResult = {
  ok: true,
  notModified: true,
  url: SECRET,
  status: 304,
  contentType: "",
  body: "",
};

/** A connected calendar as the claim hands it over. */
const row = (name: string, over: Record<string, unknown> = {}) => ({
  id: `calendar-${name}`,
  profile_id: ACCOUNT,
  claim: `claim-${name}`,
  url: `${SECRET}/${name}.ics`,
  etag: null as string | null,
  last_modified: null as string | null,
  time_zone: "Europe/Berlin",
  window_from: "2027-02-28T08:00:00+00:00",
  window_to: "2027-05-09T08:00:00+00:00",
  own_ids: [OWN],
  ...over,
});
type Row = ReturnType<typeof row>;
interface Answer {
  data: unknown;
  error: { code: string; message: string; details?: string } | null;
}
const answerOf = (data: unknown): Answer => ({ data, error: null });
const DOWN: Answer = { data: null, error: { code: "57014", message: `canceling statement of ${SECRET}` } };

/** The database: the calendars that are due, handed out once each, and what was called. */
function database(due: Row[], answers: Record<string, (args: Record<string, unknown>) => Answer> = {}) {
  const calls: [string, Record<string, unknown>][] = [];
  const left = [...due];
  const standard: Record<string, (args: Record<string, unknown>) => Answer> = {
    booking_calendars_claim: (args) => answerOf(left.splice(0, args.max_rows as number)),
    booking_calendar_store: () => answerOf(true),
    booking_calendar_not_modified: () => answerOf(true),
    booking_calendar_failed: (args) => answerOf(args.permanent === true ? "broken" : "stale"),
    booking_heartbeat_beat: () => answerOf(null),
    is_active: () => answerOf(true),
  };
  const rows = { connections: null as { id: string } | null, asked: [] as [string, unknown][] };
  const db = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push([name, args]);
      return Promise.resolve((answers[name] ?? standard[name] ?? (() => answerOf(null)))(args));
    },
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          rows.asked.push([column, value]);
          return query;
        },
        maybeSingle: () =>
          Promise.resolve(
            answers[table]?.({}) ?? answerOf(table === "connections" ? rows.connections : null),
          ),
      };
      return query;
    },
  };
  const of = (name: string) => calls.filter(([called]) => called === name).map(([, args]) => args);
  return { db: db as unknown as Db, calls, of, rows };
}

const answers = (result: SafeFetchResult | ((url: string) => SafeFetchResult)) =>
  vi.fn<SafeFetch>((url) => Promise.resolve(typeof result === "function" ? result(url) : result));

/** A fetcher whose answers wait until the test lets them go. */
function held() {
  const waiting: ((result: SafeFetchResult) => void)[] = [];
  const fetcher = vi.fn<SafeFetch>(() => new Promise((resolve) => waiting.push(resolve)));
  return { fetcher, waiting };
}
const settle = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

const lines: string[] = [];
beforeEach(() => {
  lines.length = 0;
  scheduled.tasks = [];
  scheduled.outside = false;
  resetCalendarRefreshes();
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
      lines.push(parts.map(String).join(" "));
    });
  }
});
afterEach(() => {
  for (const leak of LEAKS) expect(lines.join("\n")).not.toContain(leak);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("runCalendarJob", () => {
  it("stores a calendar's busy times under its claim, for the window and the zone it was read in", async () => {
    const base = database([row("a", { etag: '"v1"', last_modified: "Mon, 01 Mar 2027 08:00:00 GMT" })]);
    const own = event([`UID:${OWN}`, "DTSTART:20270302T090000Z", "DTEND:20270302T100000Z"]);
    const fetcher = answers(body(calendar(DENTIST, own), { etag: '"v2"' }));
    const run = await runCalendarJob({ db: base.db, fetcher, now: Date.now });
    expect(fetcher).toHaveBeenCalledWith(`${SECRET}/a.ics`, {
      accept: "text/calendar",
      maxBytes: 8 * 1024 * 1024,
      conditional: { etag: '"v1"', lastModified: "Mon, 01 Mar 2027 08:00:00 GMT" },
    });
    expect(base.of("booking_calendar_store")).toEqual([
      {
        connection: "calendar-a",
        claim: "claim-a",
        spans: [{ start: "2027-03-01T09:00:00.000Z", end: "2027-03-01T10:00:00.000Z", allDay: false }],
        etag: '"v2"',
        last_modified: "",
        window_end: "2027-05-09T08:00:00+00:00",
        read_zone: "Europe/Berlin",
      },
    ]);
    expect(run).toMatchObject({
      ok: true,
      read: 1,
      spans: 1,
      notModified: 0,
      failed: {},
      lost: 0,
      errors: {},
    });
    expect(base.of("booking_heartbeat_beat")).toEqual([{ job: "booking-calendars", ok: true }]);
  });

  it("confirms an unchanged calendar and names why another could not be read; a broken one is no failure of the job", async () => {
    const base = database([row("same", { etag: '"v1"' }), row("gone"), row("slow"), row("page")]);
    const fetcher = answers((url) =>
      url.endsWith("same.ics")
        ? NOT_MODIFIED
        : url.endsWith("gone.ics")
          ? { ok: false, reason: "notFound", status: 404 }
          : url.endsWith("slow.ics")
            ? { ok: false, reason: "timeout" }
            : body("<html>Anmelden</html>"),
    );
    const run = await runCalendarJob({ db: base.db, fetcher, now: Date.now });
    expect(base.of("booking_calendar_not_modified")).toEqual([
      { connection: "calendar-same", claim: "claim-same" },
    ]);
    expect(base.of("booking_calendar_failed")).toEqual(
      expect.arrayContaining([
        { connection: "calendar-gone", claim: "claim-gone", code: "gone", permanent: true },
        { connection: "calendar-slow", claim: "claim-slow", code: "timeout", permanent: false },
        { connection: "calendar-page", claim: "claim-page", code: "not_calendar", permanent: true },
      ]),
    );
    expect(base.of("booking_calendar_store")).toEqual([]);
    expect(run).toMatchObject({
      ok: true,
      read: 0,
      notModified: 1,
      failed: { gone: 1, timeout: 1, not_calendar: 1 },
      errors: {},
    });
    expect(base.of("booking_heartbeat_beat")).toEqual([{ job: "booking-calendars", ok: true }]);
  });

  it("claims a calendar only when it is read at once: never more held than are being read", async () => {
    const base = database(Array.from({ length: 10 }, (_, index) => row(String(index))));
    const { fetcher, waiting } = held();
    const done = runCalendarJob({ db: base.db, fetcher, now: Date.now });
    await settle();
    expect(base.of("booking_calendars_claim")).toHaveLength(CALENDAR_PARALLEL);
    expect(fetcher).toHaveBeenCalledTimes(CALENDAR_PARALLEL);
    for (const args of base.of("booking_calendars_claim")) {
      expect(args).toEqual({
        max_rows: 1,
        lease_seconds: CALENDAR_LEASE_SECONDS,
        min_age_seconds: CALENDAR_JOB_MIN_AGE_SECONDS,
      });
    }
    // One read ends: its place takes the next calendar without waiting for the other three.
    waiting.shift()?.(NOT_MODIFIED);
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(CALENDAR_PARALLEL + 1);
    while (waiting.length > 0) {
      waiting.shift()?.(NOT_MODIFIED);
      await settle();
    }
    expect(await done).toMatchObject({ ok: true, notModified: 10 });
    expect(fetcher).toHaveBeenCalledTimes(10);
  });

  it("claims nothing more once its time for claims is over, and finishes what it holds", async () => {
    let time = 1_000;
    const base = database(Array.from({ length: 9 }, (_, index) => row(String(index))));
    const { fetcher, waiting } = held();
    const done = runCalendarJob({ db: base.db, fetcher, now: () => time });
    await settle();
    time += CALENDAR_CLAIM_BUDGET_MS - 1;
    waiting.shift()?.(NOT_MODIFIED);
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(CALENDAR_PARALLEL + 1);
    time += 1;
    while (waiting.length > 0) {
      waiting.shift()?.(NOT_MODIFIED);
      await settle();
    }
    expect(await done).toMatchObject({ ok: true, notModified: CALENDAR_PARALLEL + 1 });
    expect(base.of("booking_heartbeat_beat")).toHaveLength(1);
  });

  it("keeps inside its limits in the worst case: the parser blocks the thread, so its time counts for every read", () => {
    const longest = (reads: number) => CALENDAR_FETCH_MS + reads * CALENDAR_PARSE_MS;
    // A read ends, written, while its claim holds.
    expect(longest(CALENDAR_PARALLEL) + 5_000).toBeLessThan(CALENDAR_LEASE_SECONDS * 1_000);
    // The last claims of a run end in time for the heartbeat, and so does the refresh after a slot answer.
    expect(CALENDAR_CLAIM_BUDGET_MS + longest(CALENDAR_PARALLEL) + 5_000).toBeLessThan(
      jobRoute.maxDuration * 1_000,
    );
    expect(longest(CALENDAR_VISITOR_MAX) + 5_000).toBeLessThan(slotsRoute.maxDuration * 1_000);
    // A 15-minute job finds every calendar due again, however late in the run it was read.
    expect(CALENDAR_JOB_MIN_AGE_SECONDS * 1_000 + CALENDAR_CLAIM_BUDGET_MS).toBeLessThan(15 * 60_000);
  });

  it("goes on when the database refuses one calendar, and says so in the heartbeat", async () => {
    const base = database([row("a"), row("b"), row("c"), row("d"), row("e"), row("f")], {
      booking_calendar_store: (args) => (args.connection === "calendar-b" ? DOWN : answerOf(true)),
    });
    const run = await runCalendarJob({
      db: base.db,
      fetcher: answers(body(calendar(DENTIST))),
      now: Date.now,
    });
    expect(run).toMatchObject({ ok: false, read: 5, spans: 5, errors: { "57014": 1 } });
    expect(base.of("booking_calendar_failed")).toEqual([]);
    expect(base.of("booking_heartbeat_beat")).toEqual([{ job: "booking-calendars", ok: false }]);
  });

  it("counts a claim another reader took over as lost, not as an error", async () => {
    const base = database([row("a"), row("b", { etag: '"v1"' }), row("c")], {
      booking_calendar_store: () => answerOf(false),
      booking_calendar_not_modified: () => answerOf(false),
      booking_calendar_failed: () => answerOf(null),
    });
    const fetcher = answers((url) =>
      url.endsWith("a.ics")
        ? body(calendar(DENTIST))
        : url.endsWith("b.ics")
          ? NOT_MODIFIED
          : { ok: false, reason: "failed" },
    );
    const run = await runCalendarJob({ db: base.db, fetcher, now: Date.now });
    expect(run).toMatchObject({
      ok: true,
      read: 0,
      notModified: 0,
      failed: {},
      lost: 3,
      spans: 0,
      errors: {},
    });
  });

  it("settles a calendar our own code fails on as unreadable for now, and calls the run not ok", async () => {
    const base = database([row("odd", { time_zone: "Not/AZone" }), row("b")]);
    const run = await runCalendarJob({
      db: base.db,
      fetcher: answers(body(calendar(DENTIST))),
      now: Date.now,
    });
    expect(base.of("booking_calendar_failed")).toEqual([
      { connection: "calendar-odd", claim: "claim-odd", code: "parse_timeout", permanent: false },
    ]);
    expect(run).toMatchObject({
      ok: false,
      read: 1,
      failed: { parse_timeout: 1 },
      errors: { RangeError: 1 },
    });
  });

  it("records a list the database refuses as unreadable for now, under the same claim: its owner must hear of it", async () => {
    const refused: Answer = {
      data: null,
      error: { code: "P0001", message: "linkyo:invalid", details: "spans" },
    };
    const base = database([row("odd"), row("b")], {
      booking_calendar_store: (args) => (args.connection === "calendar-odd" ? refused : answerOf(true)),
    });
    const run = await runCalendarJob({
      db: base.db,
      fetcher: answers(body(calendar(DENTIST))),
      now: Date.now,
    });
    expect(base.of("booking_calendar_failed")).toEqual([
      { connection: "calendar-odd", claim: "claim-odd", code: "parse_timeout", permanent: false },
    ]);
    // Our reader wrote what the database cannot take: that is a fault of ours, so the run is not ok.
    expect(run).toMatchObject({
      ok: false,
      read: 1,
      spans: 1,
      failed: { parse_timeout: 1 },
      errors: { invalid: 1 },
    });
  });

  it("writes a failed heartbeat when nothing can be claimed", async () => {
    const base = database([], { booking_calendars_claim: () => DOWN });
    const run = await runCalendarJob({ db: base.db, fetcher: answers(NOT_MODIFIED), now: Date.now });
    expect(run).toMatchObject({ ok: false, errors: { "57014": CALENDAR_PARALLEL } });
    expect(base.of("booking_heartbeat_beat")).toEqual([{ job: "booking-calendars", ok: false }]);
  });

  it("logs one line of counts and codes", async () => {
    const odd = calendar(
      DENTIST,
      event(["UID:1", "DTSTART:20270305T090000Z", "DTEND:20270305T100000Z", "RRULE:FREQ=HOURLY"]),
      event(["UID:2", "DTSTART;TZID=Zuhause:20270306T090000", "DTEND;TZID=Zuhause:20270306T100000"]),
    );
    const base = database([row("a"), row("b"), row("c")]);
    const fetcher = answers((url) => (url.endsWith("c.ics") ? { ok: false, reason: "blocked" } : body(odd)));
    await runCalendarJob({ db: base.db, fetcher, now: Date.now });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      evt: "booking_calendars_job",
      ok: true,
      read: 2,
      notModified: 0,
      failed: { blocked: 1 },
      lost: 0,
      errors: {},
      spans: 6,
      unsupported: 2,
      zoneGuessed: 2,
      truncated: 0,
    });
  });
});

describe("refreshForVisitor", () => {
  it("reads the account's old calendars at once, all of them, and beats for no job", async () => {
    const base = database([row("a"), row("b"), row("c")]);
    const { fetcher, waiting } = held();
    const done = refreshForVisitor({ db: base.db, fetcher, now: Date.now }, "mila");
    await settle();
    expect(base.of("booking_calendars_claim")).toEqual([
      { max_rows: 3, lease_seconds: CALENDAR_LEASE_SECONDS, min_age_seconds: 900, handle: "mila" },
    ]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (const go of waiting) go(NOT_MODIFIED);
    await done;
    expect(base.of("booking_calendar_not_modified")).toHaveLength(3);
    expect(base.of("booking_heartbeat_beat")).toEqual([]);
    expect(lines).toEqual([]);
  });

  it("never throws after an answer has gone: a database failure is a line with its code", async () => {
    const down = database([], { booking_calendars_claim: () => DOWN });
    await refreshForVisitor({ db: down.db, fetcher: answers(NOT_MODIFIED), now: Date.now }, "mila");
    const one = database([row("a"), row("b")], {
      booking_calendar_not_modified: (args) => (args.connection === "calendar-a" ? DOWN : answerOf(true)),
    });
    await refreshForVisitor({ db: one.db, fetcher: answers(NOT_MODIFIED), now: Date.now }, "mila");
    expect(one.of("booking_calendar_not_modified")).toHaveLength(2);
    expect(lines).toEqual(["bookings: calendar read failed 57014", "bookings: calendar read failed 57014"]);
  });
});

describe("readOneForOwner", () => {
  const CONNECTION = "calendar-a";

  it("reads the calendar at once under the account's own claim, whatever comes of it", async () => {
    const good = database([row("a")]);
    const read = await readOneForOwner(
      { db: good.db, fetcher: answers(body(calendar(DENTIST))), now: Date.now },
      ACCOUNT,
      CONNECTION,
    );
    expect(read).toBe("read");
    expect(good.of("booking_calendars_claim")).toEqual([
      {
        max_rows: 1,
        lease_seconds: CALENDAR_LEASE_SECONDS,
        min_age_seconds: 60,
        connection: CONNECTION,
        account: ACCOUNT,
      },
    ]);
    expect(good.of("booking_calendar_store")).toHaveLength(1);
    const gone = database([row("a")]);
    const fetcher = answers({ ok: false, reason: "notFound", status: 404 });
    expect(await readOneForOwner({ db: gone.db, fetcher, now: Date.now }, ACCOUNT, CONNECTION)).toBe("read");
    expect(gone.of("booking_calendar_failed")).toMatchObject([{ code: "gone", permanent: true }]);
  });

  it("nothing to claim: too soon for a calendar of the account, not found for any other", async () => {
    const base = database([]);
    const fetcher = answers(NOT_MODIFIED);
    const env = { db: base.db, fetcher, now: Date.now };
    expect(await readOneForOwner(env, ACCOUNT, CONNECTION)).toBe("notFound");
    base.rows.connections = { id: CONNECTION };
    expect(await readOneForOwner(env, ACCOUNT, CONNECTION)).toBe("tooSoon");
    expect(base.rows.asked).toEqual([
      ["id", CONNECTION],
      ["profile_id", ACCOUNT],
      ["id", CONNECTION],
      ["profile_id", ACCOUNT],
    ]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("a suspended account's calendar is not read: forbidden, whether the calendar is there or not", async () => {
    const base = database([], { is_active: () => answerOf(false) });
    const env = { db: base.db, fetcher: answers(NOT_MODIFIED), now: Date.now };
    base.rows.connections = { id: CONNECTION };
    expect(await readOneForOwner(env, ACCOUNT, CONNECTION)).toBe("forbidden");
    base.rows.connections = null;
    expect(await readOneForOwner(env, ACCOUNT, CONNECTION)).toBe("forbidden");
    expect(base.of("is_active")).toEqual([{ account: ACCOUNT }, { account: ACCOUNT }]);
  });

  it("a calendar removed while it was read is not found", async () => {
    const base = database([row("a")], { booking_calendar_not_modified: () => answerOf(false) });
    const env = { db: base.db, fetcher: answers(NOT_MODIFIED), now: Date.now };
    expect(await readOneForOwner(env, ACCOUNT, CONNECTION)).toBe("notFound");
  });

  it("throws what the database answered, for the route's own map", async () => {
    for (const name of [
      "booking_calendars_claim",
      "booking_calendar_not_modified",
      "is_active",
      "connections",
    ]) {
      const claimable = name.startsWith("booking_");
      const base = database(claimable ? [row("a")] : [], { [name]: () => DOWN });
      const env = { db: base.db, fetcher: answers(NOT_MODIFIED), now: Date.now };
      const error: unknown = await readOneForOwner(env, ACCOUNT, CONNECTION).catch(
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(CalendarDatabaseError);
      expect((error as InstanceType<typeof CalendarDatabaseError>).database.code).toBe("57014");
      expect(String(error)).not.toContain("secret-host");
    }
  });
});

describe("scheduleCalendarRefresh", () => {
  const rows = (calendarsDue?: boolean) => ({ calendarsDue }) as AvailabilityRows;

  it("schedules a read only when the rows ask for one, and reads nothing before the answer has gone", async () => {
    const base = database([row("a")]);
    const fetcher = answers(NOT_MODIFIED);
    seams.db = base.db;
    seams.fetcher = fetcher;
    scheduleCalendarRefresh("mila", rows());
    scheduleCalendarRefresh("mila", rows(false));
    expect(scheduled.tasks).toHaveLength(0);
    scheduleCalendarRefresh("mila", rows(true));
    expect(scheduled.tasks).toHaveLength(1);
    await settle();
    expect(base.calls).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
    await scheduled.tasks[0]?.();
    expect(base.of("booking_calendars_claim")).toMatchObject([{ handle: "mila" }]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("asks for one account at most once a minute, whatever the letters' case, and for others meanwhile", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-01T08:00:00Z") });
    scheduleCalendarRefresh("mila", rows(true));
    scheduleCalendarRefresh("Mila", rows(true));
    expect(scheduled.tasks).toHaveLength(1);
    scheduleCalendarRefresh("noah", rows(true));
    expect(scheduled.tasks).toHaveLength(2);
    vi.setSystemTime(new Date("2027-03-01T08:00:59Z"));
    scheduleCalendarRefresh("mila", rows(true));
    expect(scheduled.tasks).toHaveLength(2);
    vi.setSystemTime(new Date("2027-03-01T08:01:00Z"));
    scheduleCalendarRefresh("mila", rows(true));
    expect(scheduled.tasks).toHaveLength(3);
  });

  it("remembers at most 500 accounts and forgets the one asked for longest ago", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-01T08:00:00Z") });
    for (let index = 0; index < 501; index += 1)
      scheduleCalendarRefresh(`creator${String(index)}`, rows(true));
    expect(scheduled.tasks).toHaveLength(501);
    scheduleCalendarRefresh("creator1", rows(true));
    expect(scheduled.tasks).toHaveLength(501);
    scheduleCalendarRefresh("creator0", rows(true));
    expect(scheduled.tasks).toHaveLength(502);
  });

  it("does nothing outside a request, and the next request may still ask", () => {
    scheduled.outside = true;
    expect(() => {
      scheduleCalendarRefresh("mila", rows(true));
    }).not.toThrow();
    scheduled.outside = false;
    scheduleCalendarRefresh("mila", rows(true));
    expect(scheduled.tasks).toHaveLength(1);
  });

  it("a server that is not set up says so by a name and never throws", async () => {
    seams.db = null;
    scheduleCalendarRefresh("mila", rows(true));
    await expect(scheduled.tasks[0]?.()).resolves.toBeUndefined();
    expect(lines).toEqual(["bookings: calendar read failed TypeError"]);
  });
});
