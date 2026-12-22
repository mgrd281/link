import { describe, expect, it, vi } from "vitest";

import { addDays, dayIn, formatRangeIn, formatterIn, isTimeZone, offsetMinutes, pinnedLocale, startOfDayIn, wallClock, wallToInstant, weekdayOf, weekStart } from "./zoned";

const iso = (date: Date) => date.toISOString().replace(":00.000Z", "Z");
/** Arabic-Indic and Eastern Arabic-Indic digits: never in our dates (ADR 0110 §2, Latin digits everywhere). */
const NON_LATIN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/;

describe("wall clock to instant (two candidate offsets, gaps and overlaps)", () => {
  it("Berlin, 28 March 2027: 02:00–02:59 does not exist; the gap moves forward by its length", () => {
    expect(wallToInstant("Europe/Berlin", 2027, 3, 28, 1, 59)).toMatchObject({ status: "exact" });
    expect(iso(wallToInstant("Europe/Berlin", 2027, 3, 28, 1, 59).instant)).toBe("2027-03-28T00:59Z");
    const gap = wallToInstant("Europe/Berlin", 2027, 3, 28, 2, 30);
    expect(gap.status).toBe("gap");
    expect(iso(gap.instant)).toBe("2027-03-28T01:30Z"); // 03:30 CEST
    expect(wallClock("Europe/Berlin", gap.instant)).toMatchObject({ hour: 3, minute: 30 });
    expect(wallToInstant("Europe/Berlin", 2027, 3, 28, 2, 0).status).toBe("gap");
    expect(wallToInstant("Europe/Berlin", 2027, 3, 28, 3, 0)).toMatchObject({ status: "exact" });
    expect(iso(wallToInstant("Europe/Berlin", 2027, 3, 28, 3, 0).instant)).toBe("2027-03-28T01:00Z");
  });

  it("Berlin, 31 October 2027: 02:00–02:59 happens twice; the earlier is the answer, the later is named", () => {
    const twice = wallToInstant("Europe/Berlin", 2027, 10, 31, 2, 30);
    expect(twice.status).toBe("overlap");
    expect(iso(twice.instant)).toBe("2027-10-31T00:30Z");
    expect(iso(twice.earlier)).toBe("2027-10-31T00:30Z");
    expect(iso(twice.later)).toBe("2027-10-31T01:30Z");
    expect(wallToInstant("Europe/Berlin", 2027, 10, 31, 3, 0)).toMatchObject({ status: "exact" });
    expect(iso(wallToInstant("Europe/Berlin", 2027, 10, 31, 1, 59).instant)).toBe("2027-10-30T23:59Z");
    expect(offsetMinutes("Europe/Berlin", twice.earlier)).toBe(120);
    expect(offsetMinutes("Europe/Berlin", twice.later)).toBe(60);
  });

  it("Cairo (summer time since 2023): midnight on 30 April 2027 does not exist, 23:00 on 28 October happens twice", () => {
    const midnight = wallToInstant("Africa/Cairo", 2027, 4, 30, 0, 0);
    expect(midnight.status).toBe("gap");
    expect(iso(midnight.instant)).toBe("2027-04-29T22:00Z"); // 01:00 EEST
    expect(iso(startOfDayIn("Africa/Cairo", "2027-04-30"))).toBe("2027-04-29T22:00Z");
    expect(dayIn("Africa/Cairo", startOfDayIn("Africa/Cairo", "2027-04-30"))).toBe("2027-04-30");
    const late = wallToInstant("Africa/Cairo", 2027, 10, 28, 23, 15);
    expect(late.status).toBe("overlap");
    expect(iso(late.earlier)).toBe("2027-10-28T20:15Z");
    expect(iso(late.later)).toBe("2027-10-28T21:15Z");
  });

  it("Kolkata: half an hour off UTC, no summer time", () => {
    expect(offsetMinutes("Asia/Kolkata", new Date("2027-06-01T00:00:00Z"))).toBe(330);
    const nine = wallToInstant("Asia/Kolkata", 2027, 1, 1, 9, 0);
    expect(nine.status).toBe("exact");
    expect(iso(nine.instant)).toBe("2027-01-01T03:30Z");
    expect(dayIn("Asia/Kolkata", new Date("2026-12-31T18:29:00Z"))).toBe("2026-12-31");
    expect(dayIn("Asia/Kolkata", new Date("2026-12-31T18:30:00Z"))).toBe("2027-01-01");
  });

  it("Lord Howe: summer time of half an hour (a 30-minute gap in October, a 30-minute overlap in April)", () => {
    const april = wallToInstant("Australia/Lord_Howe", 2027, 4, 4, 1, 45);
    expect(april.status).toBe("overlap");
    expect(iso(april.earlier)).toBe("2027-04-03T14:45Z"); // +11:00
    expect(iso(april.later)).toBe("2027-04-03T15:15Z"); // +10:30
    expect(wallToInstant("Australia/Lord_Howe", 2027, 4, 4, 1, 15).status).toBe("exact");
    const october = wallToInstant("Australia/Lord_Howe", 2027, 10, 3, 2, 15);
    expect(october.status).toBe("gap");
    expect(iso(october.instant)).toBe("2027-10-02T15:45Z"); // 02:45 at +11:00
    expect(wallToInstant("Australia/Lord_Howe", 2027, 10, 3, 2, 30).status).toBe("exact");
  });

  it("São Paulo: no summer time since 2019, so the former change days are ordinary", () => {
    for (const [month, day] of [
      [11, 7],
      [2, 21],
    ] as const) {
      const midnight = wallToInstant("America/Sao_Paulo", 2027, month, day, 0, 0);
      expect(midnight.status).toBe("exact");
      expect(offsetMinutes("America/Sao_Paulo", midnight.instant)).toBe(-180);
    }
  });

  it("29 February 2028 exists, 29 February 2027 does not", () => {
    expect(iso(wallToInstant("Europe/Berlin", 2028, 2, 29, 12, 0).instant)).toBe("2028-02-29T11:00Z");
    expect(() => wallToInstant("Europe/Berlin", 2027, 2, 29, 12, 0)).toThrow(RangeError);
    expect(() => wallToInstant("Europe/Berlin", 2027, 1, 1, 24, 0)).toThrow(RangeError);
    expect(() => wallToInstant("Europe/Berlin", 2027, 13, 1, 0, 0)).toThrow(RangeError);
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(weekdayOf("2028-02-29")).toBe(2); // a Tuesday
  });

  it("the year end: days roll over by the zone, not by UTC", () => {
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
    expect(addDays("2028-01-01", -1)).toBe("2027-12-31");
    expect(dayIn("Europe/Berlin", new Date("2027-12-31T22:59:00Z"))).toBe("2027-12-31");
    expect(dayIn("Europe/Berlin", new Date("2027-12-31T23:00:00Z"))).toBe("2028-01-01");
    expect(dayIn("America/Sao_Paulo", new Date("2028-01-01T02:00:00Z"))).toBe("2027-12-31");
    expect(dayIn("Asia/Kolkata", new Date("2027-12-31T19:00:00Z"))).toBe("2028-01-01");
    expect(iso(startOfDayIn("Europe/Berlin", "2028-01-01"))).toBe("2027-12-31T23:00Z");
    expect(wallClock("Europe/Berlin", new Date("2027-12-31T23:00:00Z"))).toEqual({ year: 2028, month: 1, day: 1, hour: 0, minute: 0, second: 0 });
  });
});

