import { describe, expect, it } from "vitest";

import { bookingLocale, formatDayMonth, formatLongDay, formatMinutes, formatMonth, formatOffset, formatTime, formatWeekday, listComma, zoneLabel, zoneLongName } from "./format";

/** Arabic-Indic and Eastern Arabic-Indic digits: never in booking dates (ADR 0110 §6, Latin digits everywhere). */
const NON_LATIN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/;
const afternoon = new Date("2027-03-02T13:05:00Z");
const winter = new Date("2027-01-15T12:00:00Z");
const summer = new Date("2027-07-15T12:00:00Z");

describe("the pinned booking locale (ADR 0110 §6)", () => {
  it("Gregorian and Latin digits in every language; 24 hours in German and Arabic", () => {
    expect(bookingLocale("de")).toBe("de-u-ca-gregory-hc-h23-nu-latn");
    expect(bookingLocale("ar")).toBe("ar-u-ca-gregory-hc-h23-nu-latn");
    expect(bookingLocale("ar", "SA")).toBe("ar-SA-u-ca-gregory-hc-h23-nu-latn");
  });

  it("English by the visitor's region: 12 hours in the US only", () => {
    expect(bookingLocale("en", "US")).toBe("en-US-u-ca-gregory-hc-h12-nu-latn");
    expect(bookingLocale("en", "GB")).toBe("en-GB-u-ca-gregory-hc-h23-nu-latn");
    expect(bookingLocale("en", "in")).toBe("en-IN-u-ca-gregory-hc-h23-nu-latn");
    expect(bookingLocale("en")).toBe("en-u-ca-gregory-hc-h23-nu-latn");
  });

  it("a region that is not one is left out", () => {
    expect(bookingLocale("de", "Mars")).toBe("de-u-ca-gregory-hc-h23-nu-latn");
    expect(bookingLocale("en", "1")).toBe("en-u-ca-gregory-hc-h23-nu-latn");
  });
});

describe("times and days", () => {
  it("a time in the creator's zone, by hour cycle", () => {
    expect(formatTime(bookingLocale("de"), "Europe/Berlin", afternoon)).toBe("14:05");
    expect(formatTime(bookingLocale("ar"), "Europe/Berlin", afternoon)).toBe("14:05");
    expect(formatTime(bookingLocale("en", "GB"), "Europe/Berlin", afternoon)).toBe("14:05");
    expect(formatTime(bookingLocale("en", "US"), "Europe/Berlin", afternoon)).toMatch(/^2:05\sPM$/);
    expect(formatTime(bookingLocale("de"), "America/New_York", afternoon)).toBe("08:05");
    // English without a region, or from one that writes 12 hours itself: 24 hours, as bookingLocale says.
    for (const locale of [bookingLocale("en"), bookingLocale("en", "AU")]) expect(formatTime(locale, "Europe/Berlin", afternoon), locale).toBe("14:05");
    // The dashboard's plain locales: never "02:05 PM".
    expect(formatTime("en", "Europe/Berlin", afternoon)).toMatch(/^2:05\sPM$/);
    expect(formatTime("de", "America/New_York", afternoon)).toBe("08:05");
    expect(formatTime("ar", "America/New_York", afternoon)).toBe("08:05");
  });

  it("weekdays short in German and English, narrow in Arabic", () => {
    expect(formatWeekday(bookingLocale("de"), "2027-03-02")).toBe("Di");
    expect(formatWeekday(bookingLocale("en", "US"), "2027-03-02")).toBe("Tue");
    expect(formatWeekday(bookingLocale("ar"), "2027-03-02")).toBe("ث");
  });

  it("calendar days never shift with the zone they are read in", () => {
    expect(formatDayMonth(bookingLocale("de"), "2027-03-02")).toBe("2. März");
    expect(formatDayMonth(bookingLocale("en", "GB"), "2027-03-02")).toBe("2 March");
    expect(formatDayMonth(bookingLocale("ar"), "2027-03-02")).toBe("2 مارس");
    expect(formatLongDay(bookingLocale("de"), "2027-03-02")).toBe("Dienstag, 2. März 2027");
    expect(formatLongDay(bookingLocale("ar"), "2028-02-29")).toBe("الثلاثاء، 29 فبراير 2028");
    expect(formatMonth(bookingLocale("de"), "2027-03-02")).toBe("März 2027");
    expect(formatMonth(bookingLocale("ar"), "2027-12-31")).toBe("ديسمبر 2027");
  });

  it("the comma between a label's parts: the Arabic comma in Arabic", () => {
    expect(listComma(bookingLocale("de"))).toBe(", ");
    expect(listComma(bookingLocale("en", "US"))).toBe(", ");
    expect(listComma(bookingLocale("ar", "EG"))).toBe("، ");
  });

  it("durations", () => {
    expect(formatMinutes(bookingLocale("de"), 90)).toBe("90 Min.");
    expect(formatMinutes(bookingLocale("en", "US"), 30)).toBe("30 min");
    expect(formatMinutes(bookingLocale("ar"), 45)).toBe("45 د");
  });

  it("Arabic never shows Arabic-Indic digits, whatever the visitor's own extensions say", () => {
    const locale = bookingLocale("ar", "EG");
    for (const text of [formatTime(locale, "Asia/Dubai", afternoon), formatDayMonth(locale, "2027-12-31"), formatLongDay(locale, "2027-12-31"), formatMinutes(locale, 120), zoneLabel(locale, "Asia/Dubai", summer)])
      expect(text, text).not.toMatch(NON_LATIN_DIGITS);
  });
});

