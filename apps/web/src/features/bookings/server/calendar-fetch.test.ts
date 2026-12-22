import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type * as SafeFetchModule from "@/features/ai/server/safe-fetch";
import { createSafeFetcher, type SafeFetch, type SafeFetchResult } from "@/features/ai/server/safe-fetch";

import {
  CALENDAR_FETCH_MS,
  CALENDAR_MAX_BYTES,
  calendarError,
  calendarFetcher,
  calendarTestPort,
  PERMANENT,
  readCalendar,
  type CalendarError,
  type CalendarReadInput,
} from "./calendar-fetch";

const ROOT = path.resolve(import.meta.dirname, "../../../../../..");

/** The real fetcher; the spy shows the settings it was made with. */
vi.mock("@/features/ai/server/safe-fetch", async (original) => {
  const real = await original<typeof SafeFetchModule>();
  return { ...real, createSafeFetcher: vi.fn(real.createSafeFetcher) };
});

/** One read of a creator's calendar: the answers by meaning, the test port, and an address that never gets out. */

const SECRET_HOST = "p42-caldav.secret-host.example.org";
const SECRET_URL = `https://${SECRET_HOST}/private-7f3a9c/basic.ics?key=geheim`;
const LEAKS = ["secret-host", "private-7f3a9c", "basic.ics", "geheim"];

const CALENDAR = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:zahnarzt@example.org",
  "DTSTART:20270301T090000Z",
  "DTEND:20270301T100000Z",
  "SUMMARY:Zahnarzt",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:7F1C0D52-0000-4000-8000-000000000001",
  "DTSTART:20270302T090000Z",
  "DTEND:20270302T100000Z",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");
const DENTIST = { start: "2027-03-01T09:00:00.000Z", end: "2027-03-01T10:00:00.000Z", allDay: false };
const OWN = "7f1c0d52-0000-4000-8000-000000000001";

const input = (over: Partial<CalendarReadInput> = {}): CalendarReadInput => ({
  url: SECRET_URL,
  etag: null,
  lastModified: null,
  zone: "Europe/Berlin",
  windowFrom: new Date("2027-02-28T00:00:00Z"),
  windowTo: new Date("2027-04-01T00:00:00Z"),
  ownIds: new Set([OWN]),
  ...over,
});

const answers = (result: SafeFetchResult) => vi.fn<SafeFetch>(() => Promise.resolve(result));
const body = (text: string, extra: { etag?: string; lastModified?: string } = {}): SafeFetchResult => ({
  ok: true,
  url: SECRET_URL,
  status: 200,
  contentType: "text/calendar",
  body: text,
  ...extra,
});

const logs = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
  vi.spyOn(console, method).mockImplementation(() => undefined),
);
beforeEach(() => logs.forEach((log) => log.mockClear()));
/** No test of this file may log anything: whatever is logged could hold the address. */
afterEach(() => logs.forEach((log) => expect(log).not.toHaveBeenCalled()));
afterAll(() => logs.forEach((log) => log.mockRestore()));

const expectNoLeak = (value: unknown) => {
  const text =
    value instanceof Error ? `${value.name} ${value.message} ${value.stack ?? ""}` : JSON.stringify(value);
  for (const leak of LEAKS) expect(text).not.toContain(leak);
};

describe("the limits", () => {
  it("are 8 MiB and 15 s", () => {
    expect(CALENDAR_MAX_BYTES).toBe(8_388_608);
    expect(CALENDAR_FETCH_MS).toBe(15_000);
  });
});