describe("zones", () => {
  it("knows an IANA zone from anything else", () => {
    for (const zone of ["Europe/Berlin", "Africa/Cairo", "Asia/Kolkata", "Australia/Lord_Howe", "America/Sao_Paulo", "UTC"]) expect(isTimeZone(zone), zone).toBe(true);
    for (const zone of ["", " ", "Europe/Nowhere", "Berlin", "+01:00", "-0500", " +01:00", "../etc"]) expect(isTimeZone(zone), zone).toBe(false);
    expect(() => dayIn("Europe/Nowhere", new Date())).toThrow(RangeError);
  });

  it("keeps one formatter a zone, however it is written: a visitor's zone is unchecked input", () => {
    isTimeZone("Pacific/Chatham");
    const made = vi.spyOn(Intl, "DateTimeFormat");
    try {
      for (const zone of ["pacific/chatham", "PACIFIC/CHATHAM", "pAcific/Chatham"]) expect(isTimeZone(zone), zone).toBe(true);
      expect(made).not.toHaveBeenCalled();
    } finally {
      made.mockRestore();
    }
  });

  it("takes the legacy names a device can report as its own zone (a digit or a hyphen in the first part)", () => {
    for (const zone of ["EST5EDT", "CST6CDT", "PST8PDT", "W-SU", "GB-Eire", "NZ-CHAT", "Etc/GMT+5"]) expect(isTimeZone(zone), zone).toBe(true);
    // EST5EDT keeps summer time: 10 March 2027 08:00 UTC is 03:00 there (EST), 1 July 12:00 UTC is 08:00 (EDT).
    expect(wallClock("EST5EDT", new Date("2027-03-10T08:00:00Z")).hour).toBe(3);
    expect(wallClock("EST5EDT", new Date("2027-07-01T12:00:00Z")).hour).toBe(8);
    expect(wallClock("W-SU", new Date("2027-07-01T12:00:00Z")).hour).toBe(15);
  });
});