describe("zone labels: the long generic name and the offset, never an abbreviation", () => {
  it("offsets in hours and minutes with a true minus sign", () => {
    expect(formatOffset(60)).toBe("UTC+1");
    expect(formatOffset(330)).toBe("UTC+5:30");
    expect(formatOffset(345)).toBe("UTC+5:45");
    expect(formatOffset(-300)).toBe("UTC\u22125");
    expect(formatOffset(-210)).toBe("UTC\u22123:30");
    expect(formatOffset(0)).toBe("UTC");
  });

  it("Mitteleuropäische Zeit (UTC+1) in winter, (UTC+2) in summer", () => {
    expect(zoneLabel(bookingLocale("de"), "Europe/Berlin", winter)).toBe("Mitteleuropäische Zeit (UTC+1)");
    expect(zoneLabel(bookingLocale("de"), "Europe/Berlin", summer)).toBe("Mitteleuropäische Zeit (UTC+2)");
    expect(zoneLabel(bookingLocale("en", "GB"), "Europe/Berlin", winter)).toBe("Central European Time (UTC+1)");
  });

  it("توقيت الخليج (UTC+4)", () => {
    expect(zoneLabel(bookingLocale("ar"), "Asia/Dubai", winter)).toBe("توقيت الخليج (UTC+4)");
  });

  it("a zone whose generic name is only an offset gets its long name, else its city", () => {
    expect(zoneLongName(bookingLocale("de"), "UTC", winter)).toBe("Koordinierte Weltzeit");
    expect(zoneLongName(bookingLocale("ar"), "UTC", winter)).not.toMatch(/غرينتش|GMT/);
    expect(zoneLabel(bookingLocale("en", "US"), "UTC", winter)).toBe("Coordinated Universal Time (UTC)");
    expect(zoneLabel(bookingLocale("de"), "America/New_York", winter)).toBe("Nordamerikanische Ostküstenzeit (UTC\u22125)");
    expect(zoneLabel(bookingLocale("de"), "Asia/Kolkata", winter)).toBe("Indische Normalzeit (UTC+5:30)");
  });

  it("no label in any of the three languages is an abbreviation or a GMT offset", () => {
    for (const lang of ["de", "en", "ar"] as const)
      for (const zone of ["Europe/Berlin", "Asia/Dubai", "Africa/Cairo", "America/Sao_Paulo", "Australia/Lord_Howe", "Asia/Kathmandu", "UTC", "Pacific/Kanton"]) {
        const name = zoneLongName(bookingLocale(lang), zone, winter);
        expect(name, `${lang} ${zone}`).not.toMatch(/GMT|غرينتش|^[A-Z]{2,5}$/);
      }
  });
});