describe("a failed fetch, by meaning", () => {
  type Failure = Extract<SafeFetchResult, { ok: false }>;
  const TABLE: [string, Omit<Failure, "ok">, CalendarError, boolean][] = [
    ["an address safe-fetch refuses", { reason: "blocked" }, "blocked", true],
    ["a robots.txt (never asked for)", { reason: "robots" }, "blocked", true],
    ["404: the secret address was reset", { reason: "notFound", status: 404 }, "gone", true],
    ["410", { reason: "notFound", status: 410 }, "gone", true],
    ["401", { reason: "failed", status: 401 }, "gone", true],
    ["403: no longer published", { reason: "failed", status: 403 }, "gone", true],
    ["a host name that does not exist", { reason: "notFound" }, "not_found", true],
    // SERVFAIL and the like: the next read may well work.
    ["a lookup without an answer", { reason: "notFound", unanswered: true }, "http_error", false],
    ["429", { reason: "failed", status: 429 }, "http_error", false],
    ["500", { reason: "failed", status: 500 }, "http_error", false],
    ["503", { reason: "failed", status: 503 }, "http_error", false],
    ["400", { reason: "failed", status: 400 }, "http_error", false],
    ["a 304 nobody asked for", { reason: "failed", status: 304 }, "http_error", false],
    ["a refused or dropped connection", { reason: "failed" }, "http_error", false],
    ["no answer in time", { reason: "timeout" }, "timeout", false],
    ["a body cut off by the time limit", { reason: "timeout", status: 200 }, "timeout", false],
    ["more than 8 MiB", { reason: "tooLarge", status: 200 }, "too_large", true],
    ["a web page", { reason: "type", status: 200 }, "not_calendar", true],
  ];

  it.each(TABLE)("%s", async (_name, failure, code, permanent) => {
    expect(calendarError({ ok: false, ...failure })).toBe(code);
    expect(PERMANENT.has(code)).toBe(permanent);
    expect(await readCalendar(answers({ ok: false, ...failure }), input())).toEqual({
      kind: "failed",
      code,
      permanent,
    });
  });

  it("is permanent for these five codes only", () => {
    expect([...PERMANENT].sort()).toEqual(["blocked", "gone", "not_calendar", "not_found", "too_large"]);
  });

  it("knows the codes the database takes", () => {
    const migration = path.join(ROOT, "supabase/migrations/20261223100000_booking_calendars.sql");
    const sql = readFileSync(migration, "utf8");
    const codes: CalendarError[] = [
      "blocked",
      "not_found",
      "gone",
      "not_calendar",
      "too_large",
      "timeout",
      "http_error",
      "parse_timeout",
    ];
    const list = codes.map((code) => `'${code}'`).join(", ");
    expect(sql.replace(/\s+/g, " ")).toContain(`(${list})`);
  });
});