describe("pinned formatters (Gregorian, Latin digits; h23 in de and ar, English by region)", () => {
  const start = new Date("2027-12-31T09:00:00Z");
  const end = new Date("2027-12-31T10:30:00Z");

  it("pins the calendar, the digits and the hour cycle in the locale", () => {
    expect(pinnedLocale("de")).toBe("de-u-ca-gregory-hc-h23-nu-latn");
    expect(pinnedLocale("ar")).toBe("ar-u-ca-gregory-hc-h23-nu-latn");
    expect(pinnedLocale("ar-SA")).toBe("ar-SA-u-ca-gregory-hc-h23-nu-latn");
    expect(pinnedLocale("en-US")).toBe("en-US-u-ca-gregory-nu-latn");
    expect(pinnedLocale("en-GB")).toBe("en-GB-u-ca-gregory-nu-latn");
    // A visitor's own extensions never win over the pins.
    expect(pinnedLocale("ar-SA-u-ca-islamic-nu-arab")).toBe("ar-SA-u-ca-gregory-hc-h23-nu-latn");
    expect(pinnedLocale("de-DE-u-hc-h12")).toBe("de-DE-u-ca-gregory-hc-h23-nu-latn");
  });

  it("de: 24 hours, the zone's wall time", () => {
    const text = formatRangeIn("de", "Europe/Berlin", start, end);
    expect(text).toContain("10:00");
    expect(text).toContain("11:30");
    expect(text).toContain("31");
    expect(text).not.toMatch(/AM|PM/);
  });

  it("ar (also Saudi Arabia, whose default calendar is not Gregorian): Gregorian months, Latin digits, 24 hours", () => {
    for (const locale of ["ar", "ar-SA", "ar-EG"]) {
      const text = formatRangeIn(locale, "Asia/Dubai", start, end);
      expect(text, locale).toContain("13:00");
      expect(text, locale).toContain("14:30");
      expect(text, locale).toContain("ديسمبر");
      expect(text, locale).not.toMatch(NON_LATIN_DIGITS);
      expect(formatterIn(locale, "Asia/Dubai", { hour: "numeric", minute: "2-digit" }).resolvedOptions().hourCycle, locale).toBe("h23");
    }
  });

  it("en follows the region: 12 hours in the US, 24 in Britain", () => {
    expect(formatRangeIn("en-US", "America/New_York", start, end)).toMatch(/4:00\s?–\s?5:30\s?AM|4:00\s?AM\s?–\s?5:30\s?AM/);
    const british = formatRangeIn("en-GB", "Europe/London", start, end);
    expect(british).toContain("09:00");
    expect(british).toContain("10:30");
    expect(british).not.toMatch(/AM|PM/i);
  });

  it("a range over midnight names both days", () => {
    const text = formatRangeIn("de", "Europe/Berlin", new Date("2027-12-31T22:30:00Z"), new Date("2028-01-01T00:30:00Z"));
    expect(text).toContain("31");
    expect(text).toContain("1.");
  });
});

describe("the first day of the week (the Calendar's columns)", () => {
  it("Monday in Germany, Saturday in Egypt, Monday in the Emirates", () => {
    expect(weekStart("de")).toBe(1);
    expect(weekStart("de-DE")).toBe(1);
    expect(weekStart("ar-EG")).toBe(6);
    expect(weekStart("ar-AE")).toBe(1);
  });

  it("pins every language Linkyo serves and the regions it meets most (ISO numbers: 1 Monday … 7 Sunday)", () => {
    expect(weekStart("en")).toBe(7);
    expect(weekStart("en-US")).toBe(7);
    expect(weekStart("en-GB")).toBe(1);
    expect(weekStart("de-AT")).toBe(1);
    expect(weekStart("de-CH")).toBe(1);
    expect(weekStart("ar")).toBe(6);
    expect(weekStart("ar-SA")).toBe(7);
    expect(weekStart("not a locale")).toBe(1);
  });

  it("gives the same answers on an engine without Intl.Locale week info (server and browser agree)", () => {
    const proto = Intl.Locale.prototype as unknown as Record<string, unknown>;
    const saved = ["getWeekInfo", "weekInfo"].map((key) => [key, Object.getOwnPropertyDescriptor(proto, key)] as const);
    const locales = ["de", "en", "ar", "de-DE", "de-AT", "de-CH", "en-US", "en-GB", "en-IE", "ar-EG", "ar-SA", "ar-AE"];
    const withInfo = locales.map((locale) => weekStart(locale));
    try {
      for (const [key] of saved) Object.defineProperty(proto, key, { value: undefined, configurable: true, writable: true });
      expect(locales.map((locale) => weekStart(locale))).toEqual(withInfo);
    } finally {
      for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(proto, key, descriptor);
        else Reflect.deleteProperty(proto, key);
      }
    }
    expect(weekStart("en")).toBe(7);
  });
});
