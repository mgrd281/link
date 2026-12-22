import { describe, expect, it } from "vitest";

import { bookingLocale, formatTime } from "@/features/bookings/format";

import { calendarSince, calendarStatus, feedSince } from "./calendar-status";

const AT = "2026-12-22T13:05:00.000Z";

describe("what a calendar's row says", () => {
  it("is being read until its first answer", () => {
    expect(
      calendarStatus({ state: "new", stale: false, lastOkAt: null, lastError: null, events: null }, true),
    ).toEqual({ kind: "reading" });
  });

  it("says when it was read and how many busy times it holds, and no count once they are deleted", () => {
    expect(
      calendarStatus({ state: "ok", stale: false, lastOkAt: AT, lastError: null, events: 12 }, true),
    ).toEqual({
      kind: "read",
      at: AT,
      count: 12,
    });
    expect(
      calendarStatus({ state: "ok", stale: false, lastOkAt: AT, lastError: null, events: 0 }, true),
    ).toEqual({ kind: "read", at: AT, count: 0 });
    // The daily purge deletes a copy after 30 days without a good read, and the count with it.
    expect(
      calendarStatus({ state: "ok", stale: true, lastOkAt: AT, lastError: null, events: null }, false),
    ).toEqual({ kind: "read", at: AT, count: null });
  });

  it("keeps the last good read while a later one failed and may work the next time", () => {
    expect(
      calendarStatus({ state: "stale", stale: false, lastOkAt: AT, lastError: "timeout", events: 3 }, true),
    ).toEqual({ kind: "read", at: AT, count: 3 });
  });

  it("says that it cannot be read once it is stale, with the reason", () => {
    expect(
      calendarStatus({ state: "stale", stale: true, lastOkAt: AT, lastError: "http_error", events: 3 }, true),
    ).toEqual({ kind: "unread", since: AT, error: "http_error", stale: true });
    expect(
      calendarStatus({ state: "new", stale: true, lastOkAt: null, lastError: null, events: null }, true),
    ).toEqual({ kind: "unread", since: null, error: null, stale: true });
  });

  it("says at once what only a new address can help, and a first read that failed", () => {
    expect(
      calendarStatus({ state: "broken", stale: false, lastOkAt: AT, lastError: "gone", events: 3 }, true),
    ).toEqual({ kind: "unread", since: AT, error: "gone", stale: false });
    expect(
      calendarStatus(
        { state: "stale", stale: false, lastOkAt: null, lastError: "timeout", events: null },
        true,
      ),
    ).toEqual({ kind: "unread", since: null, error: "timeout", stale: false });
  });
});

describe("what it says while bookings are off", () => {
  const off = (calendar: Parameters<typeof calendarStatus>[0]) => calendarStatus(calendar, false);

  it("does not hold a read's age against it: the job reads no calendar then (ADR 0110 D-14)", () => {
    expect(off({ state: "ok", stale: true, lastOkAt: AT, lastError: null, events: 12 })).toEqual({
      kind: "read",
      at: AT,
      count: 12,
    });
  });

  it("says that one never read waits, not that it is being read", () => {
    expect(off({ state: "new", stale: false, lastOkAt: null, lastError: null, events: null })).toEqual({
      kind: "waiting",
    });
    expect(off({ state: "new", stale: true, lastOkAt: null, lastError: null, events: null })).toEqual({
      kind: "waiting",
    });
  });

  it("still says what is really wrong", () => {
    expect(off({ state: "broken", stale: true, lastOkAt: AT, lastError: "gone", events: 3 })).toEqual({
      kind: "unread",
      since: AT,
      error: "gone",
      stale: false,
    });
    expect(off({ state: "stale", stale: true, lastOkAt: null, lastError: "timeout", events: null })).toEqual({
      kind: "unread",
      since: null,
      error: "timeout",
      stale: false,
    });
  });
});

describe("since when", () => {
  it("names the day and the time in the account's zone", () => {
    expect(calendarSince(bookingLocale("de"), "Europe/Berlin", AT)).toMatch(/^22\. Dezember\D+14:05$/);
    expect(calendarSince(bookingLocale("de"), "Asia/Dubai", AT)).toMatch(/17:05$/);
    expect(calendarSince(bookingLocale("en"), "Europe/Berlin", AT)).toContain("December");
    expect(calendarSince(bookingLocale("ar"), "Europe/Berlin", AT)).toMatch(/^22 ديسمبر/);
  });

  it("writes the time as the row's own time of a good read, whatever the language", () => {
    const morning = "2027-05-10T07:20:00.000Z";
    expect(calendarSince(bookingLocale("de"), "Europe/Berlin", morning)).toBe("10. Mai um 09:20");
    for (const locale of [
      bookingLocale("de"),
      bookingLocale("en"),
      bookingLocale("en", "US"),
      bookingLocale("en", "GB"),
      bookingLocale("ar"),
    ]) {
      const time = formatTime(locale, "Europe/Berlin", new Date(morning));
      expect(calendarSince(locale, "Europe/Berlin", morning).endsWith(` ${time}`), locale).toBe(true);
    }
  });

  it("names the day the feed began with its year, in the account's zone", () => {
    expect(feedSince(bookingLocale("de"), "Europe/Berlin", AT)).toBe("22. Dezember 2026");
    expect(feedSince(bookingLocale("de"), "Pacific/Auckland", AT)).toBe("23. Dezember 2026");
    expect(feedSince(bookingLocale("ar"), "Europe/Berlin", AT)).toBe("22 ديسمبر 2026");
  });
});
