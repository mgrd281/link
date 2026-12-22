import { describe, expect, it } from "vitest";

import {
  addressProblem,
  calendarLabel,
  feedAddresses,
  isIcloudAddress,
  readCalendarAddress,
  withSchemes,
} from "./calendar-address";

/* The rules of booking_calendar_add (supabase/tests/bookings_calendars.test.sql proves the database's side). */

describe("a calendar's secret address", () => {
  it("reads webcal and https, trimmed, with a lower-case host and the path as it is", () => {
    for (const typed of [
      "https://Calendar.Example.org/A/b.ics?x=1#y",
      "  webcal://calendar.example.org/A/b.ics?x=1#y\n",
      "WEBCALS://CALENDAR.example.ORG/A/b.ics?x=1#y",
    ])
      expect(readCalendarAddress(typed), typed).toEqual({
        address: "https://calendar.example.org/A/b.ics?x=1#y",
        host: "calendar.example.org",
      });
    expect(readCalendarAddress("https://example.org")).toEqual({
      address: "https://example.org",
      host: "example.org",
    });
  });

  it("refuses everything else", () => {
    const wrong = [
      "",
      "example.org/x.ics",
      "http://example.org/x",
      "ftp://example.org/x",
      "https://",
      "https:///x",
      "https://localhost/x",
      "https://10.0.0.1/x",
      "https://[::1]/x",
    ];
    wrong.push(
      "https://a@example.org/x",
      "https://example.org:443/x",
      "https://example.org/a b",
      "https://example.org/a\u0007b",
      "https://-bad.example.org/x",
      "https://bad..example.org/x",
      "https://example.org.",
    );
    wrong.push("https://example.org?x=1", "https://exämple.org/x", `https://example.org/${"a".repeat(2030)}`);
    for (const typed of wrong) expect(readCalendarAddress(typed), typed.slice(0, 40)).toBeNull();
  });

  it("takes an address of exactly 2048 characters", () => {
    const address = `https://example.org/${"a".repeat(2048 - "https://example.org/".length)}`;
    expect(readCalendarAddress(address)?.address).toHaveLength(2048);
    expect(readCalendarAddress(`${address}a`)).toBeNull();
  });
});

describe("why an address is refused", () => {
  it("asks for another scheme only where there is none that works", () => {
    for (const typed of ["", "example.org/x.ics", "http://example.org/x", "ftp://example.org/x"])
      expect(addressProblem(typed), typed).toBe("url");
  });

  it("says that Linkyo cannot read one that has the right scheme: a port, a login, an IP address", () => {
    for (const typed of [
      "https://cloud.example.org:8443/remote.php/dav/public-calendars/abc?export",
      "https://anna:pw@cal.example.org/x.ics",
      "  WEBCAL://192.168.0.4/x.ics",
      "webcals://cal.example.org:443/x.ics",
    ]) {
      expect(readCalendarAddress(typed), typed).toBeNull();
      expect(addressProblem(typed), typed).toBe("unreadable");
    }
  });
});

describe("the feed's address", () => {
  it("is copied with https, so its token never leaves unencrypted; only the link that opens an app has webcal", () => {
    expect(feedAddresses("linkyo.app", "0a1b")).toEqual({
      copy: "https://linkyo.app/api/booking-feed/0a1b",
      open: "webcal://linkyo.app/api/booking-feed/0a1b",
    });
  });
});

describe("a calendar's name without one", () => {
  it("is the service its host belongs to, else the host", () => {
    expect(calendarLabel("calendar.google.com")).toBe("Google");
    expect(calendarLabel("google.com")).toBe("Google");
    expect(calendarLabel("notgoogle.com")).toBe("notgoogle.com");
    expect(calendarLabel("outlook.live.com")).toBe("Outlook");
    expect(calendarLabel("p12-caldav.icloud.com")).toBe("iCloud");
    expect(calendarLabel(`${"a".repeat(50)}.example.org`)).toBe("a".repeat(40));
  });
});

describe("an address's scheme in a sentence", () => {
  it("keeps its slashes on its right in Arabic, and leaves German and English as they are", () => {
    expect(withSchemes("ar", "يبدأ بـ https:// أو webcal://")).toBe(
      "يبدأ بـ \u2066https://\u2069 أو \u2066webcal://\u2069",
    );
    for (const lang of ["de", "en"])
      expect(withSchemes(lang, "Beginnt mit https:// oder webcal://")).toBe(
        "Beginnt mit https:// oder webcal://",
      );
  });
});

describe("the iCloud warning", () => {
  it("shows for a host that ends with icloud.com, with or without a scheme", () => {
    for (const typed of [
      "webcal://p12-caldav.icloud.com/published/2/x",
      "https://ICLOUD.com",
      "p01-calendars.icloud.com/x",
    ])
      expect(isIcloudAddress(typed), typed).toBe(true);
    for (const typed of [
      "",
      "webcal://",
      "https://icloud.com.example.org/x",
      "https://example.org/icloud.com",
      "https://noticloud.com/x",
    ])
      expect(isIcloudAddress(typed), typed).toBe(false);
  });
});
