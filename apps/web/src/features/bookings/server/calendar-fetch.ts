import "server-only";

import { createSafeFetcher, type SafeFetch, type SafeFetchResult } from "@/features/ai/server/safe-fetch";
import { siteUrl } from "@/lib/site-url";

import { CalendarParseError, parseBusy, type BusySpan, type ImportStats } from "./ical-import";

/**
 * One read of a creator's own calendar (ADR 0110 §13): the iCal address through safe-fetch (https, public addresses
 * only, 8 MiB, 15 s in all), then its busy times (ical-import.ts). The address is a secret: nothing here logs it or
 * puts it, its host or a piece of the file into a result or an error. Called by the job, by the refresh after a slot
 * answer and by the owner's "Neu lesen", never while a slot request waits.
 */

/** The largest calendar read, unpacked. */
export const CALENDAR_MAX_BYTES = 8 * 1024 * 1024;
/** The whole fetch: name lookups, redirects and the body. The parser has CALENDAR_PARSE_MS (ical-import.ts) on top. */
export const CALENDAR_FETCH_MS = 15_000;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * BOOKING_CALENDAR_TEST_PORT: the port of the calendar mock on this machine (e2e/mocks/calendar.handler.mjs), for the
 * real-mode e2e suite only. Null, and so real calendars, for anything that is no port and everywhere on Vercel.
 */
export function calendarTestPort(env: Env = process.env): number | null {
  if (env.VERCEL || env.VERCEL_ENV) return null;
  const value = env.BOOKING_CALENDAR_TEST_PORT?.trim() ?? "";
  if (!/^[1-9]\d{0,4}$/.test(value)) return null;
  const port = Number(value);
  return port <= 65_535 ? port : null;
}

const SETTINGS = {
  totalTimeoutMs: CALENDAR_FETCH_MS,
  maxBytes: CALENDAR_MAX_BYTES,
  userAgent: () => `LinkyoCalendar/1.0 (+${new URL("/de/impressum", siteUrl()).toString()})`,
};

/**
 * What reads calendars. Production: safe-fetch with its own limits and user agent. With the test port set, every
 * https address leads to the mock on 127.0.0.1 instead, whatever its host (safe-fetch's other rules still hold), and
 * no name is looked up.
 */
export function calendarFetcher(env: Env = process.env): SafeFetch {
  const port = calendarTestPort(env);
  if (port === null) return createSafeFetcher(SETTINGS);
  const mock = createSafeFetcher({
    ...SETTINGS,
    protocol: "http:",
    port,
    allowLoopbackForTests: true,
    resolve: () => Promise.resolve([{ address: "127.0.0.1", family: 4 }]),
  });
  return (address, options) => {
    const url = URL.canParse(address) ? new URL(address) : null;
    if (url?.protocol !== "https:" || url.port !== "") {
      return Promise.resolve({ ok: false, reason: "blocked" });
    }
    url.protocol = "http:";
    url.port = String(port);
    return mock(url.toString(), options);
  };
}

/** Why a read failed: the codes `booking_calendar_failed` takes and the dashboard has words for. */
export type CalendarError =
  | "blocked"
  | "not_found"
  | "gone"
  | "not_calendar"
  | "too_large"
  | "timeout"
  | "http_error"
  | "parse_timeout";

/** The next read would fail the same way until the creator changes something: the calendar is "broken", not "stale". */
export const PERMANENT: ReadonlySet<CalendarError> = new Set<CalendarError>([
  "blocked",
  "not_found",
  "gone",
  "not_calendar",
  "too_large",
]);

/** The server says this address leads nowhere for us: reset, unpublished or removed. */
const GONE = new Set([401, 403, 404, 410]);

/**
 * What a failed fetch means for the calendar. safe-fetch says `notFound` for a 404 or 410 (with the status) and for a
 * name without an address (without one); a lookup its name servers could not answer (`unanswered`) is trouble on the
 * way like a refused connection, so it never marks the address as wrong.
 */
export function calendarError(failure: Extract<SafeFetchResult, { ok: false }>): CalendarError {
  if (failure.status !== undefined && GONE.has(failure.status)) return "gone";
  switch (failure.reason) {
    case "blocked":
    case "robots":
      return "blocked";
    case "notFound":
      return failure.unanswered ? "http_error" : "not_found";
    case "tooLarge":
      return "too_large";
    case "timeout":
      return "timeout";
    case "type":
      return "not_calendar";
    case "failed":
      return "http_error";
  }
}

export type CalendarRead =
  | {
      kind: "ok";
      spans: BusySpan[];
      etag: string | null;
      lastModified: string | null;
      stats: ImportStats;
    }
  | { kind: "notModified" }
  | { kind: "failed"; code: CalendarError; permanent: boolean };

export interface CalendarReadInput {
  /** The https address (booking_calendars_claim hands it to the service role only). */
  url: string;
  /** What the last good read of this address left, or null: with either, an unchanged calendar is `notModified`. */
  etag: string | null;
  lastModified: string | null;
  /** The account's IANA zone. */
  zone: string;
  windowFrom: Date;
  windowTo: Date;
  /** The account's own booking ids, lower case: their events never block. */
  ownIds: ReadonlySet<string>;
  now?: () => number;
}

const failed = (code: CalendarError): CalendarRead => ({
  kind: "failed",
  code,
  permanent: PERMANENT.has(code),
});

/**
 * Fetches and reads one calendar. Every way the calendar itself can fail is a result; it throws only for a caller's
 * mistake (a zone that is none, a window that is no time) or a fault in the parser, never with the address in it.
 */
export async function readCalendar(fetcher: SafeFetch, input: CalendarReadInput): Promise<CalendarRead> {
  let answer: SafeFetchResult;
  try {
    answer = await fetcher(input.url, {
      accept: "text/calendar",
      maxBytes: CALENDAR_MAX_BYTES,
      conditional: { etag: input.etag, lastModified: input.lastModified },
    });
  } catch {
    // safe-fetch answers and does not throw; an error of the network layer could carry the host, so none gets out.
    return failed("http_error");
  }
  if (!answer.ok) return failed(calendarError(answer));
  if (answer.notModified) return { kind: "notModified" };
  try {
    const { spans, stats } = parseBusy(answer.body, {
      zone: input.zone,
      windowFrom: input.windowFrom,
      windowTo: input.windowTo,
      ownIds: input.ownIds,
      ...(input.now ? { now: input.now } : {}),
    });
    return {
      kind: "ok",
      spans,
      etag: answer.etag ?? null,
      lastModified: answer.lastModified ?? null,
      stats,
    };
  } catch (error) {
    if (error instanceof CalendarParseError) {
      // Cut off on its way: the server's trouble, like a body that broke off. The last good copy stands, and the next
      // read asks for the whole file again.
      return failed(error.code === "incomplete" ? "http_error" : error.code);
    }
    throw error;
  }
}