describe("readCalendar", () => {
  it("reads the busy times and keeps the validators for the next read", async () => {
    const fetcher = answers(body(CALENDAR, { etag: '"v1"', lastModified: "Tue, 22 Dec 2026 18:00:00 GMT" }));
    const read = await readCalendar(fetcher, input());
    expect(read).toEqual({
      kind: "ok",
      spans: [DENTIST],
      etag: '"v1"',
      lastModified: "Tue, 22 Dec 2026 18:00:00 GMT",
      stats: { events: 2, instances: 1, skipped: 1, unsupported: 0, zoneGuessed: 0, truncated: false },
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(SECRET_URL, {
      accept: "text/calendar",
      maxBytes: CALENDAR_MAX_BYTES,
      conditional: { etag: null, lastModified: null },
    });
  });

  it("says null for validators the server did not send", async () => {
    expect(await readCalendar(answers(body(CALENDAR)), input())).toMatchObject({
      kind: "ok",
      etag: null,
      lastModified: null,
    });
  });

  it("asks whether the calendar changed, and says so when it did not", async () => {
    const fetcher = answers({
      ok: true,
      notModified: true,
      url: SECRET_URL,
      status: 304,
      contentType: "",
      body: "",
    });
    const read = await readCalendar(fetcher, input({ etag: '"v1"', lastModified: "Tue" }));
    expect(read).toEqual({ kind: "notModified" });
    expect(fetcher.mock.calls[0]?.[1].conditional).toEqual({ etag: '"v1"', lastModified: "Tue" });
  });

  it("is not_calendar for text that is none, however it was served", async () => {
    for (const text of ["", "<!doctype html><title>Anmelden</title>", "BEGIN:VEVENT\r\nEND:VEVENT\r\n"]) {
      expect(await readCalendar(answers(body(text)), input()), text).toEqual({
        kind: "failed",
        code: "not_calendar",
        permanent: true,
      });
    }
  });

  it("is http_error, and tried again, for a file cut off in the middle: never a shorter list of busy times", async () => {
    const cuts = [
      CALENDAR.indexOf("BEGIN:VEVENT"),
      CALENDAR.lastIndexOf("BEGIN:VEVENT"),
      CALENDAR.length - 5,
    ];
    for (const cut of cuts) {
      const read = await readCalendar(answers(body(CALENDAR.slice(0, cut), { etag: '"v1"' })), input());
      expect(read, String(cut)).toEqual({ kind: "failed", code: "http_error", permanent: false });
    }
  });

  it("stores the good times beside an event that never ends: no end is past the year 9999", async () => {
    const odd = (...lines: string[]) =>
      CALENDAR.replace(
        "END:VCALENDAR",
        ["BEGIN:VEVENT", ...lines, "END:VEVENT", "END:VCALENDAR"].join("\r\n"),
      );
    const forever = "DTSTART:20270310T100000Z";
    const ends = [
      ["DTSTART;TZID=America/New_York:20270310T050000", "DTEND;TZID=America/New_York:99991231T235959"],
      [forever, "DURATION:P3000000D"],
      [forever, "DURATION:PT99999999999H"],
    ];
    for (const lines of ends) {
      expect(await readCalendar(answers(body(odd(...lines))), input()), lines.join()).toMatchObject({
        kind: "ok",
        spans: [
          DENTIST,
          { start: "2027-03-10T10:00:00.000Z", end: "9999-12-31T23:59:59.000Z", allDay: false },
        ],
      });
    }
  });

  it("is parse_timeout, and tried again, when reading runs past its time", async () => {
    const event = "BEGIN:VEVENT\r\nDTSTART:20270301T090000Z\r\nDTEND:20270301T100000Z\r\nEND:VEVENT\r\n";
    const long = `BEGIN:VCALENDAR\r\n${event.repeat(2_000)}END:VCALENDAR\r\n`;
    let clock = 0;
    const now = () => (clock += 2_000);
    expect(await readCalendar(answers(body(long)), input({ now }))).toEqual({
      kind: "failed",
      code: "parse_timeout",
      permanent: false,
    });
  });

  it("never lets the address out: not in a result, not in an error, not in a log", async () => {
    const throwing: SafeFetch = () => Promise.reject(new Error(`getaddrinfo ENOTFOUND ${SECRET_URL}`));
    const read = await readCalendar(throwing, input());
    expect(read).toEqual({ kind: "failed", code: "http_error", permanent: false });
    expectNoLeak(await readCalendar(answers(body(CALENDAR)), input()));

    // A caller's mistake is thrown, without the address and without the file.
    const mistakes = [input({ zone: "Berlin/Mitte" }), input({ windowTo: new Date(Number.NaN) })];
    for (const mistake of mistakes) {
      const error: unknown = await readCalendar(answers(body(CALENDAR)), mistake).catch(
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(RangeError);
      expectNoLeak(error);
      expect(String(error)).not.toContain("Zahnarzt");
    }
  });
});

describe("calendarTestPort", () => {
  it("is the port of a mock on this machine", () => {
    expect(calendarTestPort({ BOOKING_CALENDAR_TEST_PORT: "54396" })).toBe(54_396);
    expect(calendarTestPort({ BOOKING_CALENDAR_TEST_PORT: " 55509 ", VERCEL: "" })).toBe(55_509);
    expect(calendarTestPort({ BOOKING_CALENDAR_TEST_PORT: "65535" })).toBe(65_535);
  });

  it("is ignored on Vercel, whatever kind of deployment", () => {
    for (const where of [
      { VERCEL: "1" },
      { VERCEL_ENV: "production" },
      { VERCEL_ENV: "preview" },
      { VERCEL_ENV: "development" },
      { VERCEL: "1", VERCEL_ENV: "production" },
    ]) {
      expect(
        calendarTestPort({ ...where, BOOKING_CALENDAR_TEST_PORT: "54396" }),
        JSON.stringify(where),
      ).toBeNull();
    }
  });

  it("is ignored for anything that is no port", () => {
    expect(calendarTestPort({})).toBeNull();
    for (const value of [
      "",
      " ",
      "0",
      "65536",
      "99999",
      "123456",
      "-1",
      "080",
      "443.5",
      "1e4",
      "0x50",
      "http",
      "127.0.0.1:54396",
      "54396/x",
    ]) {
      expect(calendarTestPort({ BOOKING_CALENDAR_TEST_PORT: value }), value).toBeNull();
    }
  });
});

describe("BOOKING_CALENDAR_TEST_PORT", () => {
  it("is declared for Turborepo's strict env mode, and a commented local line in .env.example", () => {
    const turbo = JSON.parse(readFileSync(path.join(ROOT, "turbo.json"), "utf8")) as {
      tasks: { build: { env: string[] } };
    };
    expect(turbo.tasks.build.env).toContain("BOOKING_CALENDAR_TEST_PORT");
    const example = readFileSync(path.join(ROOT, ".env.example"), "utf8");
    expect(example).toMatch(/^# BOOKING_CALENDAR_TEST_PORT=\d+$/m);
    expect(example).not.toMatch(/^BOOKING_CALENDAR_TEST_PORT=/m);
  });
});

describe("calendarFetcher", () => {
  let server: Server;
  let port = "";
  const seen: { host: string; url: string; agent: string }[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      seen.push({
        host: req.headers.host ?? "",
        url: req.url ?? "",
        agent: req.headers["user-agent"] ?? "",
      });
      if (req.url === "/away.ics") {
        res.writeHead(302, { location: "/private-7f3a9c/basic.ics?key=geheim" });
        res.end();
        return;
      }
      if (req.url === "/cut.ics") {
        // No Content-Length and no chunks: the end of the connection is the end of the file, wherever it comes.
        res.useChunkedEncodingByDefault = false;
        res.writeHead(200, { "content-type": "text/calendar", etag: '"v1"', connection: "close" });
        res.end(CALENDAR.slice(0, CALENDAR.lastIndexOf("BEGIN:VEVENT")));
        return;
      }
      if (req.headers["if-none-match"] === '"v1"') {
        res.writeHead(304);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "text/calendar; charset=UTF-8", etag: '"v1"' });
      res.end(CALENDAR);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = String((server.address() as AddressInfo).port);
  });

  beforeEach(() => {
    seen.length = 0;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("reads every host from the mock while the test port is set, with an honest user agent", async () => {
    const fetcher = calendarFetcher({ BOOKING_CALENDAR_TEST_PORT: port });
    expect(await readCalendar(fetcher, input())).toMatchObject({
      kind: "ok",
      spans: [DENTIST],
      etag: '"v1"',
    });
    expect(await readCalendar(fetcher, input({ etag: '"v1"' }))).toEqual({ kind: "notModified" });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({
      host: `${SECRET_HOST}:${port}`,
      url: "/private-7f3a9c/basic.ics?key=geheim",
    });
    expect(seen[0]?.agent).toMatch(/^LinkyoCalendar\/1\.0 \(\+https?:\/\/.+\/de\/impressum\)$/);
    expect(await readCalendar(fetcher, input({ url: `https://${SECRET_HOST}/away.ics` }))).toMatchObject({
      kind: "ok",
      spans: [DENTIST],
    });
  });

  it("takes no answer for a calendar that stops before its end", async () => {
    const fetcher = calendarFetcher({ BOOKING_CALENDAR_TEST_PORT: port });
    expect(await readCalendar(fetcher, input({ url: `https://${SECRET_HOST}/cut.ics` }))).toEqual({
      kind: "failed",
      code: "http_error",
      permanent: false,
    });
  });

  it("keeps safe-fetch's rules in front of the mock", async () => {
    const fetcher = calendarFetcher({ BOOKING_CALENDAR_TEST_PORT: port });
    for (const url of [
      `http://${SECRET_HOST}/basic.ics`,
      `http://${SECRET_HOST}:${port}/basic.ics`,
      `https://${SECRET_HOST}:${port}/basic.ics`,
      `https://user:pw@${SECRET_HOST}/basic.ics`,
      "https://127.0.0.1/basic.ics",
      "https://localhost/basic.ics",
      "https://intranet/basic.ics",
      "webcal://calendar.example.org/basic.ics",
      "no address",
    ]) {
      expect(await readCalendar(fetcher, input({ url })), url).toEqual({
        kind: "failed",
        code: "blocked",
        permanent: true,
      });
    }
    expect(seen).toEqual([]);
  });

  it("is plain safe-fetch without a test port and on Vercel: only the limits and the user agent are its own", async () => {
    const made = vi.mocked(createSafeFetcher);
    for (const env of [
      {},
      { BOOKING_CALENDAR_TEST_PORT: "no-port" },
      { BOOKING_CALENDAR_TEST_PORT: port, VERCEL: "1" },
      { BOOKING_CALENDAR_TEST_PORT: port, VERCEL_ENV: "preview" },
    ]) {
      made.mockClear();
      const fetcher = calendarFetcher(env);
      expect(made, JSON.stringify(env)).toHaveBeenCalledTimes(1);
      const settings = made.mock.calls[0]?.[0] ?? {};
      expect(Object.keys(settings).sort()).toEqual(["maxBytes", "totalTimeoutMs", "userAgent"]);
      expect(settings).toMatchObject({ maxBytes: CALENDAR_MAX_BYTES, totalTimeoutMs: CALENDAR_FETCH_MS });
      expect(await fetcher(`http://127.0.0.1:${port}/basic.ics`, { accept: "text/calendar" })).toEqual({
        ok: false,
        reason: "blocked",
      });
    }
    expect(seen).toEqual([]);
  });
});
